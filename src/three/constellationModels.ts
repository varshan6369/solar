import * as THREE from 'three';
import {
  equatorialToGalacticCartesian,
  MAJOR_CONSTELLATIONS,
} from '../astronomy/constellations';

export interface ConstellationLabelAnchor {
  id: string;
  name: string;
  accentColor: string;
  position: THREE.Vector3;
}

export interface ConstellationsAssembly {
  root: THREE.Group;
  lines: THREE.LineSegments;
  lineMaterial: THREE.LineBasicMaterial;
  stars: THREE.Points;
  starMaterial: THREE.ShaderMaterial;
  labelAnchors: ConstellationLabelAnchor[];
  updateConstellations: (
    opacity: number,
    elapsed: number,
    themeIntensity: number,
    pixelRatio: number
  ) => void;
}

export const CONSTELLATION_SPHERE_RADIUS = 260;

/**
 * Builds the 3D Celestial Sphere Constellation overlay for the Milky Way view:
 * - Luminous vertex-colored stick figures (THREE.LineSegments) for 12 major constellations
 * - Spectral-colored anchor stars (THREE.Points shader) with magnitude sizing & gentle twinkle
 * - Centroid anchors projected on the celestial sphere for clean non-interactive labels
 */
export function createConstellationsAssembly(): ConstellationsAssembly {
  const root = new THREE.Group();
  root.name = 'milkyway-constellations';

  const linePositions: number[] = [];
  const lineColors: number[] = [];
  const starPositions: number[] = [];
  const starColors: number[] = [];
  const starSizes: number[] = [];
  const starPhases: number[] = [];
  const labelAnchors: ConstellationLabelAnchor[] = [];

  const tmpA = new THREE.Vector3();
  const tmpB = new THREE.Vector3();
  const centroid = new THREE.Vector3();
  const accentCol = new THREE.Color();
  const starCol = new THREE.Color();

  MAJOR_CONSTELLATIONS.forEach((con, conIdx) => {
    accentCol.set(con.accentColor);
    const starWorldPts: THREE.Vector3[] = con.stars.map((s) =>
      equatorialToGalacticCartesian(s.raHours, s.decDeg, CONSTELLATION_SPHERE_RADIUS, new THREE.Vector3())
    );

    centroid.set(0, 0, 0);
    starWorldPts.forEach((pt, idx) => {
      centroid.add(pt);
      const spec = con.stars[idx];
      starPositions.push(pt.x, pt.y, pt.z);
      starCol.set(spec.color);
      starColors.push(starCol.r, starCol.g, starCol.b);
      // Map apparent magnitude (-1.5 .. 4.6) to crisp visual point size
      const magWeight = Math.max(0.15, (4.8 - spec.mag) / 6.3);
      starSizes.push(7.5 + magWeight * 12.0);
      starPhases.push((conIdx * 1.37 + idx * 0.89) % (Math.PI * 2));
    });

    if (starWorldPts.length > 0) {
      centroid.normalize().multiplyScalar(CONSTELLATION_SPHERE_RADIUS);
      labelAnchors.push({
        id: con.id,
        name: con.name,
        accentColor: con.accentColor,
        position: centroid.clone(),
      });
    }

    for (const [iA, iB] of con.edges) {
      tmpA.copy(starWorldPts[iA]);
      tmpB.copy(starWorldPts[iB]);
      linePositions.push(tmpA.x, tmpA.y, tmpA.z, tmpB.x, tmpB.y, tmpB.z);
      lineColors.push(
        accentCol.r,
        accentCol.g,
        accentCol.b,
        accentCol.r * 0.86 + 0.14,
        accentCol.g * 0.86 + 0.14,
        accentCol.b * 0.86 + 0.14
      );
    }
  });

  const lineGeo = new THREE.BufferGeometry();
  lineGeo.setAttribute('position', new THREE.Float32BufferAttribute(linePositions, 3));
  lineGeo.setAttribute('color', new THREE.Float32BufferAttribute(lineColors, 3));

  const lineMaterial = new THREE.LineBasicMaterial({
    vertexColors: true,
    transparent: true,
    opacity: 0.0,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });

  const lines = new THREE.LineSegments(lineGeo, lineMaterial);
  lines.name = 'constellation-lines';
  lines.frustumCulled = false;
  lines.renderOrder = -2;
  root.add(lines);

  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.Float32BufferAttribute(starPositions, 3));
  starGeo.setAttribute('aColor', new THREE.Float32BufferAttribute(starColors, 3));
  starGeo.setAttribute('aSize', new THREE.Float32BufferAttribute(starSizes, 1));
  starGeo.setAttribute('aPhase', new THREE.Float32BufferAttribute(starPhases, 1));

  const starMaterial = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: 0 },
      uThemeIntensity: { value: 1.0 },
      uPixelRatio: { value: 1.0 },
    },
    vertexShader: `
      attribute vec3 aColor;
      attribute float aSize;
      attribute float aPhase;

      uniform float uTime;
      uniform float uPixelRatio;

      varying vec3 vColor;
      varying float vPulse;

      void main() {
        vColor = aColor;
        vPulse = 0.84 + 0.16 * sin(uTime * 1.9 + aPhase);
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        float dist = max(140.0, -mvPosition.z);
        gl_PointSize = clamp(aSize * uPixelRatio * (520.0 / dist) * vPulse, 4.5, 22.0);
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: `
      uniform float uOpacity;
      uniform float uThemeIntensity;

      varying vec3 vColor;
      varying float vPulse;

      void main() {
        vec2 uv = gl_PointCoord - vec2(0.5);
        float d = length(uv) * 2.0;
        if (d > 1.0) discard;

        float edgeFade = smoothstep(1.0, 0.7, d);
        float core = exp(-d * d * 16.0);
        float halo = exp(-d * 3.8) * 0.55 * edgeFade;

        float ax = abs(uv.x);
        float ay = abs(uv.y);
        float spikes = (exp(-ay * 26.0) * exp(-ax * 5.0) + exp(-ax * 26.0) * exp(-ay * 5.0)) * 0.45 * edgeFade;

        float alpha = clamp((core + halo + spikes) * vPulse * uOpacity, 0.0, 1.0);
        vec3 col = mix(vColor, vec3(1.0), clamp(core * 0.55, 0.0, 0.85)) * uThemeIntensity;
        gl_FragColor = vec4(col * alpha, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });

  const stars = new THREE.Points(starGeo, starMaterial);
  stars.name = 'constellation-stars';
  stars.frustumCulled = false;
  stars.renderOrder = -1;
  root.add(stars);

  function updateConstellations(
    opacity: number,
    elapsed: number,
    themeIntensity: number,
    pixelRatio: number
  ) {
    const visible = opacity > 0.01;
    root.visible = visible;
    if (!visible) return;

    lineMaterial.opacity = Math.min(0.76, opacity * 0.66 * (0.9 + (themeIntensity - 1.0) * 0.35));
    starMaterial.uniforms.uTime.value = elapsed;
    starMaterial.uniforms.uOpacity.value = Math.min(1.0, opacity * 0.96);
    starMaterial.uniforms.uThemeIntensity.value = themeIntensity;
    starMaterial.uniforms.uPixelRatio.value = pixelRatio;
  }

  return {
    root,
    lines,
    lineMaterial,
    stars,
    starMaterial,
    labelAnchors,
    updateConstellations,
  };
}
