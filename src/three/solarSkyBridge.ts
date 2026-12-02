import * as THREE from 'three';
import { icrsToEclipticVec3, OBLIQUITY_J2000_RAD } from '../astronomy/coords';
import { STELLAR_CATALOG, StellarCatalogEntry } from '../astronomy/stellarCatalog';
import { GLSL_SIMPLEX_NOISE_3D } from './glslNoise';

export const SOLAR_BRIDGE_HELIOPAUSE_R = 265;
export const SOLAR_BRIDGE_FADE_START = 235;
export const SOLAR_BRIDGE_FADE_END = 375;
export const SOLAR_TO_NEIGHBORHOOD_ZOOM_THRESHOLD = 535;
export const NEIGHBORHOOD_TO_SOLAR_ZOOM_THRESHOLD = 1.02;

export interface SolarBridgeBeacon {
  entry: StellarCatalogEntry;
  localPos: THREE.Vector3;
  coreMesh: THREE.Mesh;
  haloMesh: THREE.Mesh;
  spikeMesh: THREE.Mesh;
  hitProxy: THREE.Mesh;
  rayMat: THREE.LineBasicMaterial;
  coreMat: THREE.ShaderMaterial;
  haloMat: THREE.ShaderMaterial;
  spikeMat: THREE.ShaderMaterial;
  baseScale: number;
}

export interface SolarSkyBridgeAssembly {
  root: THREE.Group;
  interactables: THREE.Object3D[];
  beacons: SolarBridgeBeacon[];
  byId: Record<string, SolarBridgeBeacon>;
  getVisibility: () => number;
  update: (
    camDistToSun: number,
    ambientTime: number,
    hoveredBridgeId: string | null,
    rawDt: number,
    cameraPos?: THREE.Vector3
  ) => number;
  dispose: () => void;
}

function createHeliopauseShellMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uOpacity: { value: 0 },
      uTime: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vNormal;
      varying vec3 vViewDir;
      varying vec3 vLocalPos;
      void main() {
        vLocalPos = normalize(position);
        vNormal = normalize(normalMatrix * normal);
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uOpacity;
      uniform float uTime;
      varying vec3 vNormal;
      varying vec3 vViewDir;
      varying vec3 vLocalPos;
      ${GLSL_SIMPLEX_NOISE_3D}
      void main() {
        if (uOpacity <= 0.002) discard;
        float ndotv = abs(dot(normalize(vNormal), normalize(vViewDir)));
        float rim = pow(clamp(1.0 - ndotv, 0.0, 1.0), 3.1);
        float plasmaWisp = 0.55 + 0.45 * fbm3(vLocalPos * 3.8 + vec3(uTime * 0.04, -uTime * 0.03, 0.0));
        float bowWake = 0.72 + 0.28 * smoothstep(-0.3, 0.8, vLocalPos.x * 0.6 + vLocalPos.z * 0.8);
        vec3 col = mix(vec3(0.14, 0.76, 0.74), vec3(0.24, 0.66, 0.96), 0.5 + 0.5 * plasmaWisp);
        float alpha = rim * plasmaWisp * bowWake * 0.22 * uOpacity;
        gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.26));
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
}

function createBridgeStarCoreMaterial(colorHex: string, isInfrared: boolean): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(colorHex) },
      uOpacity: { value: 0 },
      uHover: { value: 0 },
      uIsIr: { value: isInfrared ? 1.0 : 0.0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vNormal;
      varying vec3 vViewDir;
      void main() {
        vNormal = normalize(normalMatrix * normal);
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uOpacity;
      uniform float uHover;
      uniform float uIsIr;
      varying vec3 vNormal;
      varying vec3 vViewDir;
      void main() {
        if (uOpacity <= 0.002) discard;
        float ndotv = max(0.0, dot(normalize(vNormal), normalize(vViewDir)));
        vec3 centerTint = mix(vec3(1.0), uColor, uIsIr * 0.45);
        vec3 col = mix(uColor, centerTint, pow(ndotv, 1.15));
        float gain = mix(1.42, 0.85, uIsIr) + uHover * 0.65;
        gl_FragColor = vec4(col * gain, uOpacity);
      }
    `,
    transparent: true,
    depthWrite: false,
  });
}

function createBridgeStarHaloMaterial(colorHex: string): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(colorHex) },
      uOpacity: { value: 0 },
      uHover: { value: 0 },
      uTime: { value: 0 },
      uPhase: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vNormal;
      varying vec3 vViewDir;
      void main() {
        vNormal = normalize(normalMatrix * normal);
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uOpacity;
      uniform float uHover;
      uniform float uTime;
      uniform float uPhase;
      varying vec3 vNormal;
      varying vec3 vViewDir;
      void main() {
        if (uOpacity <= 0.002) discard;
        float ndotv = max(0.0, dot(normalize(vNormal), normalize(vViewDir)));
        float shimmer = 0.9 + 0.1 * sin(uTime * 1.8 + uPhase);
        float glow = pow(ndotv, 2.3) * (0.72 + uHover * 0.72) * shimmer;
        gl_FragColor = vec4(uColor * (1.28 + uHover * 0.55), glow * uOpacity);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
}

function createBridgeStarSpikeMaterial(colorHex: string): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(colorHex) },
      uOpacity: { value: 0 },
      uHover: { value: 0 },
      uTime: { value: 0 },
      uPhase: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uOpacity;
      uniform float uHover;
      uniform float uTime;
      uniform float uPhase;
      varying vec2 vUv;
      void main() {
        if (uOpacity <= 0.002) discard;
        vec2 p = (vUv - 0.5) * 2.0;
        float r = length(p);
        if (r > 1.0) discard;
        float twinkle = 0.92 + 0.08 * sin(uTime * 2.2 + uPhase);
        float spikeH = exp(-abs(p.y) * 34.0) * exp(-abs(p.x) * 3.4);
        float spikeV = exp(-abs(p.x) * 34.0) * exp(-abs(p.y) * 3.4);
        float core = exp(-r * r * 18.0) * 0.55;
        float lum = (core + (spikeH + spikeV) * (0.48 + uHover * 0.55)) * twinkle * smoothstep(1.0, 0.7, r);
        vec3 col = mix(uColor, vec3(1.0), clamp(core * 0.6, 0.0, 0.85));
        gl_FragColor = vec4(col * 1.25, clamp(lum * uOpacity, 0.0, 0.92));
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
}

function createCircleLoop(radius: number, colorHex: number, opacity: number): {
  line: THREE.LineLoop;
  geo: THREE.BufferGeometry;
  mat: THREE.LineBasicMaterial;
} {
  const segs = 128;
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i < segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    pts.push(new THREE.Vector3(Math.cos(a) * radius, 0, Math.sin(a) * radius));
  }
  const geo = new THREE.BufferGeometry().setFromPoints(pts);
  const mat = new THREE.LineBasicMaterial({
    color: colorHex,
    transparent: true,
    opacity,
    depthWrite: false,
  });
  return { line: new THREE.LineLoop(geo, mat), geo, mat };
}

export function createSolarSkyBridge(): SolarSkyBridgeAssembly {
  const root = new THREE.Group();
  root.name = 'solar-to-neighborhood-sky-bridge';
  root.visible = false;

  const disposables: Array<{ dispose: () => void }> = [];

  // Gossamer volumetric Heliopause plasma sheath (no CAD wireframe lat/lon lines)
  const shellGeo = new THREE.SphereGeometry(SOLAR_BRIDGE_HELIOPAUSE_R, 42, 28);
  const shellMat = createHeliopauseShellMaterial();
  const shellMesh = new THREE.Mesh(shellGeo, shellMat);
  shellMesh.name = 'heliopause-boundary-shell';
  root.add(shellMesh);
  disposables.push(shellGeo, shellMat);

  // Subtle whisper-faint Heliopause & ICRS celestial equator astrometric arcs
  const helioRing = createCircleLoop(SOLAR_BRIDGE_HELIOPAUSE_R, 0x38bdf8, 0);
  root.add(helioRing.line);
  disposables.push(helioRing.geo, helioRing.mat);

  const icrsEqRing = createCircleLoop(320, 0x2dd4bf, 0);
  icrsEqRing.line.rotation.x = -OBLIQUITY_J2000_RAD;
  root.add(icrsEqRing.line);
  disposables.push(icrsEqRing.geo, icrsEqRing.mat);

  const sharedCoreGeo = new THREE.SphereGeometry(1, 20, 16);
  const sharedSpikeGeo = new THREE.PlaneGeometry(1, 1);
  const sharedHitGeo = new THREE.SphereGeometry(1, 10, 8);
  disposables.push(sharedCoreGeo, sharedSpikeGeo, sharedHitGeo);

  const beacons: SolarBridgeBeacon[] = [];
  const byId: Record<string, SolarBridgeBeacon> = {};
  const interactables: THREE.Object3D[] = [];

  STELLAR_CATALOG.forEach((entry, idx) => {
    if (entry.id === 'sol') return;

    // Exact J2000 ICRS direction -> Solar System Ecliptic direction
    const ecVec = icrsToEclipticVec3(entry.positionLy.x, entry.positionLy.y, entry.positionLy.z);
    const dir = new THREE.Vector3(ecVec.x, ecVec.y, ecVec.z);
    if (dir.lengthSq() < 1e-12) return;
    dir.normalize();

    const shellDist = 335 + 20 * Math.log1p(entry.distanceLy);
    const localPos = dir.clone().multiplyScalar(shellDist);

    // Subtle bearing filament — invisible by default, illuminates only on star hover
    const rayGeo = new THREE.BufferGeometry().setFromPoints([
      dir.clone().multiplyScalar(SOLAR_BRIDGE_HELIOPAUSE_R),
      dir.clone().multiplyScalar(shellDist - 3.6),
    ]);
    const rayMat = new THREE.LineBasicMaterial({
      color: new THREE.Color(entry.accentColor),
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    const rayLine = new THREE.Line(rayGeo, rayMat);
    root.add(rayLine);
    disposables.push(rayGeo, rayMat);

    const baseScale =
      entry.id === 'betelgeuse'
        ? 3.8
        : entry.id === 'sirius' || entry.id === 'vega'
          ? 2.8
          : entry.category === 'neutron'
            ? 1.85
            : 2.3;

    const coreMat = createBridgeStarCoreMaterial(
      entry.trueColorHex,
      entry.id === 'wise-0855'
    );
    const coreMesh = new THREE.Mesh(sharedCoreGeo, coreMat);
    coreMesh.position.copy(localPos);
    coreMesh.scale.setScalar(baseScale);
    root.add(coreMesh);

    const haloMat = createBridgeStarHaloMaterial(entry.accentColor);
    haloMat.uniforms.uPhase.value = idx * 1.37;
    const haloMesh = new THREE.Mesh(sharedCoreGeo, haloMat);
    haloMesh.position.copy(localPos);
    haloMesh.scale.setScalar(baseScale * 3.1);
    root.add(haloMesh);

    const spikeMat = createBridgeStarSpikeMaterial(entry.accentColor);
    spikeMat.uniforms.uPhase.value = idx * 2.11;
    const spikeMesh = new THREE.Mesh(sharedSpikeGeo, spikeMat);
    spikeMesh.position.copy(localPos);
    spikeMesh.scale.setScalar(baseScale * 5.8);
    root.add(spikeMesh);

    const hitMat = new THREE.MeshBasicMaterial({ visible: false });
    const hitProxy = new THREE.Mesh(sharedHitGeo, hitMat);
    hitProxy.position.copy(localPos);
    hitProxy.scale.setScalar(Math.max(12, baseScale * 4.5));
    hitProxy.userData.stellarBridgeId = entry.id;
    hitProxy.visible = false;
    root.add(hitProxy);

    disposables.push(coreMat, haloMat, spikeMat, hitMat);

    const beacon: SolarBridgeBeacon = {
      entry,
      localPos,
      coreMesh,
      haloMesh,
      spikeMesh,
      hitProxy,
      rayMat,
      coreMat,
      haloMat,
      spikeMat,
      baseScale,
    };
    beacons.push(beacon);
    byId[entry.id] = beacon;
    interactables.push(hitProxy);
  });

  let currentVisibility = 0;

  return {
    root,
    interactables,
    beacons,
    byId,
    getVisibility: () => currentVisibility,
    update: (camDistToSun, ambientTime, hoveredBridgeId, rawDt, cameraPos) => {
      const targetVis = THREE.MathUtils.smoothstep(
        camDistToSun,
        SOLAR_BRIDGE_FADE_START,
        SOLAR_BRIDGE_FADE_END
      );
      currentVisibility = THREE.MathUtils.damp(currentVisibility, targetVis, 8, rawDt);

      if (currentVisibility <= 0.004) {
        root.visible = false;
        for (const b of beacons) b.hitProxy.visible = false;
        return 0;
      }

      root.visible = true;
      shellMat.uniforms.uOpacity.value = currentVisibility;
      shellMat.uniforms.uTime.value = ambientTime;
      helioRing.mat.opacity = 0.08 * currentVisibility;
      icrsEqRing.mat.opacity = 0.06 * currentVisibility;

      const isInteractive = currentVisibility > 0.08;
      for (const b of beacons) {
        const isHov = hoveredBridgeId === b.entry.id;
        const targetHover = isHov ? 1.0 : 0.0;
        const hov = THREE.MathUtils.damp(
          b.coreMat.uniforms.uHover.value,
          targetHover,
          12,
          rawDt
        );
        b.coreMat.uniforms.uHover.value = hov;
        b.haloMat.uniforms.uHover.value = hov;
        b.haloMat.uniforms.uTime.value = ambientTime;
        b.spikeMat.uniforms.uHover.value = hov;
        b.spikeMat.uniforms.uTime.value = ambientTime;

        b.coreMat.uniforms.uOpacity.value = currentVisibility;
        b.haloMat.uniforms.uOpacity.value = currentVisibility * 0.9;
        b.spikeMat.uniforms.uOpacity.value =
          b.entry.id === 'wise-0855' ? 0 : currentVisibility * (0.65 + hov * 0.35);

        // Keep vector rays silent unless hovered so stars appear naturally suspended in deep space
        b.rayMat.opacity = hov * 0.44 * currentVisibility;
        b.hitProxy.visible = isInteractive;

        const scaleBoost = 1.0 + hov * 0.38;
        b.coreMesh.scale.setScalar(b.baseScale * scaleBoost);
        b.haloMesh.scale.setScalar(b.baseScale * 3.1 * scaleBoost);
        b.spikeMesh.scale.setScalar(b.baseScale * 5.8 * scaleBoost);
        if (cameraPos) {
          b.spikeMesh.lookAt(cameraPos);
        }
      }

      return currentVisibility;
    },
    dispose: () => {
      for (const d of disposables) {
        d.dispose();
      }
    },
  };
}
