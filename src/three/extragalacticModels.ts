import * as THREE from 'three';
import {
  EXTRAGALACTIC_CATALOG,
  ExtragalacticEntry,
  ExtragalacticTier,
  UNIVERSE_CMB_RADIUS_UNITS,
} from '../astronomy/extragalacticCatalog';
import { GLSL_SIMPLEX_NOISE_3D } from './glslNoise';

export interface ExtragalacticStageHandles {
  root: THREE.Group;
  localGroupRoot: THREE.Group;
  superclusterRoot: THREE.Group;
  universeRoot: THREE.Group;
  interactablesByTier: Record<ExtragalacticTier, THREE.Object3D[]>;
  getEntryWorldPos: (id: string, out: THREE.Vector3) => boolean;
  getRecommendedFocusDistance: (id: string) => number;
  update: (
    rawDt: number,
    ambientTime: number,
    activeTier: ExtragalacticTier | null,
    selectedId: string | null,
    hoveredId: string | null,
    showRings: boolean
  ) => void;
  dispose: () => void;
}

function seededRand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function createDistanceRing(
  radius: number,
  colorHex: number,
  opacity: number,
  segments = 128
): THREE.LineLoop {
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i < segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    pts.push(new THREE.Vector3(Math.cos(a) * radius, 0, Math.sin(a) * radius));
  }
  const geo = new THREE.BufferGeometry().setFromPoints(pts);
  const mat = new THREE.LineBasicMaterial({
    color: colorHex,
    transparent: true,
    opacity,
    depthWrite: false,
  });
  return new THREE.LineLoop(geo, mat);
}

/**
 * Generates a scientifically structured logarithmic-spiral galaxy disk texture
 * with accurate arm count, pitch angle, dust-lane attenuation, H II star-forming knots,
 * optional central galactic bar (SBbc), and Population I/II radial color gradient.
 */
function createSpiralGalaxyDiskTexture(
  arms: number,
  coreHex: string,
  armHex: string,
  hasBar: boolean,
  pitchTwist: number,
  seed: number
): THREE.CanvasTexture {
  const size = 512;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const data = img.data;

  const coreCol = new THREE.Color(coreHex);
  const armCol = new THREE.Color(armHex);
  const hiiCol = new THREE.Color('#f472b6');
  const dustCol = new THREE.Color('#1c1412');

  const half = size * 0.5;
  const phaseOffset = (seed % 100) * 0.0628;

  for (let y = 0; y < size; y++) {
    const ny = (y - half) / half;
    for (let x = 0; x < size; x++) {
      const nx = (x - half) / half;
      const r = Math.hypot(nx, ny);
      const idx = (y * size + x) * 4;
      if (r >= 0.995) {
        data[idx] = 0;
        data[idx + 1] = 0;
        data[idx + 2] = 0;
        data[idx + 3] = 0;
        continue;
      }

      const theta = Math.atan2(ny, nx);
      const logR = Math.log(Math.max(0.035, r));

      // Logarithmic spiral wave: theta - pitch * ln(r)
      const spiralPhase = theta * arms - logR * pitchTwist * arms + phaseOffset;
      const primaryWave = 0.5 + 0.5 * Math.cos(spiralPhase);
      const armRidge = Math.pow(primaryWave, 3.1);

      // Secondary inter-arm spurs for realistic flocculent spiral morphology
      const spurWave = 0.5 + 0.5 * Math.cos(spiralPhase * 2.0 + r * 9.5 + seed * 0.13);
      const spur = Math.pow(spurWave, 4.5) * 0.34;

      // Trailing dark molecular dust lane slightly inside the luminous spiral shock front
      const dustPhase = spiralPhase + 0.58;
      const dustBand = Math.pow(0.5 + 0.5 * Math.cos(dustPhase), 5.0) * Math.exp(-r * 2.1) * 0.52;

      // Exponential Freeman disk + de Vaucouleurs bulge profile
      const bulge = Math.exp(-Math.pow(r / 0.155, 1.35));
      const disk = Math.exp(-r * 2.85) * (1.0 - Math.pow(r, 4.0));
      const bar = hasBar
        ? Math.exp(-(nx * nx) / 0.065 - (ny * ny) / 0.0085) * 0.72
        : 0.0;

      // Localized H II ionized hydrogen star-forming knots along spiral shock ridges
      const knotHash =
        Math.sin(nx * 41.7 + ny * 29.3 + seed) * Math.cos(nx * 23.1 - ny * 47.9 - seed * 0.5);
      const hii =
        r > 0.18 && r < 0.78
          ? Math.max(0, knotHash - 0.72) * 3.2 * armRidge * Math.exp(-r * 1.4)
          : 0.0;

      const edgeTaper = Math.max(0, Math.min(1, (0.99 - r) / 0.24));
      const smoothEdge = edgeTaper * edgeTaper * (3 - 2 * edgeTaper);

      const armEnergy = (armRidge * 0.85 + spur) * disk * 1.55;
      const rawLum = (bulge * 1.18 + bar * 0.92 + disk * 0.28 + armEnergy) * smoothEdge;
      const attenuatedLum = Math.max(0, rawLum * (1.0 - dustBand * (1.0 - bulge * 0.75)));

      // Color interpolation: warm Population II core/bar -> crisp blue-white Population I arms -> H II knots
      const coreMix = Math.min(1, bulge * 0.95 + bar * 0.65);
      let cr = armCol.r * (1 - coreMix) + coreCol.r * coreMix;
      let cg = armCol.g * (1 - coreMix) + coreCol.g * coreMix;
      let cb = armCol.b * (1 - coreMix) + coreCol.b * coreMix;

      if (hii > 0.01) {
        const hm = Math.min(0.42, hii * 0.45);
        cr = cr * (1 - hm) + hiiCol.r * hm;
        cg = cg * (1 - hm) + hiiCol.g * hm;
        cb = cb * (1 - hm) + hiiCol.b * hm;
      }

      if (dustBand > 0.05) {
        const dm = Math.min(0.55, dustBand * 0.7 * (1 - coreMix));
        cr = cr * (1 - dm) + dustCol.r * dm;
        cg = cg * (1 - dm) + dustCol.g * dm;
        cb = cb * (1 - dm) + dustCol.b * dm;
      }

      const alpha = Math.max(0, Math.min(1, attenuatedLum * 1.15));
      const gain = Math.min(1.45, 0.7 + attenuatedLum * 0.85);
      data[idx] = Math.min(255, Math.round(cr * gain * 255));
      data[idx + 1] = Math.min(255, Math.round(cg * gain * 255));
      data[idx + 2] = Math.min(255, Math.round(cb * gain * 255));
      data[idx + 3] = Math.min(255, Math.round(alpha * 255));
    }
  }

  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Creates a smooth physical Sérsic / de Vaucouleurs surface-brightness 3D ellipsoidal shader
 * for galactic bulges, dwarf elliptical/spheroidal galaxies, and galaxy cluster BCG cores.
 */
function createSersicEllipsoidMaterial(
  coreHex: string,
  outerHex: string,
  power: number,
  opacity: number
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uCore: { value: new THREE.Color(coreHex) },
      uOuter: { value: new THREE.Color(outerHex) },
      uPower: { value: power },
      uOpacity: { value: opacity },
    },
    vertexShader: /* glsl */ `
      varying vec3 vNormalDir;
      varying vec3 vViewDir;
      void main() {
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vNormalDir = normalize(normalMatrix * normal);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uCore;
      uniform vec3 uOuter;
      uniform float uPower;
      uniform float uOpacity;
      varying vec3 vNormalDir;
      varying vec3 vViewDir;
      void main() {
        float ndv = clamp(abs(dot(normalize(vNormalDir), normalize(vViewDir))), 0.0, 1.0);
        float profile = pow(ndv, uPower);
        vec3 col = mix(uOuter, uCore, pow(ndv, 1.4));
        float alpha = profile * uOpacity;
        if (alpha < 0.005) discard;
        gl_FragColor = vec4(col * (0.75 + 0.55 * profile), alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.FrontSide,
  });
}

/**
 * Creates a Planck-inspired Cosmic Microwave Background (CMB) spherical shell shader
 * representing the 93 Gly diameter surface of last scattering (z ≈ 1090, t ≈ 380,000 yr).
 */
function createCmbHorizonMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: 0.56 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldDir;
      varying vec3 vNormalV;
      varying vec3 vViewDir;
      void main() {
        vWorldDir = normalize(position);
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vNormalV = normalize(normalMatrix * normal);
        vViewDir = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uOpacity;
      varying vec3 vWorldDir;
      varying vec3 vNormalV;
      varying vec3 vViewDir;
      ${GLSL_SIMPLEX_NOISE_3D}
      void main() {
        vec3 p = vWorldDir * 3.6 + vec3(uTime * 0.0012, 0.0, 0.0);
        float n1 = snoise(p);
        float n2 = snoise(p * 2.35 + 11.7) * 0.5;
        float n3 = snoise(p * 5.2 - 4.3) * 0.25;
        float temp = clamp(0.5 + (n1 + n2 + n3) * 0.34, 0.0, 1.0);

        // Calibrated Planck false-color anisotropy spectrum (ΔT/T ~ 10^-5)
        vec3 coldDeep = vec3(0.04, 0.14, 0.38);
        vec3 coldCyan = vec3(0.11, 0.42, 0.68);
        vec3 midTeal  = vec3(0.24, 0.58, 0.56);
        vec3 warmGold = vec3(0.84, 0.62, 0.22);
        vec3 hotAmber = vec3(0.86, 0.28, 0.12);

        vec3 col = mix(coldDeep, coldCyan, smoothstep(0.0, 0.3, temp));
        col = mix(col, midTeal, smoothstep(0.28, 0.52, temp));
        col = mix(col, warmGold, smoothstep(0.5, 0.76, temp));
        col = mix(col, hotAmber, smoothstep(0.75, 1.0, temp));

        float rim = 1.0 - abs(dot(normalize(vNormalV), normalize(vViewDir)));
        float alpha = uOpacity * (0.28 + 0.72 * pow(rim, 1.35));
        gl_FragColor = vec4(col * (0.68 + 0.55 * rim), clamp(alpha, 0.0, 0.74));
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
}

function createSelectionReticle(radius: number, colorHex: string): {
  line: THREE.LineLoop;
  mat: THREE.LineBasicMaterial;
  geo: THREE.BufferGeometry;
} {
  const segs = 48;
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i < segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    pts.push(new THREE.Vector3(Math.cos(a) * radius, Math.sin(a) * radius, 0));
  }
  const geo = new THREE.BufferGeometry().setFromPoints(pts);
  const mat = new THREE.LineBasicMaterial({
    color: new THREE.Color(colorHex),
    transparent: true,
    opacity: 0,
    depthWrite: false,
  });
  const line = new THREE.LineLoop(geo, mat);
  line.visible = false;
  return { line, mat, geo };
}

/**
 * Builds the lazy-loaded extragalactic stages (Local Group, Laniakea Supercluster,
 * and Observable Universe) using structured 3D geometric models and instanced galaxy
 * assemblies with zero random background star particles or synthetic fog clouds.
 */
export function createExtragalacticStage(isMobile: boolean): ExtragalacticStageHandles {
  const root = new THREE.Group();
  root.name = 'extragalactic-stage-root';
  root.visible = false;

  const localGroupRoot = new THREE.Group();
  localGroupRoot.name = 'tier-localgroup';
  localGroupRoot.visible = false;
  root.add(localGroupRoot);

  const superclusterRoot = new THREE.Group();
  superclusterRoot.name = 'tier-supercluster';
  superclusterRoot.visible = false;
  root.add(superclusterRoot);

  const universeRoot = new THREE.Group();
  universeRoot.name = 'tier-universe';
  universeRoot.visible = false;
  root.add(universeRoot);

  const disposables: Array<{ dispose: () => void }> = [];
  const interactablesByTier: Record<ExtragalacticTier, THREE.Object3D[]> = {
    localgroup: [],
    supercluster: [],
    universe: [],
  };
  const nodeById: Record<string, THREE.Object3D> = {};
  const reticleById: Record<string, { line: THREE.LineLoop; mat: THREE.LineBasicMaterial }> = {};
  const rotatingDisks: Array<{ obj: THREE.Object3D; speed: number }> = [];
  const scaleRingsGroups: THREE.Group[] = [];

  // Shared unit geometries for clean instancing & multi-part models
  const unitSphereGeo = new THREE.SphereGeometry(1, 24, 18);
  const lowSphereGeo = new THREE.SphereGeometry(1, 10, 8);
  const hitSphereGeo = new THREE.SphereGeometry(1, 12, 10);
  const hitMat = new THREE.MeshBasicMaterial({
    transparent: true,
    opacity: 0,
    depthWrite: false,
  });
  disposables.push(unitSphereGeo, lowSphereGeo, hitSphereGeo, hitMat);

  const registerInteractiveNode = (
    entry: ExtragalacticEntry,
    parent: THREE.Group,
    visualGroup: THREE.Group
  ) => {
    visualGroup.position.set(entry.pos.x, entry.pos.y, entry.pos.z);
    visualGroup.name = `eg-${entry.id}`;
    parent.add(visualGroup);
    nodeById[entry.id] = visualGroup;

    if (entry.kind !== 'horizon') {
      const hit = new THREE.Mesh(hitSphereGeo, hitMat);
      hit.scale.setScalar(Math.max(entry.visualRadius * 1.45, entry.tier === 'universe' ? 14 : 5.5));
      hit.userData = { extragalacticId: entry.id, extragalacticTier: entry.tier };
      visualGroup.add(hit);
      interactablesByTier[entry.tier].push(hit);

      const ret = createSelectionReticle(entry.visualRadius * 1.4, entry.accentHex);
      ret.line.rotation.x = Math.PI / 2;
      visualGroup.add(ret.line);
      reticleById[entry.id] = { line: ret.line, mat: ret.mat };
      disposables.push(ret.geo, ret.mat);
    }
  };

  // =========================================================================
  // TIER 5: LOCAL GROUP OF GALAXIES (1 unit = 0.05 Mly)
  // Composite 3D models: spiral disk + oblate Sérsic bulge + central bar + halo ring.
  // Zero random background star particles.
  // =========================================================================
  const lgRings = new THREE.Group();
  for (const [r, major] of [
    [20, false],  // 1 Mly
    [50, true],   // 2.5 Mly (Andromeda M31 shell)
    [100, true],  // 5 Mly
    [180, false], // 9 Mly (Local Group zero-velocity surface)
  ] as const) {
    const loop = createDistanceRing(r, major ? 0x38bdf8 : 0x334155, major ? 0.18 : 0.09);
    lgRings.add(loop);
    disposables.push(loop.geometry, loop.material as THREE.Material);
  }
  localGroupRoot.add(lgRings);
  scaleRingsGroups.push(lgRings);

  // MW <-> Andromeda (M31) mutual gravitational infall geodesic (~110 km/s radial velocity)
  const mwEntry = EXTRAGALACTIC_CATALOG.find((e) => e.id === 'lg-milky-way');
  const m31Entry = EXTRAGALACTIC_CATALOG.find((e) => e.id === 'lg-andromeda');
  if (mwEntry && m31Entry) {
    const p0 = new THREE.Vector3(mwEntry.pos.x, mwEntry.pos.y, mwEntry.pos.z);
    const p2 = new THREE.Vector3(m31Entry.pos.x, m31Entry.pos.y, m31Entry.pos.z);
    const p1 = p0.clone().lerp(p2, 0.5).add(new THREE.Vector3(0, 4.5, 0));
    const curve = new THREE.QuadraticBezierCurve3(p0, p1, p2);
    const geo = new THREE.BufferGeometry().setFromPoints(curve.getPoints(48));
    const mat = new THREE.LineDashedMaterial({
      color: 0x7dd3fc,
      dashSize: 2.2,
      gapSize: 1.5,
      transparent: true,
      opacity: 0.32,
      depthWrite: false,
    });
    const line = new THREE.Line(geo, mat);
    line.computeLineDistances();
    lgRings.add(line);
    disposables.push(geo, mat);
  }

  for (const entry of EXTRAGALACTIC_CATALOG.filter((e) => e.tier === 'localgroup')) {
    const g = new THREE.Group();
    if (entry.kind === 'spiral') {
      const tiltGroup = new THREE.Group();
      if (entry.tilt) tiltGroup.rotation.set(entry.tilt[0], entry.tilt[1], entry.tilt[2]);
      g.add(tiltGroup);

      const isM31 = entry.id === 'lg-andromeda';
      const isM33 = entry.id === 'lg-triangulum';
      const isMW = entry.id === 'lg-milky-way';

      // 1. Primary logarithmic spiral galactic disk (high-res procedural texture, zero noise dots)
      const diskTex = createSpiralGalaxyDiskTexture(
        isM33 ? 2 : isM31 ? 2 : 4,
        isM31 ? '#fde68a' : '#fff7ed',
        isM31 ? '#93c5fd' : isM33 ? '#60a5fa' : entry.accentHex,
        isMW || isM31,
        isM33 ? 1.55 : isM31 ? 2.65 : 2.25,
        entry.id.length * 733 + 19
      );
      const diskGeo = new THREE.PlaneGeometry(entry.visualRadius * 2.15, entry.visualRadius * 2.15);
      diskGeo.rotateX(-Math.PI / 2);
      const diskMat = new THREE.MeshBasicMaterial({
        map: diskTex,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      });
      const diskMesh = new THREE.Mesh(diskGeo, diskMat);
      tiltGroup.add(diskMesh);
      disposables.push(diskTex, diskGeo, diskMat);
      rotatingDisks.push({ obj: diskMesh, speed: isM31 ? 0.035 : isM33 ? 0.06 : 0.048 });

      // 2. Subtle vertical stellar thick-disk silhouette (gives true 3D thickness when viewed edge-on)
      const thickMat = createSersicEllipsoidMaterial(
        isM31 ? '#fef3c7' : '#e0f2fe',
        entry.accentHex,
        2.8,
        0.2
      );
      const thickDisk = new THREE.Mesh(unitSphereGeo, thickMat);
      thickDisk.scale.set(entry.visualRadius * 0.86, entry.visualRadius * 0.065, entry.visualRadius * 0.86);
      tiltGroup.add(thickDisk);
      disposables.push(thickMat);

      // 3. 3D Oblate Spheroidal Galactic Bulge (Population II warm K/M-giant core)
      const bulgeMat = createSersicEllipsoidMaterial(
        '#fffbeb',
        isM31 ? '#f59e0b' : '#fdba74',
        2.35,
        0.56
      );
      const bulge = new THREE.Mesh(unitSphereGeo, bulgeMat);
      const bulgeR = entry.visualRadius * (isM31 ? 0.22 : isM33 ? 0.14 : 0.2);
      bulge.scale.set(bulgeR, bulgeR * 0.52, bulgeR);
      tiltGroup.add(bulge);
      disposables.push(bulgeMat);

      // 4. Central Galactic Bar (SBbc Milky Way & inner triaxial bar in M31)
      if (isMW || isM31) {
        const barMat = createSersicEllipsoidMaterial('#fffbeb', '#fcd34d', 2.4, 0.52);
        const bar = new THREE.Mesh(unitSphereGeo, barMat);
        bar.scale.set(entry.visualRadius * 0.42, entry.visualRadius * 0.08, entry.visualRadius * 0.11);
        bar.rotation.y = isMW ? 0.48 : 0.22;
        tiltGroup.add(bar);
        disposables.push(barMat);
      }

      // 5. Crisp equatorial optical radius ring (D25 isophote)
      const isoRing = createDistanceRing(entry.visualRadius * 1.02, new THREE.Color(entry.accentHex).getHex(), 0.22, 64);
      tiltGroup.add(isoRing);
      disposables.push(isoRing.geometry, isoRing.material as THREE.Material);
    } else {
      // Dwarf elliptical (dE/dSph) & barred irregular (Irr) 3D ellipsoidal models
      const isIrregular =
        entry.id === 'lg-lmc' ||
        entry.id === 'lg-smc' ||
        entry.id === 'lg-ngc6822' ||
        entry.id === 'lg-ic10';
      const isWarmElliptical =
        entry.id === 'lg-m32' || entry.id === 'lg-m110' || entry.id === 'lg-ngc147' || entry.id === 'lg-ngc185';

      const outerMat = createSersicEllipsoidMaterial(
        isWarmElliptical ? '#fef3c7' : '#e0f2fe',
        entry.accentHex,
        isWarmElliptical ? 1.85 : 2.35,
        isIrregular ? 0.68 : 0.78
      );
      const body = new THREE.Mesh(unitSphereGeo, outerMat);
      const r = entry.visualRadius;
      if (isIrregular) {
        body.scale.set(r * 1.15, r * 0.34, r * 0.68);
        body.rotation.set(0.32, (entry.id.length * 0.9) % Math.PI, -0.24);
      } else {
        body.scale.set(r * 0.95, r * 0.62, r * 0.78);
      }
      g.add(body);
      disposables.push(outerMat);

      // Dense luminous inner core / star-forming bar
      const coreMat = createSersicEllipsoidMaterial(
        '#ffffff',
        isWarmElliptical ? '#fcd34d' : '#7dd3fc',
        2.0,
        0.85
      );
      const core = new THREE.Mesh(unitSphereGeo, coreMat);
      if (isIrregular) {
        core.scale.set(r * 0.58, r * 0.16, r * 0.22);
        core.rotation.copy(body.rotation);
      } else {
        core.scale.setScalar(r * 0.38);
      }
      g.add(core);
      disposables.push(coreMat);
    }
    registerInteractiveNode(entry, localGroupRoot, g);
  }

  // =========================================================================
  // TIER 6: VIRGO & LANIAKEA SUPERCLUSTER (1 unit = 2.0 Mly)
  // Structured 3D galaxy cluster assemblies + instanced member galaxy disks +
  // Tully et al. (2014) 3D TubeGeometry gravitational velocity-flow filaments.
  // =========================================================================
  const scRings = new THREE.Group();
  for (const [r, major] of [
    [25, false],  // 50 Mly
    [75, true],   // 150 Mly
    [150, true],  // 300 Mly
    [300, false], // 600 Mly
  ] as const) {
    const loop = createDistanceRing(r, major ? 0xf59e0b : 0x334155, major ? 0.16 : 0.08);
    scRings.add(loop);
    disposables.push(loop.geometry, loop.material as THREE.Material);
  }
  superclusterRoot.add(scRings);
  scaleRingsGroups.push(scRings);

  // Tully et al. (2014) Laniakea gravitational flow streamlines (3D tubes converging on Great Attractor & Shapley)
  const ga = EXTRAGALACTIC_CATALOG.find((e) => e.id === 'sc-great-attractor');
  const shapley = EXTRAGALACTIC_CATALOG.find((e) => e.id === 'sc-shapley');
  const scEntries = EXTRAGALACTIC_CATALOG.filter((e) => e.tier === 'supercluster');
  if (ga) {
    const gaPos = new THREE.Vector3(ga.pos.x, ga.pos.y, ga.pos.z);
    const tubeMat = new THREE.MeshBasicMaterial({
      color: 0xf59e0b,
      transparent: true,
      opacity: 0.19,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const lineMat = new THREE.LineBasicMaterial({
      color: 0xfbbf24,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
    });
    disposables.push(tubeMat, lineMat);

    for (const src of scEntries) {
      if (src.id === 'sc-great-attractor' || src.id === 'sc-shapley' || src.id === 'sc-perseus-pisces') {
        continue;
      }
      const p0 = new THREE.Vector3(src.pos.x, src.pos.y, src.pos.z);
      const mid = p0.clone().lerp(gaPos, 0.5);
      mid.y += (src.pos.x > 0 ? 1 : -1) * 7.5;
      const curve = new THREE.QuadraticBezierCurve3(p0, mid, gaPos);
      const tGeo = new THREE.TubeGeometry(curve, 28, 0.42, 6, false);
      superclusterRoot.add(new THREE.Mesh(tGeo, tubeMat));
      const lGeo = new THREE.BufferGeometry().setFromPoints(curve.getPoints(36));
      superclusterRoot.add(new THREE.Line(lGeo, lineMat));
      disposables.push(tGeo, lGeo);
    }

    if (shapley) {
      const shPos = new THREE.Vector3(shapley.pos.x, shapley.pos.y, shapley.pos.z);
      const mid = gaPos.clone().lerp(shPos, 0.5).add(new THREE.Vector3(0, 12, -8));
      const bridgeCurve = new THREE.QuadraticBezierCurve3(gaPos, mid, shPos);
      const bTubeGeo = new THREE.TubeGeometry(bridgeCurve, 32, 0.72, 6, false);
      const bTubeMat = new THREE.MeshBasicMaterial({
        color: 0xfb923c,
        transparent: true,
        opacity: 0.24,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      superclusterRoot.add(new THREE.Mesh(bTubeGeo, bTubeMat));
      disposables.push(bTubeGeo, bTubeMat);
    }
  }

  // Instanced miniature elliptical/lenticular galaxy disks strictly inside real cluster halos
  {
    const rng = seededRand(20140903);
    const perCluster = isMobile ? 28 : 54;
    const totalMembers = scEntries.length * perCluster;
    const memberMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const inst = new THREE.InstancedMesh(lowSphereGeo, memberMat, totalMembers);
    const dummy = new THREE.Object3D();
    const tmpCol = new THREE.Color();
    const warmTint = new THREE.Color('#fde68a');
    let cursor = 0;

    for (const entry of scEntries) {
      const baseCol = new THREE.Color(entry.accentHex);
      const haloR = entry.visualRadius * 1.85;
      for (let k = 0; k < perCluster; k++) {
        // NFW-like radial concentration toward cluster center
        const u = Math.pow(rng(), 1.65);
        const r = entry.visualRadius * 0.22 + u * haloR;
        const theta = rng() * Math.PI * 2;
        const phi = Math.acos(2 * rng() - 1);
        dummy.position.set(
          entry.pos.x + r * Math.sin(phi) * Math.cos(theta),
          entry.pos.y + r * Math.cos(phi) * 0.62,
          entry.pos.z + r * Math.sin(phi) * Math.sin(theta)
        );
        dummy.rotation.set(rng() * Math.PI, rng() * Math.PI, rng() * Math.PI);
        const s = (0.35 + (1 - u) * 0.65) * (0.55 + rng() * 0.55);
        // Realistic flattened galaxy disk/ellipsoid geometry
        dummy.scale.set(s * 1.4, s * 0.38, s * 1.1);
        dummy.updateMatrix();
        inst.setMatrixAt(cursor, dummy.matrix);

        tmpCol.copy(baseCol).lerp(warmTint, (1 - u) * 0.55);
        inst.setColorAt(cursor, tmpCol);
        cursor++;
      }
    }
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    inst.computeBoundingSphere();
    superclusterRoot.add(inst);
    disposables.push(memberMat);
  }

  for (const entry of scEntries) {
    const g = new THREE.Group();
    const isHome = entry.id === 'sc-localgroup';

    // 1. Intracluster Medium (ICM) dark-matter/X-ray gravitational potential halo shell
    const haloMat = createSersicEllipsoidMaterial(
      isHome ? '#7dd3fc' : '#fef3c7',
      entry.accentHex,
      2.4,
      isHome ? 0.55 : 0.44
    );
    const halo = new THREE.Mesh(unitSphereGeo, haloMat);
    halo.scale.set(entry.visualRadius * 1.35, entry.visualRadius * 0.92, entry.visualRadius * 1.25);
    g.add(halo);
    disposables.push(haloMat);

    // 2. Central Brightest Cluster Galaxy (BCG) cD elliptical core
    const bcgMat = createSersicEllipsoidMaterial('#ffffff', entry.accentHex, 1.8, 0.96);
    const bcg = new THREE.Mesh(unitSphereGeo, bcgMat);
    bcg.scale.set(entry.visualRadius * 0.48, entry.visualRadius * 0.34, entry.visualRadius * 0.42);
    g.add(bcg);
    disposables.push(bcgMat);

    // 3. Virial radius equatorial ring
    const vRing = createDistanceRing(
      entry.visualRadius * 1.35,
      new THREE.Color(entry.accentHex).getHex(),
      isHome ? 0.42 : 0.2,
      48
    );
    g.add(vRing);
    disposables.push(vRing.geometry, vRing.material as THREE.Material);

    registerInteractiveNode(entry, superclusterRoot, g);
  }

  // =========================================================================
  // TIER 7: OBSERVABLE UNIVERSE & COSMIC WEB (1 unit = 0.12 Gly, R_CMB = 387.5)
  // True 3D filamentary node-and-ridge Cosmic Web + Boötes Void geodesic +
  // Planck-calibrated 93 Gly CMB Horizon sphere. Zero unattached noise dots.
  // =========================================================================
  const uniRings = new THREE.Group();
  for (const [r, major] of [
    [83.3, false],  // 10 Gly radius
    [166.7, true],  // 20 Gly radius
    [291.7, false], // 35 Gly radius
    [UNIVERSE_CMB_RADIUS_UNITS, true], // 46.5 Gly comoving radius (93 Gly diameter)
  ] as const) {
    const loop = createDistanceRing(r, major ? 0x38bdf8 : 0x334155, major ? 0.22 : 0.09, 144);
    uniRings.add(loop);
    disposables.push(loop.geometry, loop.material as THREE.Material);
  }
  universeRoot.add(uniRings);
  scaleRingsGroups.push(uniRings);

  // Deterministic 3D filamentary Cosmic Web graph (supercluster nodes + connecting ridges)
  {
    const rng = seededRand(93000001);
    const maxWebR = UNIVERSE_CMB_RADIUS_UNITS * 0.91;
    const nodeCount = isMobile ? 160 : 280;
    const bootes = EXTRAGALACTIC_CATALOG.find((e) => e.id === 'uni-bootes-void');
    const bootesPos = bootes ? new THREE.Vector3(bootes.pos.x, bootes.pos.y, bootes.pos.z) : null;
    const bootesClearR = bootes ? bootes.visualRadius * 1.15 : 0;

    const nodes: THREE.Vector3[] = [];
    let guard = 0;
    while (nodes.length < nodeCount && guard < nodeCount * 8) {
      guard++;
      const r = maxWebR * Math.cbrt(rng());
      const theta = rng() * Math.PI * 2;
      const phi = Math.acos(2 * rng() - 1);
      const p = new THREE.Vector3(
        r * Math.sin(phi) * Math.cos(theta),
        r * Math.cos(phi),
        r * Math.sin(phi) * Math.sin(theta)
      );
      // Respect the Boötes Void under-density
      if (bootesPos && p.distanceTo(bootesPos) < bootesClearR) continue;
      nodes.push(p);
    }

    // Connect nearby supercluster nodes into clean cosmic-web filaments (nearest 3 neighbors within threshold)
    const maxEdgeLen = isMobile ? 102 : 84;
    const edgeVerts: number[] = [];
    const edgeCols: number[] = [];
    const cNode = new THREE.Color('#93c5fd');
    const cWarm = new THREE.Color('#fde68a');
    const seen = new Set<number>();

    for (let i = 0; i < nodes.length; i++) {
      const a = nodes[i];
      const neighbors: Array<{ j: number; d: number }> = [];
      for (let j = 0; j < nodes.length; j++) {
        if (i === j) continue;
        const d = a.distanceTo(nodes[j]);
        if (d < maxEdgeLen) neighbors.push({ j, d });
      }
      neighbors.sort((u, v) => u.d - v.d);
      const keep = Math.min(3, neighbors.length);
      for (let k = 0; k < keep; k++) {
        const j = neighbors[k].j;
        const key = i < j ? i * 10000 + j : j * 10000 + i;
        if (seen.has(key)) continue;
        seen.add(key);
        const b = nodes[j];
        edgeVerts.push(a.x, a.y, a.z, b.x, b.y, b.z);
        const fade = 1.0 - neighbors[k].d / maxEdgeLen;
        const col = (i + j) % 3 === 0 ? cWarm : cNode;
        const lum = 0.25 + 0.55 * fade;
        edgeCols.push(
          col.r * lum, col.g * lum, col.b * lum,
          col.r * lum, col.g * lum, col.b * lum
        );
      }
    }

    const edgeGeo = new THREE.BufferGeometry();
    edgeGeo.setAttribute('position', new THREE.Float32BufferAttribute(edgeVerts, 3));
    edgeGeo.setAttribute('color', new THREE.Float32BufferAttribute(edgeCols, 3));
    const edgeMat = new THREE.LineBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    universeRoot.add(new THREE.LineSegments(edgeGeo, edgeMat));
    disposables.push(edgeGeo, edgeMat);

    // Instanced 3D supercluster knots located strictly at filament vertices
    const knotMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.88,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const knotInst = new THREE.InstancedMesh(lowSphereGeo, knotMat, nodes.length);
    const dummy = new THREE.Object3D();
    const tmpCol = new THREE.Color();
    for (let i = 0; i < nodes.length; i++) {
      dummy.position.copy(nodes[i]);
      const s = 0.42 + rng() * 0.68;
      dummy.scale.set(s * 1.2, s * 0.85, s);
      dummy.rotation.set(rng() * Math.PI, rng() * Math.PI, 0);
      dummy.updateMatrix();
      knotInst.setMatrixAt(i, dummy.matrix);
      tmpCol.set(i % 4 === 0 ? '#fde68a' : i % 3 === 0 ? '#c4b5fd' : '#bae6fd');
      knotInst.setColorAt(i, tmpCol);
    }
    knotInst.instanceMatrix.needsUpdate = true;
    if (knotInst.instanceColor) knotInst.instanceColor.needsUpdate = true;
    knotInst.computeBoundingSphere();
    universeRoot.add(knotInst);
    disposables.push(knotMat);
  }

  // Cosmic Microwave Background (CMB) 93 Gly spherical horizon shell
  const cmbGeo = new THREE.SphereGeometry(UNIVERSE_CMB_RADIUS_UNITS, 48, 36);
  const cmbMat = createCmbHorizonMaterial();
  const cmbMesh = new THREE.Mesh(cmbGeo, cmbMat);
  cmbMesh.name = 'cmb-horizon-sphere';
  cmbMesh.renderOrder = -1;
  universeRoot.add(cmbMesh);
  disposables.push(cmbGeo, cmbMat);

  for (const entry of EXTRAGALACTIC_CATALOG.filter((e) => e.tier === 'universe')) {
    const g = new THREE.Group();
    if (entry.kind === 'void') {
      // Geodesic wireframe bounding shell for the Boötes Supervoid (~330 Mly diameter)
      const vGeo = new THREE.IcosahedronGeometry(entry.visualRadius, 1);
      const wireGeo = new THREE.WireframeGeometry(vGeo);
      vGeo.dispose();
      const wireMat = new THREE.LineBasicMaterial({
        color: 0x64748b,
        transparent: true,
        opacity: 0.48,
        depthWrite: false,
      });
      g.add(new THREE.LineSegments(wireGeo, wireMat));
      disposables.push(wireGeo, wireMat);

      const voidCoreMat = new THREE.MeshBasicMaterial({
        color: 0x020617,
        transparent: true,
        opacity: 0.55,
        depthWrite: false,
      });
      const voidCore = new THREE.Mesh(unitSphereGeo, voidCoreMat);
      voidCore.scale.setScalar(entry.visualRadius * 0.94);
      g.add(voidCore);
      disposables.push(voidCoreMat);
    } else if (entry.kind === 'horizon') {
      // Represented by the CMB horizon sphere above
    } else {
      const isHome = entry.id === 'uni-laniakea';
      const isWall = entry.kind === 'filament' || /wall|lqg/i.test(entry.id);

      if (isWall) {
        // Curved multi-node 3D filament ridge for Great Walls & Large Quasar Groups
        const span = entry.visualRadius * 1.45;
        const wallCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(-span, -span * 0.18, span * 0.25),
          new THREE.Vector3(-span * 0.35, span * 0.14, -span * 0.12),
          new THREE.Vector3(span * 0.32, -span * 0.08, -span * 0.22),
          new THREE.Vector3(span, span * 0.2, span * 0.18),
        ]);
        const wallTubeGeo = new THREE.TubeGeometry(wallCurve, 28, entry.visualRadius * 0.062, 8, false);
        const wallTubeMat = new THREE.MeshBasicMaterial({
          color: new THREE.Color(entry.accentHex),
          transparent: true,
          opacity: 0.46,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        });
        g.add(new THREE.Mesh(wallTubeGeo, wallTubeMat));
        disposables.push(wallTubeGeo, wallTubeMat);

        const knotMat = createSersicEllipsoidMaterial('#ffffff', entry.accentHex, 2.2, 0.72);
        for (const t of [0.15, 0.42, 0.68, 0.88]) {
          const k = new THREE.Mesh(unitSphereGeo, knotMat);
          k.position.copy(wallCurve.getPoint(t));
          k.scale.setScalar(entry.visualRadius * (t === 0.42 ? 0.26 : 0.17));
          g.add(k);
        }
        disposables.push(knotMat);
      } else {
        const haloMat = createSersicEllipsoidMaterial(
          '#ffffff',
          entry.accentHex,
          2.0,
          isHome ? 0.96 : 0.78
        );
        const node = new THREE.Mesh(unitSphereGeo, haloMat);
        node.scale.setScalar(entry.visualRadius * (isHome ? 0.72 : 0.85));
        g.add(node);
        disposables.push(haloMat);

        if (isHome) {
          const homeRing = createDistanceRing(entry.visualRadius * 1.45, 0x38bdf8, 0.55, 48);
          g.add(homeRing);
          disposables.push(homeRing.geometry, homeRing.material as THREE.Material);
        }
      }
    }
    registerInteractiveNode(entry, universeRoot, g);
  }

  return {
    root,
    localGroupRoot,
    superclusterRoot,
    universeRoot,
    interactablesByTier,
    getEntryWorldPos: (id, out) => {
      const obj = nodeById[id];
      if (!obj) return false;
      obj.getWorldPosition(out);
      return true;
    },
    getRecommendedFocusDistance: (id) => {
      const entry = EXTRAGALACTIC_CATALOG.find((e) => e.id === id);
      if (!entry) return 80;
      if (entry.tier === 'localgroup') return Math.max(14, entry.visualRadius * 5.2);
      if (entry.tier === 'supercluster') return Math.max(32, entry.visualRadius * 6.5);
      if (entry.kind === 'horizon') return 520;
      return Math.max(60, entry.visualRadius * 4.5);
    },
    update: (rawDt, ambientTime, activeTier, selectedId, hoveredId, showRings) => {
      root.visible = activeTier !== null;
      if (!activeTier) return;
      localGroupRoot.visible = activeTier === 'localgroup';
      superclusterRoot.visible = activeTier === 'supercluster';
      universeRoot.visible = activeTier === 'universe';

      for (let i = 0; i < scaleRingsGroups.length; i++) {
        scaleRingsGroups[i].visible = showRings;
      }

      if (activeTier === 'universe') {
        cmbMat.uniforms.uTime.value = ambientTime;
      }

      for (let i = 0; i < rotatingDisks.length; i++) {
        rotatingDisks[i].obj.rotation.y += rawDt * rotatingDisks[i].speed;
      }

      for (const entry of EXTRAGALACTIC_CATALOG) {
        if (entry.tier !== activeTier) continue;
        const ret = reticleById[entry.id];
        if (!ret) continue;
        const targetOp = selectedId === entry.id ? 0.85 : hoveredId === entry.id ? 0.55 : 0;
        ret.mat.opacity = THREE.MathUtils.damp(ret.mat.opacity, targetOp, 10, rawDt);
        ret.line.visible = ret.mat.opacity > 0.01;
        if (ret.line.visible) {
          ret.line.rotation.z = ambientTime * 0.28;
        }
      }
    },
    dispose: () => {
      for (let i = 0; i < disposables.length; i++) {
        disposables[i].dispose();
      }
    },
  };
}
