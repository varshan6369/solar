import * as THREE from 'three';
import {
  computeProperMotionVectorLyPerYear,
  Vec3Coords,
} from '../astronomy/coords';
import {
  STELLAR_CATALOG,
  StellarCatalogEntry,
  StellarSignatureKey,
} from '../astronomy/stellarCatalog';
import { GLSL_SIMPLEX_NOISE_3D, GLSL_VORONOI_3D } from './glslNoise';
import {
  createFresnelHaloMaterial,
  createSolarPhotosphereMaterial,
} from './celestialModels';
import { createSoftGlowSpriteTexture } from './proceduralTextures';

export interface NeighborhoodControlsState {
  starGain: number;
  starSize: number;
  bloom: number;
  exposure: number;
  timeScale: number;
  cameraDrift: number;
  labelRangeLy: number;
  flareBeamIntensity: number;
  showLabels: boolean;
  showScaleRings: boolean;
  pmTimeLapse: boolean;
  enhancedColor: boolean;
  binaryExaggerated: boolean;
  decorativeBackdrop: boolean;
  unitMode: 'ly' | 'pc';
  quality: 'high' | 'balanced';
}

export const DEFAULT_NEIGHBORHOOD_CONTROLS: NeighborhoodControlsState = {
  starGain: 1.0,
  starSize: 1.0,
  bloom: 0.42,
  exposure: 1.06,
  timeScale: 1.0,
  cameraDrift: 0.05,
  labelRangeLy: 1200,
  flareBeamIntensity: 1.0,
  showLabels: true,
  showScaleRings: false,
  pmTimeLapse: false,
  enhancedColor: false,
  binaryExaggerated: true,
  decorativeBackdrop: false,
  unitMode: 'ly',
  quality: 'high',
};

export interface StellarModelCallbacks {
  onFlareBurst?: (entryId: string, intensity: number) => void;
  onPulsarSweep?: (kind: 'vela' | 'geminga', strength: number) => void;
}

export interface StellarBodyAssembly {
  entry: StellarCatalogEntry;
  root: THREE.Group;
  primaryGroup: THREE.Group;
  primaryMesh: THREE.Mesh;
  hitProxy: THREE.Mesh;
  selectionRing: THREE.LineLoop;
  baseVisualRadius: number;
  update: (
    dtSim: number,
    rawDt: number,
    ambientTime: number,
    cameraPos: THREE.Vector3,
    controls: NeighborhoodControlsState,
    isSelected: boolean,
    isHovered: boolean
  ) => void;
  dispose: () => void;
}

function createSharedSelectionRing(radius: number, hexColor: string): THREE.LineLoop {
  const segs = 64;
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i < segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    pts.push(new THREE.Vector3(Math.cos(a) * radius, 0, Math.sin(a) * radius));
  }
  const geo = new THREE.BufferGeometry().setFromPoints(pts);
  const mat = new THREE.LineBasicMaterial({
    color: new THREE.Color(hexColor),
    transparent: true,
    opacity: 0,
    depthWrite: false,
  });
  const loop = new THREE.LineLoop(geo, mat);
  loop.rotation.x = Math.PI * 0.14;
  return loop;
}

function createOrbitLoop(radius: number, hexColor: string, opacity = 0.55): THREE.LineLoop {
  const segs = 80;
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i < segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    pts.push(new THREE.Vector3(Math.cos(a) * radius, 0, Math.sin(a) * radius));
  }
  const geo = new THREE.BufferGeometry().setFromPoints(pts);
  const mat = new THREE.LineBasicMaterial({
    color: new THREE.Color(hexColor),
    transparent: true,
    opacity,
    depthWrite: false,
  });
  return new THREE.LineLoop(geo, mat);
}

/**
 * 2. Proxima Centauri (M5.5Ve Flare Star): deep crimson convection + starspots + active flare boost uniform.
 */
function createConvectiveFlareMaterial(baseHex: string, enhancedHex: string): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uFlareBoost: { value: 0 },
      uGain: { value: 1.0 },
      uEnhanced: { value: 0.0 },
      uBaseColor: { value: new THREE.Color(baseHex) },
      uEnhancedColor: { value: new THREE.Color(enhancedHex) },
    },
    vertexShader: /* glsl */ `
      varying vec3 vNormal;
      varying vec3 vLocalPos;
      varying vec3 vViewDir;
      void main() {
        vLocalPos = normalize(position);
        vNormal = normalize(normalMatrix * normal);
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uFlareBoost;
      uniform float uGain;
      uniform float uEnhanced;
      uniform vec3 uBaseColor;
      uniform vec3 uEnhancedColor;
      varying vec3 vNormal;
      varying vec3 vLocalPos;
      varying vec3 vViewDir;
      ${GLSL_SIMPLEX_NOISE_3D}
      ${GLSL_VORONOI_3D}
      void main() {
        vec3 p = vLocalPos * 7.5 + vec3(uTime * 0.05, -uTime * 0.03, 0.0);
        vec2 cell = voronoi3(p);
        float gran = smoothstep(0.03, 0.25, cell.y);
        float spotNoise = fbm3(vLocalPos * 3.4 + vec3(0.0, uTime * 0.02, 0.0));
        float darkSpots = smoothstep(0.26, 0.62, spotNoise);
        float activePlage = smoothstep(-0.35, -0.05, spotNoise) * (0.45 + uFlareBoost * 1.4);

        vec3 tint = mix(uBaseColor, uEnhancedColor, uEnhanced);
        vec3 umbra = tint * 0.18;
        vec3 warmZone = mix(tint, vec3(1.0, 0.56, 0.36), 0.45);
        vec3 flareHot = vec3(1.0, 0.85, 0.92);

        vec3 col = mix(umbra, warmZone, gran * (1.0 - darkSpots * 0.78));
        col = mix(col, flareHot, clamp(activePlage * 0.45 + uFlareBoost * 0.65, 0.0, 1.0));

        float ndotv = max(0.0, dot(normalize(vNormal), normalize(vViewDir)));
        float limb = pow(ndotv, 0.48);
        col *= (0.42 + 0.78 * limb);

        gl_FragColor = vec4(col * (1.15 + uFlareBoost * 1.25) * uGain, 1.0);
      }
    `,
  });
}

/**
 * 3 & 6. Barnard's Star / TRAPPIST-1 / Luhman 16A: distinct cool photosphere shaders parameterized cleanly.
 */
function createCoolPhotosphereMaterial(
  baseHex: string,
  enhancedHex: string,
  cellFreq: number,
  bandingStrength: number
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uGain: { value: 1.0 },
      uEnhanced: { value: 0.0 },
      uBaseColor: { value: new THREE.Color(baseHex) },
      uEnhancedColor: { value: new THREE.Color(enhancedHex) },
      uCellFreq: { value: cellFreq },
      uBanding: { value: bandingStrength },
    },
    vertexShader: /* glsl */ `
      varying vec3 vNormal;
      varying vec3 vLocalPos;
      varying vec3 vViewDir;
      void main() {
        vLocalPos = normalize(position);
        vNormal = normalize(normalMatrix * normal);
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uGain;
      uniform float uEnhanced;
      uniform vec3 uBaseColor;
      uniform vec3 uEnhancedColor;
      uniform float uCellFreq;
      uniform float uBanding;
      varying vec3 vNormal;
      varying vec3 vLocalPos;
      varying vec3 vViewDir;
      ${GLSL_SIMPLEX_NOISE_3D}
      void main() {
        vec3 p = vLocalPos * uCellFreq + vec3(uTime * 0.04, 0.0, -uTime * 0.03);
        float conv = 0.5 + 0.5 * fbm3(p);
        float latBand = 0.5 + 0.5 * sin(vLocalPos.y * 12.0 + fbm3(vLocalPos * 5.0) * 2.4);
        float pattern = mix(conv, conv * 0.55 + latBand * 0.45, uBanding);

        vec3 tint = mix(uBaseColor, uEnhancedColor, uEnhanced);
        vec3 cool = tint * 0.34;
        vec3 hot = mix(tint, vec3(1.0, 0.88, 0.72), 0.38);
        vec3 col = mix(cool, hot, smoothstep(0.18, 0.84, pattern));

        float ndotv = max(0.0, dot(normalize(vNormal), normalize(vViewDir)));
        float limb = pow(ndotv, 0.55);
        col *= (0.45 + 0.72 * limb);

        gl_FragColor = vec4(col * 1.18 * uGain, 1.0);
      }
    `,
  });
}

/**
 * 4. Sirius A (A1V 9,940 K) + 4-point optical diffraction-spike billboard shader.
 */
function createHotStarPhotosphereMaterial(baseHex: string, enhancedHex: string, hdrScale: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uGain: { value: 1.0 },
      uEnhanced: { value: 0.0 },
      uBaseColor: { value: new THREE.Color(baseHex) },
      uEnhancedColor: { value: new THREE.Color(enhancedHex) },
      uHdrScale: { value: hdrScale },
    },
    vertexShader: /* glsl */ `
      varying vec3 vNormal;
      varying vec3 vLocalPos;
      varying vec3 vViewDir;
      void main() {
        vLocalPos = normalize(position);
        vNormal = normalize(normalMatrix * normal);
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uGain;
      uniform float uEnhanced;
      uniform vec3 uBaseColor;
      uniform vec3 uEnhancedColor;
      uniform float uHdrScale;
      varying vec3 vNormal;
      varying vec3 vLocalPos;
      varying vec3 vViewDir;
      ${GLSL_SIMPLEX_NOISE_3D}
      void main() {
        float micro = 0.5 + 0.5 * fbm3(vLocalPos * 11.0 + vec3(uTime * 0.06));
        vec3 tint = mix(uBaseColor, uEnhancedColor, uEnhanced);
        vec3 col = mix(tint * 0.84, vec3(1.0), micro * 0.45);
        float ndotv = max(0.0, dot(normalize(vNormal), normalize(vViewDir)));
        float limb = pow(ndotv, 0.34);
        col *= (0.62 + 0.58 * limb);
        gl_FragColor = vec4(col * uHdrScale * uGain, 1.0);
      }
    `,
  });
}

function createDiffractionSpikeMaterial(colorHex: string): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(colorHex) },
      uIntensity: { value: 1.0 },
      uTime: { value: 0 },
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
      uniform float uIntensity;
      uniform float uTime;
      varying vec2 vUv;
      void main() {
        vec2 p = (vUv - 0.5) * 2.0;
        float r = length(p);
        if (r > 1.0) discard;

        float shimmer = 0.94 + 0.06 * sin(uTime * 2.7 + r * 6.0);
        float core = exp(-r * r * 36.0) * 1.45;
        float halo = exp(-r * 6.5) * 0.42;

        float spikeH = exp(-abs(p.y) * 42.0) * exp(-abs(p.x) * 3.1);
        float spikeV = exp(-abs(p.x) * 42.0) * exp(-abs(p.y) * 3.1);
        float diagA = exp(-abs(p.x + p.y) * 46.0) * exp(-r * 5.2) * 0.25;
        float diagB = exp(-abs(p.x - p.y) * 46.0) * exp(-r * 5.2) * 0.25;

        float lum = (core + halo + (spikeH + spikeV) * 0.92 + diagA + diagB) * uIntensity * shimmer * smoothstep(1.0, 0.72, r);
        vec3 col = mix(uColor, vec3(1.0), clamp(core * 0.65 + (spikeH + spikeV) * 0.35, 0.0, 0.9));
        gl_FragColor = vec4(col * lum * 1.35, clamp(lum, 0.0, 1.0));
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
}

/**
 * 5. Vega (A0V Pole-on Oblate Rotator): von Zeipel gravity darkening (10,070 K poles -> 7,900 K equator).
 */
function createVegaGravityDarkeningMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uGain: { value: 1.0 },
      uEnhanced: { value: 0.0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vNormal;
      varying vec3 vLocalPos;
      varying vec3 vViewDir;
      void main() {
        vLocalPos = normalize(position);
        vNormal = normalize(normalMatrix * normal);
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uGain;
      uniform float uEnhanced;
      varying vec3 vNormal;
      varying vec3 vLocalPos;
      varying vec3 vViewDir;
      ${GLSL_SIMPLEX_NOISE_3D}
      void main() {
        // Von Zeipel law: local effective temperature scales with surface gravity -> brighter & bluer at poles (|y| -> 1)
        float poleFactor = pow(abs(vLocalPos.y), 1.45);
        float tex = 0.5 + 0.5 * fbm3(vLocalPos * 9.0 + vec3(uTime * 0.14, 0.0, 0.0));
        vec3 equatorCol = mix(vec3(0.95, 0.88, 0.78), vec3(0.98, 0.74, 0.44), uEnhanced);
        vec3 poleCol = vec3(0.76, 0.89, 1.0) * 1.55;
        vec3 col = mix(equatorCol * (0.58 + 0.18 * tex), poleCol * (0.92 + 0.12 * tex), poleFactor);

        float ndotv = max(0.0, dot(normalize(vNormal), normalize(vViewDir)));
        float limb = pow(ndotv, 0.38);
        col *= (0.55 + 0.65 * limb);

        gl_FragColor = vec4(col * uGain, 1.0);
      }
    `,
  });
}

function createVegaDebrisDiskMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uGain: { value: 1.0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vLocalPos;
      void main() {
        vUv = uv;
        vLocalPos = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uGain;
      varying vec2 vUv;
      varying vec3 vLocalPos;
      ${GLSL_SIMPLEX_NOISE_3D}
      void main() {
        float r = length(vLocalPos.xy);
        float normR = clamp((r - 0.56) / 0.88, 0.0, 1.0);
        float edgeMask = smoothstep(0.0, 0.18, normR) * smoothstep(1.0, 0.72, normR);
        float dustNoise = 0.65 + 0.35 * snoise(vec3(vLocalPos.xy * 6.5, uTime * 0.12));
        float rings = 0.78 + 0.22 * sin(normR * 28.0);
        vec3 col = mix(vec3(0.62, 0.82, 1.0), vec3(0.45, 0.62, 0.88), normR);
        float alpha = edgeMask * dustNoise * rings * 0.42 * min(1.3, uGain);
        gl_FragColor = vec4(col, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
}

/**
 * 6. TRAPPIST-1 planets shader (no MeshStandardMaterial).
 */
function createExoplanetThermalMaterial(baseHex: string, inHz: boolean): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uStarDir: { value: new THREE.Vector3(1, 0, 0) },
      uColor: { value: new THREE.Color(baseHex) },
      uInHz: { value: inHz ? 1.0 : 0.0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldNormal;
      varying vec3 vViewDir;
      void main() {
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uStarDir;
      uniform vec3 uColor;
      uniform float uInHz;
      varying vec3 vWorldNormal;
      varying vec3 vViewDir;
      void main() {
        float ndotl = dot(normalize(vWorldNormal), normalize(uStarDir));
        float day = smoothstep(-0.18, 0.75, ndotl);
        float rim = pow(1.0 - max(0.0, dot(normalize(vWorldNormal), normalize(vViewDir))), 2.2);
        vec3 col = mix(uColor * 0.22, uColor * 1.15, day);
        col += mix(vec3(1.0, 0.42, 0.22), vec3(0.18, 0.85, 0.76), uInHz) * rim * 0.55;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
}

/**
 * 7. Betelgeuse (M1-M2 Ia-ab): giant boiling supergranule vertex displacement + Great Dimming dust veil.
 */
function createBetelgeuseSupergiantMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uDimming: { value: 0 },
      uPulse: { value: 0 },
      uGain: { value: 1.0 },
      uEnhanced: { value: 0.0 },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform float uPulse;
      varying vec3 vNormal;
      varying vec3 vLocalPos;
      varying vec3 vViewDir;
      ${GLSL_SIMPLEX_NOISE_3D}
      void main() {
        vec3 dir = normalize(position);
        float giantCell = snoise(dir * 2.1 + vec3(uTime * 0.08, -uTime * 0.05, uTime * 0.04));
        float disp = 1.0 + giantCell * 0.095 + uPulse * 0.04;
        vec3 displaced = position * disp;
        vLocalPos = dir;
        vNormal = normalize(normalMatrix * normal);
        vec4 mvPos = modelViewMatrix * vec4(displaced, 1.0);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uDimming;
      uniform float uGain;
      uniform float uEnhanced;
      varying vec3 vNormal;
      varying vec3 vLocalPos;
      varying vec3 vViewDir;
      ${GLSL_SIMPLEX_NOISE_3D}
      void main() {
        float plume = fbm3(vLocalPos * 2.4 + vec3(uTime * 0.09, -uTime * 0.05, 0.0));
        float hot = smoothstep(-0.25, 0.55, plume);
        vec3 coolCrust = mix(vec3(0.45, 0.09, 0.03), vec3(0.32, 0.05, 0.02), uEnhanced);
        vec3 moltenOrange = vec3(1.0, 0.42, 0.14);
        vec3 brightPlume = vec3(1.0, 0.84, 0.58);
        vec3 col = mix(coolCrust, moltenOrange, smoothstep(0.0, 0.65, hot));
        col = mix(col, brightPlume, smoothstep(0.62, 1.0, hot));

        // 2019-2020 Great Dimming episodic southern-hemisphere silicate dust cloud
        float southPatch = smoothstep(-0.08, -0.58, vLocalPos.y) * smoothstep(-0.3, 0.45, vLocalPos.x + 0.25);
        float dustBreakup = 0.65 + 0.35 * snoise(vLocalPos * 5.2 + vec3(uTime * 0.14));
        float dustMask = clamp(southPatch * dustBreakup * uDimming, 0.0, 0.88);
        col = mix(col, vec3(0.11, 0.04, 0.02), dustMask);

        float ndotv = max(0.0, dot(normalize(vNormal), normalize(vViewDir)));
        float limb = pow(ndotv, 0.58);
        col *= (0.42 + 0.78 * limb);

        gl_FragColor = vec4(col * 1.25 * uGain, 1.0);
      }
    `,
  });
}

/**
 * 8. Van Maanen's Star (DZ8 Metal-Line White Dwarf).
 */
function createMetalWhiteDwarfMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uGain: { value: 1.0 },
      uEnhanced: { value: 0.0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vNormal;
      varying vec3 vLocalPos;
      varying vec3 vViewDir;
      void main() {
        vLocalPos = normalize(position);
        vNormal = normalize(normalMatrix * normal);
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uGain;
      uniform float uEnhanced;
      varying vec3 vNormal;
      varying vec3 vLocalPos;
      varying vec3 vViewDir;
      ${GLSL_SIMPLEX_NOISE_3D}
      void main() {
        float bands = 0.5 + 0.5 * sin(vLocalPos.y * 22.0 + snoise(vLocalPos * 6.0 + uTime * 0.08) * 3.0);
        float caLine = smoothstep(0.68, 0.94, bands);
        vec3 base = mix(vec3(0.84, 0.91, 1.0), vec3(0.66, 0.84, 1.0), uEnhanced);
        vec3 metalTint = vec3(0.42, 0.64, 0.92);
        vec3 col = mix(base * 1.15, metalTint, caLine * 0.45);
        float ndotv = max(0.0, dot(normalize(vNormal), normalize(vViewDir)));
        col *= (0.55 + 0.65 * pow(ndotv, 0.36));
        gl_FragColor = vec4(col * 1.32 * uGain, 1.0);
      }
    `,
  });
}

/**
 * 9. Luhman 16 B (T0.5 patchy molten-iron / silicate storm weather shader).
 */
function createBrownDwarfStormMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uGain: { value: 1.0 },
      uEnhanced: { value: 0.0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vNormal;
      varying vec3 vLocalPos;
      varying vec3 vViewDir;
      void main() {
        vLocalPos = normalize(position);
        vNormal = normalize(normalMatrix * normal);
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uGain;
      uniform float uEnhanced;
      varying vec3 vNormal;
      varying vec3 vLocalPos;
      varying vec3 vViewDir;
      ${GLSL_SIMPLEX_NOISE_3D}
      void main() {
        // Rapid 4.87h atmospheric weather jets + patchy cloud holes revealing glowing deep interior
        vec3 p = vec3(vLocalPos.x * 4.5 + uTime * 0.25, vLocalPos.y * 12.0, vLocalPos.z * 4.5 - uTime * 0.2);
        float cloudDeck = fbm3(p);
        float clearings = smoothstep(0.05, 0.48, cloudDeck);
        vec3 coolDeck = mix(vec3(0.26, 0.07, 0.05), vec3(0.18, 0.05, 0.08), uEnhanced);
        vec3 glowingGap = mix(vec3(0.95, 0.36, 0.16), vec3(1.0, 0.56, 0.24), uEnhanced);
        vec3 col = mix(coolDeck, glowingGap, clearings);

        float ndotv = max(0.0, dot(normalize(vNormal), normalize(vViewDir)));
        col *= (0.48 + 0.68 * pow(ndotv, 0.5));
        gl_FragColor = vec4(col * 1.08 * uGain, 1.0);
      }
    `,
  });
}

/**
 * 10. WISE 0855−0714 (250 K Y4 Sub-Brown Dwarf): false-color IR ember, ZERO HDR bloom (> 1.0 suppressed).
 */
function createFalseColorIrEmberMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uGain: { value: 1.0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vNormal;
      varying vec3 vLocalPos;
      varying vec3 vViewDir;
      void main() {
        vLocalPos = normalize(position);
        vNormal = normalize(normalMatrix * normal);
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uGain;
      varying vec3 vNormal;
      varying vec3 vLocalPos;
      varying vec3 vViewDir;
      ${GLSL_SIMPLEX_NOISE_3D}
      void main() {
        float band = 0.5 + 0.5 * sin(vLocalPos.y * 16.0 + fbm3(vLocalPos * 4.2 + uTime * 0.14) * 3.2);
        vec3 coldVoid = vec3(0.18, 0.02, 0.24);
        vec3 irEmber = vec3(0.84, 0.36, 0.88);
        vec3 col = mix(coldVoid, irEmber, smoothstep(0.18, 0.85, band));
        float ndotv = max(0.0, dot(normalize(vNormal), normalize(vViewDir)));
        col *= (0.42 + 0.55 * pow(ndotv, 0.55));
        // Strictly capped below UnrealBloomPass threshold (1.06) so this 250 K object never blooms
        col = min(col * min(1.0, uGain), vec3(0.88));
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
}

/**
 * 11. RX J1856.5−3754: 700,000 K pure isotropic thermal neutron star (NO beams).
 */
function createThermalNeutronMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uGain: { value: 1.0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vNormal;
      varying vec3 vLocalPos;
      varying vec3 vViewDir;
      void main() {
        vLocalPos = normalize(position);
        vNormal = normalize(normalMatrix * normal);
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uGain;
      varying vec3 vNormal;
      varying vec3 vLocalPos;
      varying vec3 vViewDir;
      void main() {
        // Gentle 7.055s X-ray thermal pulse modulation across crustal hotspots
        float pulse = 0.92 + 0.08 * sin(uTime * (6.283185 / 7.055) + vLocalPos.x * 1.4);
        vec3 deepXray = vec3(0.40, 0.86, 0.98);
        vec3 coreWhite = vec3(0.92, 0.98, 1.0);
        float ndotv = max(0.0, dot(normalize(vNormal), normalize(vViewDir)));
        vec3 col = mix(deepXray, coreWhite, pow(ndotv, 0.6)) * pulse;
        gl_FragColor = vec4(col * 1.42 * uGain, 1.0);
      }
    `,
  });
}

/**
 * 12 & 13. Vela & Geminga Pulsar Crust + Synchrotron / Gamma Fan Beam Shaders.
 */
function createPulsarCrustMaterial(coreHex: string, crackHex: string): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uGlitchBoost: { value: 0 },
      uGain: { value: 1.0 },
      uCoreColor: { value: new THREE.Color(coreHex) },
      uCrackColor: { value: new THREE.Color(crackHex) },
    },
    vertexShader: /* glsl */ `
      varying vec3 vNormal;
      varying vec3 vLocalPos;
      varying vec3 vViewDir;
      void main() {
        vLocalPos = normalize(position);
        vNormal = normalize(normalMatrix * normal);
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uGlitchBoost;
      uniform float uGain;
      uniform vec3 uCoreColor;
      uniform vec3 uCrackColor;
      varying vec3 vNormal;
      varying vec3 vLocalPos;
      varying vec3 vViewDir;
      ${GLSL_VORONOI_3D}
      void main() {
        vec2 crystal = voronoi3(vLocalPos * 9.0 + vec3(0.0, uTime * 0.25, 0.0));
        float fissure = 1.0 - smoothstep(0.02, 0.14, crystal.y);
        float polarCap = smoothstep(0.65, 0.96, abs(vLocalPos.y));
        vec3 col = mix(uCoreColor, uCrackColor * 1.4, fissure * 0.8 + polarCap * 0.65 + uGlitchBoost * 0.5);
        float ndotv = max(0.0, dot(normalize(vNormal), normalize(vViewDir)));
        col *= (0.55 + 0.7 * pow(ndotv, 0.4));
        gl_FragColor = vec4(col * (1.4 + uGlitchBoost * 0.9) * uGain, 1.0);
      }
    `,
  });
}

function createPulsarBeamShader(colorHex: string, isFanBeam: boolean): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uIntensity: { value: 1.0 },
      uColor: { value: new THREE.Color(colorHex) },
      uIsFan: { value: isFanBeam ? 1.0 : 0.0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vLocalPos;
      void main() {
        vUv = uv;
        vLocalPos = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uIntensity;
      uniform vec3 uColor;
      uniform float uIsFan;
      varying vec2 vUv;
      varying vec3 vLocalPos;
      ${GLSL_SIMPLEX_NOISE_3D}
      void main() {
        float axial = clamp(vUv.y, 0.0, 1.0);
        float fadeOut = pow(1.0 - axial, uIsFan > 0.5 ? 1.35 : 1.75) * smoothstep(0.0, 0.08, axial);
        float plasma = 0.68 + 0.32 * snoise(vec3(vLocalPos.x * 2.4, vLocalPos.y * 1.6 - uTime * 3.8, vLocalPos.z * 2.4));
        float fanAz = uIsFan > 0.5 ? (0.45 + 0.55 * abs(sin(vUv.x * 6.283185))) : 1.0;
        float alpha = fadeOut * plasma * fanAz * 0.62 * clamp(uIntensity, 0.0, 2.2);
        vec3 col = mix(uColor, vec3(1.0), fadeOut * 0.45) * (1.25 + 0.35 * plasma);
        gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.92));
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
}

export function buildStellarNeighborhoodAssemblies(
  callbacks: StellarModelCallbacks = {}
): {
  sharedSphereGeometry: THREE.SphereGeometry;
  assemblies: StellarBodyAssembly[];
  byId: Record<string, StellarBodyAssembly>;
} {
  // ONE shared unit SphereGeometry reused across ALL 15 bodies (+ TRAPPIST-1 planets)
  const sharedSphereGeometry = new THREE.SphereGeometry(1, 48, 36);
  // ONE shared soft radial glow sprite texture reused across stellar coronas & particle clouds
  const softGlowTex = createSoftGlowSpriteTexture(64, 1.85);
  let sharedTexRegistered = false;

  const createCoronaSprite = (
    hexColor: string,
    baseOpacity: number,
    disposablesList: Array<{ dispose: () => void }>
  ): { sprite: THREE.Sprite; mat: THREE.SpriteMaterial } => {
    const mat = new THREE.SpriteMaterial({
      map: softGlowTex,
      color: new THREE.Color(hexColor),
      transparent: true,
      opacity: baseOpacity,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const sprite = new THREE.Sprite(mat);
    disposablesList.push(mat);
    return { sprite, mat };
  };

  // Reusable scratch vectors across update() (ZERO per-frame new THREE.*)
  const scratchDirToCam = new THREE.Vector3();
  const scratchBeamAxisWorld = new THREE.Vector3();
  const scratchCamLocal = new THREE.Vector3();
  const scratchUp = new THREE.Vector3(0, 1, 0);
  const scratchQuat = new THREE.Quaternion();

  const assemblies: StellarBodyAssembly[] = [];
  const byId: Record<string, StellarBodyAssembly> = {};

  for (const entry of STELLAR_CATALOG) {
    const root = new THREE.Group();
    root.name = `stellar-${entry.id}`;
    root.position.set(entry.positionLy.x, entry.positionLy.y, entry.positionLy.z);

    const primaryGroup = new THREE.Group();
    root.add(primaryGroup);

    let baseVisualRadius = 0.34;
    if (entry.id === 'sol') baseVisualRadius = 0.42;
    else if (entry.id === 'betelgeuse') baseVisualRadius = 0.85;
    else if (entry.id === 'sirius' || entry.id === 'vega') baseVisualRadius = 0.52;
    else if (entry.category === 'neutron') baseVisualRadius = 0.18;
    else if (entry.category === 'dwarf') baseVisualRadius = 0.25;

    const hitRadius = Math.max(1.35, baseVisualRadius * 4.2);
    const hitGeo = new THREE.SphereGeometry(hitRadius, 14, 10);
    const hitMat = new THREE.MeshBasicMaterial({ visible: false });
    const hitProxy = new THREE.Mesh(hitGeo, hitMat);
    hitProxy.userData.stellarId = entry.id;
    root.add(hitProxy);

    const selectionRing = createSharedSelectionRing(baseVisualRadius * 2.35, entry.accentColor);
    root.add(selectionRing);

    const disposables: Array<{ dispose: () => void }> = [
      hitGeo,
      hitMat,
      selectionRing.geometry,
      selectionRing.material as THREE.Material,
    ];
    if (!sharedTexRegistered) {
      sharedTexRegistered = true;
      disposables.push(softGlowTex);
    }

    let primaryMesh!: THREE.Mesh;
    let updateBody!: (
      dtSim: number,
      rawDt: number,
      ambientTime: number,
      cameraPos: THREE.Vector3,
      controls: NeighborhoodControlsState,
      isSelected: boolean,
      isHovered: boolean
    ) => void;

    const sig: StellarSignatureKey = entry.signatureKey;

    if (sig === 'sol-granulation') {
      const photMat = createSolarPhotosphereMaterial();
      primaryMesh = new THREE.Mesh(sharedSphereGeometry, photMat);
      primaryMesh.scale.setScalar(baseVisualRadius);
      primaryGroup.add(primaryMesh);

      const coronaMat = createFresnelHaloMaterial('#FFAA33', 2.4, 0.72, false);
      const coronaMesh = new THREE.Mesh(sharedSphereGeometry, coronaMat);
      coronaMesh.scale.setScalar(baseVisualRadius * 1.18);
      primaryGroup.add(coronaMesh);

      const glow = createCoronaSprite('#FDE047', 0.48, disposables);
      glow.sprite.scale.setScalar(baseVisualRadius * 5.2);
      primaryGroup.add(glow.sprite);

      const youAreHereRing = createOrbitLoop(1.45, '#38BDF8', 0.08);
      root.add(youAreHereRing);
      const originRing2 = createOrbitLoop(2.15, '#F59E0B', 0.05);
      root.add(originRing2);

      const ring1Mat = youAreHereRing.material as THREE.LineBasicMaterial;
      const ring2Mat = originRing2.material as THREE.LineBasicMaterial;
      disposables.push(photMat, coronaMat, youAreHereRing.geometry, ring1Mat, originRing2.geometry, ring2Mat);

      updateBody = (_dtSim, rawDt, ambientTime, _camPos, controls, isSelected, isHovered) => {
        photMat.uniforms.uTime.value = ambientTime;
        coronaMat.uniforms.uTime.value = ambientTime;
        coronaMat.uniforms.uIntensity.value = 0.65 * controls.starGain;
        primaryMesh.scale.setScalar(baseVisualRadius * controls.starSize);
        coronaMesh.scale.setScalar(baseVisualRadius * 1.18 * controls.starSize);
        glow.sprite.scale.setScalar(baseVisualRadius * 5.2 * controls.starSize);
        glow.mat.opacity = THREE.MathUtils.clamp((0.46 + 0.05 * Math.sin(ambientTime * 1.5)) * controls.starGain, 0.12, 0.88);
        const focusGain = isSelected || isHovered;
        ring1Mat.opacity = THREE.MathUtils.damp(ring1Mat.opacity, focusGain ? 0.55 : 0.08, 8, rawDt);
        ring2Mat.opacity = THREE.MathUtils.damp(ring2Mat.opacity, focusGain ? 0.34 : 0.05, 8, rawDt);
        primaryGroup.rotation.y = ambientTime * 0.18;
      };
    } else if (sig === 'proxima-flare-hz') {
      const mat = createConvectiveFlareMaterial(entry.trueColorHex, entry.enhancedColorHex);
      primaryMesh = new THREE.Mesh(sharedSphereGeometry, mat);
      primaryMesh.scale.setScalar(baseVisualRadius);
      primaryGroup.add(primaryMesh);

      const glow = createCoronaSprite('#FB7185', 0.45, disposables);
      glow.sprite.scale.setScalar(baseVisualRadius * 5.4);
      primaryGroup.add(glow.sprite);

      // Proxima b habitable zone marker ring (OIII teal, whisper-soft unless focused)
      const hzRing = createOrbitLoop(baseVisualRadius * 3.1, '#2DD4BF', 0.12);
      hzRing.rotation.x = Math.PI * 0.18;
      root.add(hzRing);
      const hzMat = hzRing.material as THREE.LineBasicMaterial;

      // Coronal flare shockwave ring that expands outward during stochastic flares
      const shockRing = createOrbitLoop(baseVisualRadius * 1.15, '#FB7185', 0);
      shockRing.rotation.x = Math.PI * 0.28;
      primaryGroup.add(shockRing);
      const shockMat = shockRing.material as THREE.LineBasicMaterial;

      // Stochastic H-alpha magnetic flare loop arc
      const arcCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0.85, 0.1, 0),
        new THREE.Vector3(1.55, 0.62, 0.2),
        new THREE.Vector3(1.32, -0.22, -0.15),
        new THREE.Vector3(0.82, -0.35, 0),
      ]);
      const flareGeo = new THREE.TubeGeometry(arcCurve, 28, 0.055, 8, false);
      const flareMat = new THREE.MeshBasicMaterial({
        color: new THREE.Color('#FB4D6D'),
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const flareArcMesh = new THREE.Mesh(flareGeo, flareMat);
      flareArcMesh.scale.setScalar(baseVisualRadius);
      primaryGroup.add(flareArcMesh);

      disposables.push(mat, hzRing.geometry, hzMat, shockRing.geometry, shockMat, flareGeo, flareMat);

      let flareStrength = 0;
      let flareProgress = 1;
      let nextFlareTimer = 3.2;

      updateBody = (dtSim, rawDt, ambientTime, _camPos, controls, isSelected, isHovered) => {
        if (dtSim > 0 || isSelected) {
          nextFlareTimer -= rawDt * (0.6 + controls.timeScale * 0.4);
          if (nextFlareTimer <= 0) {
            flareStrength = 1.0;
            flareProgress = 0;
            nextFlareTimer = 3.8 + Math.random() * 5.2;
            flareArcMesh.rotation.y = Math.random() * Math.PI * 2;
            flareArcMesh.rotation.z = (Math.random() - 0.5) * 1.1;
            shockRing.rotation.set(Math.random() * Math.PI, Math.random() * Math.PI, 0);
            if (isSelected) {
              callbacks.onFlareBurst?.(entry.id, controls.flareBeamIntensity);
            }
          }
        }
        flareStrength = Math.max(0, flareStrength - rawDt * 0.72);
        flareProgress = Math.min(1, flareProgress + rawDt * 0.85);

        mat.uniforms.uTime.value = ambientTime;
        mat.uniforms.uFlareBoost.value = flareStrength * controls.flareBeamIntensity;
        mat.uniforms.uGain.value = controls.starGain;
        mat.uniforms.uEnhanced.value = controls.enhancedColor ? 1.0 : 0.0;

        flareMat.opacity = Math.min(0.95, flareStrength * 0.9 * controls.flareBeamIntensity);
        shockRing.scale.setScalar((1.0 + flareProgress * 3.4) * controls.starSize);
        shockMat.opacity =
          flareProgress < 1
            ? (1 - flareProgress) * 0.62 * Math.min(1.4, controls.flareBeamIntensity)
            : 0;

        glow.sprite.scale.setScalar(
          baseVisualRadius * (5.4 + flareStrength * 2.2) * controls.starSize
        );
        glow.mat.opacity = THREE.MathUtils.clamp(
          (0.42 + flareStrength * 0.36) * controls.starGain,
          0.12,
          0.9
        );
        hzMat.opacity = THREE.MathUtils.damp(
          hzMat.opacity,
          isSelected || isHovered ? 0.55 : 0.12,
          8,
          rawDt
        );
        primaryMesh.scale.setScalar(baseVisualRadius * controls.starSize);
        flareArcMesh.scale.setScalar(baseVisualRadius * controls.starSize);
        primaryGroup.rotation.y += rawDt * 0.14;
      };
    } else if (sig === 'barnard-proper-motion') {
      const mat = createCoolPhotosphereMaterial(entry.trueColorHex, entry.enhancedColorHex, 8.2, 0.15);
      primaryMesh = new THREE.Mesh(sharedSphereGeometry, mat);
      primaryMesh.scale.setScalar(baseVisualRadius);
      primaryGroup.add(primaryMesh);

      const glow = createCoronaSprite('#FB923C', 0.42, disposables);
      glow.sprite.scale.setScalar(baseVisualRadius * 4.9);
      primaryGroup.add(glow.sprite);

      // Compute sky-tangent proper motion vector (10.36"/yr)
      const pmVec: Vec3Coords = entry.properMotion
        ? computeProperMotionVectorLyPerYear(
            entry.raHours,
            entry.decDeg,
            entry.distanceLy,
            entry.properMotion.muRaStarMasYr,
            entry.properMotion.muDecMasYr
          )
        : { x: 0, y: 1, z: 0 };
      const pmDir = new THREE.Vector3(pmVec.x, pmVec.y, pmVec.z);
      if (pmDir.lengthSq() > 1e-16) pmDir.normalize();
      else pmDir.set(0, 1, 0);

      // Gradient fading proper-motion wake (16 segments fading softly toward both tails)
      const spanHalf = 2.8;
      const wakeSegments = 16;
      const trailPositions = new Float32Array((wakeSegments + 1) * 3);
      const trailColors = new Float32Array((wakeSegments + 1) * 3);
      for (let i = 0; i <= wakeSegments; i++) {
        const u = i / wakeSegments;
        const s = u * 2 - 1;
        trailPositions[i * 3] = pmDir.x * s * spanHalf;
        trailPositions[i * 3 + 1] = pmDir.y * s * spanHalf;
        trailPositions[i * 3 + 2] = pmDir.z * s * spanHalf;
        // Center peak brightening fading smoothly to zero at ends
        const fade = Math.sin(u * Math.PI);
        trailColors[i * 3] = 0.18 * fade;
        trailColors[i * 3 + 1] = 0.85 * fade;
        trailColors[i * 3 + 2] = 0.78 * fade;
      }
      const trailGeo = new THREE.BufferGeometry();
      trailGeo.setAttribute('position', new THREE.BufferAttribute(trailPositions, 3));
      trailGeo.setAttribute('color', new THREE.BufferAttribute(trailColors, 3));
      const trailMat = new THREE.LineBasicMaterial({
        vertexColors: true,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const trailLine = new THREE.Line(trailGeo, trailMat);
      root.add(trailLine);

      // Soft luminous motion beacon along proper-motion wake
      const markerMat = new THREE.SpriteMaterial({
        map: softGlowTex,
        color: new THREE.Color('#FDE047'),
        transparent: true,
        opacity: 0.9,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const markerSprite = new THREE.Sprite(markerMat);
      markerSprite.scale.setScalar(0.38);
      root.add(markerSprite);

      disposables.push(mat, trailGeo, trailMat, markerMat);

      let pmPhase = 0;

      updateBody = (_dtSim, rawDt, ambientTime, _camPos, controls, isSelected, isHovered) => {
        mat.uniforms.uTime.value = ambientTime;
        mat.uniforms.uGain.value = controls.starGain;
        mat.uniforms.uEnhanced.value = controls.enhancedColor ? 1.0 : 0.0;
        primaryMesh.scale.setScalar(baseVisualRadius * controls.starSize);
        glow.sprite.scale.setScalar(baseVisualRadius * 4.9 * controls.starSize);
        glow.mat.opacity = THREE.MathUtils.clamp(0.42 * controls.starGain, 0.1, 0.82);
        primaryGroup.rotation.y += rawDt * 0.12;

        const showTrail = controls.pmTimeLapse || isSelected || isHovered;
        trailMat.opacity = THREE.MathUtils.damp(trailMat.opacity, showTrail ? 0.82 : 0, 8, rawDt);
        trailLine.visible = trailMat.opacity > 0.01;
        markerSprite.visible = controls.pmTimeLapse || isSelected;
        if (controls.pmTimeLapse) {
          pmPhase = (pmPhase + rawDt * 0.35 * controls.timeScale) % 1;
          const t = pmPhase * 2 - 1;
          markerSprite.position.copy(pmDir).multiplyScalar(t * spanHalf);
        } else {
          markerSprite.position.copy(pmDir).multiplyScalar(0.65);
        }
      };
    } else if (sig === 'sirius-binary-diffraction') {
      const matA = createHotStarPhotosphereMaterial(entry.trueColorHex, entry.enhancedColorHex, 1.72);
      primaryMesh = new THREE.Mesh(sharedSphereGeometry, matA);
      primaryMesh.scale.setScalar(baseVisualRadius);
      primaryGroup.add(primaryMesh);

      const glowA = createCoronaSprite('#E0F2FE', 0.62, disposables);
      glowA.sprite.scale.setScalar(baseVisualRadius * 6.5);
      primaryGroup.add(glowA.sprite);

      // 4-point optical diffraction-spike billboard plane (Sirius A brilliance)
      const spikeGeo = new THREE.PlaneGeometry(5.6, 5.6);
      const spikeMat = createDiffractionSpikeMaterial('#CAD7FF');
      const spikePlane = new THREE.Mesh(spikeGeo, spikeMat);
      primaryGroup.add(spikePlane);

      // Sirius B (DA2 25,200 K white dwarf companion on 50.13-yr orbit)
      const compSpec = entry.companion!;
      const matB = createHotStarPhotosphereMaterial(compSpec.colorHex, '#67E8F9', 1.48);
      const siriusBMesh = new THREE.Mesh(sharedSphereGeometry, matB);
      const siriusBRadius = 0.11;
      siriusBMesh.scale.setScalar(siriusBRadius);
      root.add(siriusBMesh);

      const glowB = createCoronaSprite('#67E8F9', 0.56, disposables);
      glowB.sprite.scale.setScalar(siriusBRadius * 5.4);
      root.add(glowB.sprite);

      const orbitRing = createOrbitLoop(1, '#93C5FD', 0.12);
      root.add(orbitRing);
      const orbitMat = orbitRing.material as THREE.LineBasicMaterial;

      disposables.push(matA, spikeGeo, spikeMat, matB, orbitRing.geometry, orbitMat);

      let binaryAngle = 0.85;
      let currentSep = compSpec.exaggeratedSceneSep;

      updateBody = (dtSim, rawDt, ambientTime, cameraPos, controls, isSelected, isHovered) => {
        matA.uniforms.uTime.value = ambientTime;
        matA.uniforms.uGain.value = controls.starGain;
        matA.uniforms.uEnhanced.value = controls.enhancedColor ? 1.0 : 0.0;
        matB.uniforms.uTime.value = ambientTime;
        matB.uniforms.uGain.value = controls.starGain;
        matB.uniforms.uEnhanced.value = controls.enhancedColor ? 1.0 : 0.0;

        primaryMesh.scale.setScalar(baseVisualRadius * controls.starSize);
        glowA.sprite.scale.setScalar(baseVisualRadius * 6.5 * controls.starSize);
        glowA.mat.opacity = THREE.MathUtils.clamp(0.62 * controls.starGain, 0.2, 0.92);
        siriusBMesh.scale.setScalar(siriusBRadius * controls.starSize);
        glowB.sprite.scale.setScalar(siriusBRadius * 5.4 * controls.starSize);

        spikeMat.uniforms.uTime.value = ambientTime;
        spikeMat.uniforms.uIntensity.value = 0.92 * controls.starGain;
        spikePlane.scale.setScalar(controls.starSize);
        spikePlane.lookAt(cameraPos);

        const targetSep = controls.binaryExaggerated ? compSpec.exaggeratedSceneSep : 0.72;
        currentSep = THREE.MathUtils.damp(currentSep, targetSep, 6, rawDt);
        orbitRing.scale.setScalar(currentSep);

        const camDist = scratchCamLocal.copy(cameraPos).sub(root.position).length();
        const showOrbitStrong = isSelected || isHovered || camDist < 12;
        orbitMat.opacity = THREE.MathUtils.damp(
          orbitMat.opacity,
          showOrbitStrong ? 0.48 : 0.12,
          8,
          rawDt
        );

        // Eccentric binary approximation (e = 0.5914) with Keplerian speed modulation dθ/dt ∝ 1/r^1.65
        const ecc = compSpec.eccentricity;
        const rPrev = (currentSep * (1 - ecc * ecc)) / (1 + ecc * Math.cos(binaryAngle));
        if (dtSim > 0) {
          const keplerRate = Math.pow(currentSep / Math.max(0.22, rPrev), 1.65);
          binaryAngle += dtSim * 0.24 * controls.timeScale * keplerRate;
        }
        const r = (currentSep * (1 - ecc * ecc)) / (1 + ecc * Math.cos(binaryAngle));
        const bx = Math.cos(binaryAngle) * r;
        const bz = Math.sin(binaryAngle) * r;
        siriusBMesh.position.set(bx, 0, bz);
        glowB.sprite.position.set(bx, 0, bz);
      };
    } else if (sig === 'vega-oblate-gravity-darkening') {
      const mat = createVegaGravityDarkeningMaterial();
      primaryMesh = new THREE.Mesh(sharedSphereGeometry, mat);
      // Oblate fast rotator (~16.2% polar flattening)
      primaryMesh.scale.set(baseVisualRadius, baseVisualRadius * 0.838, baseVisualRadius);
      primaryGroup.add(primaryMesh);

      const glow = createCoronaSprite('#BAE6FD', 0.54, disposables);
      glow.sprite.scale.setScalar(baseVisualRadius * 5.8);
      primaryGroup.add(glow.sprite);

      // Orient Vega's spin pole nearly toward Sol (origin)
      const dirToSol = new THREE.Vector3(-entry.positionLy.x, -entry.positionLy.y, -entry.positionLy.z).normalize();
      primaryGroup.quaternion.setFromUnitVectors(scratchUp, dirToSol);

      // Icy circumstellar debris disk in Vega's equatorial plane
      const diskGeo = new THREE.RingGeometry(0.56, 1.44, 72, 2);
      const diskMat = createVegaDebrisDiskMaterial();
      const diskMesh = new THREE.Mesh(diskGeo, diskMat);
      diskMesh.rotation.x = Math.PI * 0.5;
      primaryGroup.add(diskMesh);

      // 180 orbiting icy planetesimal / dust grains with differential Keplerian rotation
      const debrisCount = 180;
      const debrisPos = new Float32Array(debrisCount * 3);
      const debrisRadii = new Float32Array(debrisCount);
      const debrisAngles = new Float32Array(debrisCount);
      const debrisY = new Float32Array(debrisCount);
      let vSeed = 4099;
      const vRand = () => {
        vSeed = (vSeed * 1664525 + 1013904223) >>> 0;
        return vSeed / 4294967296;
      };
      for (let i = 0; i < debrisCount; i++) {
        const r = 0.60 + Math.pow(vRand(), 0.85) * 0.86;
        const a = vRand() * Math.PI * 2;
        const y = (vRand() - 0.5) * 0.08;
        debrisRadii[i] = r;
        debrisAngles[i] = a;
        debrisY[i] = y;
        debrisPos[i * 3] = Math.cos(a) * r;
        debrisPos[i * 3 + 1] = y;
        debrisPos[i * 3 + 2] = Math.sin(a) * r;
      }
      const debrisGeo = new THREE.BufferGeometry();
      const debrisPosAttr = new THREE.BufferAttribute(debrisPos, 3);
      debrisGeo.setAttribute('position', debrisPosAttr);
      const debrisMat = new THREE.PointsMaterial({
        map: softGlowTex,
        color: new THREE.Color('#BAE6FD'),
        size: 0.085,
        transparent: true,
        opacity: 0.72,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const debrisPts = new THREE.Points(debrisGeo, debrisMat);
      primaryGroup.add(debrisPts);

      disposables.push(mat, diskGeo, diskMat, debrisGeo, debrisMat);

      updateBody = (_dtSim, rawDt, ambientTime, _camPos, controls) => {
        mat.uniforms.uTime.value = ambientTime;
        mat.uniforms.uGain.value = controls.starGain;
        mat.uniforms.uEnhanced.value = controls.enhancedColor ? 1.0 : 0.0;
        diskMat.uniforms.uTime.value = ambientTime;
        diskMat.uniforms.uGain.value = controls.starGain;
        primaryMesh.scale.set(
          baseVisualRadius * controls.starSize,
          baseVisualRadius * 0.838 * controls.starSize,
          baseVisualRadius * controls.starSize
        );
        glow.sprite.scale.setScalar(baseVisualRadius * 5.8 * controls.starSize);
        glow.mat.opacity = THREE.MathUtils.clamp(0.54 * controls.starGain, 0.16, 0.88);
        diskMesh.scale.setScalar(controls.starSize);
        debrisPts.scale.setScalar(controls.starSize);
        primaryMesh.rotation.y += rawDt * 1.15;

        const rateScale = rawDt * (0.28 + controls.timeScale * 0.24);
        for (let i = 0; i < debrisCount; i++) {
          const r = debrisRadii[i];
          debrisAngles[i] += rateScale / Math.pow(r, 1.35);
          const a = debrisAngles[i];
          debrisPos[i * 3] = Math.cos(a) * r;
          debrisPos[i * 3 + 1] = debrisY[i] + Math.sin(ambientTime * 1.1 + i) * 0.008;
          debrisPos[i * 3 + 2] = Math.sin(a) * r;
        }
        debrisPosAttr.needsUpdate = true;
      };
    } else if (sig === 'trappist-1-transiting-system') {
      const mat = createCoolPhotosphereMaterial(entry.trueColorHex, entry.enhancedColorHex, 9.5, 0.25);
      primaryMesh = new THREE.Mesh(sharedSphereGeometry, mat);
      primaryMesh.scale.setScalar(baseVisualRadius);
      primaryGroup.add(primaryMesh);

      const glow = createCoronaSprite('#F97316', 0.42, disposables);
      glow.sprite.scale.setScalar(baseVisualRadius * 4.8);
      primaryGroup.add(glow.sprite);

      const planetsGroup = new THREE.Group();
      // Tilt edge-on toward Sol so transits across the stellar disk are visually clear
      const dirToSol = new THREE.Vector3(-entry.positionLy.x, -entry.positionLy.y, -entry.positionLy.z).normalize();
      const tiltQuat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), dirToSol);
      planetsGroup.quaternion.copy(tiltQuat);
      planetsGroup.rotateX(0.08);
      root.add(planetsGroup);

      const tPlanets = (entry.trappistPlanets ?? []).map((spec, idx) => {
        const orbitR = 0.62 + idx * 0.26;
        const ring = createOrbitLoop(
          orbitR,
          spec.inHabitableZone ? '#2DD4BF' : '#64748B',
          spec.inHabitableZone ? 0.14 : 0.06
        );
        planetsGroup.add(ring);
        const ringMat = ring.material as THREE.LineBasicMaterial;

        const pMat = createExoplanetThermalMaterial(spec.colorHex, spec.inHabitableZone);
        const pMesh = new THREE.Mesh(sharedSphereGeometry, pMat);
        const pRadius = 0.042 + spec.radiusEarth * 0.014;
        pMesh.scale.setScalar(pRadius);
        planetsGroup.add(pMesh);

        disposables.push(ring.geometry, ringMat, pMat);
        return { spec, orbitR, ringMat, pMat, pMesh, phase: idx * 1.1 };
      });

      disposables.push(mat);

      updateBody = (dtSim, rawDt, ambientTime, cameraPos, controls, isSelected, isHovered) => {
        mat.uniforms.uTime.value = ambientTime;
        mat.uniforms.uGain.value = controls.starGain;
        mat.uniforms.uEnhanced.value = controls.enhancedColor ? 1.0 : 0.0;
        primaryMesh.scale.setScalar(baseVisualRadius * controls.starSize);
        glow.sprite.scale.setScalar(baseVisualRadius * 4.8 * controls.starSize);
        glow.mat.opacity = THREE.MathUtils.clamp(0.42 * controls.starGain, 0.12, 0.82);
        primaryGroup.rotation.y += rawDt * 0.22;

        const camDist = scratchCamLocal.copy(cameraPos).sub(root.position).length();
        const showRings = isSelected || isHovered || camDist < 12;

        for (const tp of tPlanets) {
          if (dtSim > 0) {
            tp.phase += (rawDt * 4.5 * controls.timeScale) / tp.spec.periodDays;
          }
          const targetOp = tp.spec.inHabitableZone
            ? showRings
              ? 0.68
              : 0.14
            : showRings
              ? 0.36
              : 0.06;
          tp.ringMat.opacity = THREE.MathUtils.damp(tp.ringMat.opacity, targetOp, 8, rawDt);

          const r = tp.orbitR * controls.starSize;
          const x = Math.cos(tp.phase) * r;
          const z = Math.sin(tp.phase) * r;
          tp.pMesh.position.set(x, 0, z);
          tp.pMat.uniforms.uStarDir.value.set(-x, 0, -z).normalize();
        }
      };
    } else if (sig === 'betelgeuse-convective-dimming') {
      const mat = createBetelgeuseSupergiantMaterial();
      primaryMesh = new THREE.Mesh(sharedSphereGeometry, mat);
      primaryMesh.scale.setScalar(baseVisualRadius);
      primaryGroup.add(primaryMesh);

      const haloMat = createFresnelHaloMaterial('#F97316', 2.2, 0.55, false);
      const haloMesh = new THREE.Mesh(sharedSphereGeometry, haloMat);
      haloMesh.scale.setScalar(baseVisualRadius * 1.24);
      primaryGroup.add(haloMesh);

      const glow = createCoronaSprite('#FB923C', 0.58, disposables);
      glow.sprite.scale.setScalar(baseVisualRadius * 5.6);
      primaryGroup.add(glow.sprite);

      // 220 outflowing silicate/circumstellar mass-loss plume dust particles
      const plumeCount = 220;
      const plumePos = new Float32Array(plumeCount * 3);
      const plumeDir = new Float32Array(plumeCount * 3);
      const plumeProgress = new Float32Array(plumeCount);
      const plumeSpeed = new Float32Array(plumeCount);
      let bSeed = 88421;
      const bRand = () => {
        bSeed = (bSeed * 1664525 + 1013904223) >>> 0;
        return bSeed / 4294967296;
      };
      for (let i = 0; i < plumeCount; i++) {
        const az = bRand() * Math.PI * 2;
        const el = Math.asin(2 * bRand() - 1);
        const dx = Math.cos(az) * Math.cos(el);
        const dy = Math.sin(el);
        const dz = Math.sin(az) * Math.cos(el);
        plumeDir[i * 3] = dx;
        plumeDir[i * 3 + 1] = dy;
        plumeDir[i * 3 + 2] = dz;
        plumeProgress[i] = bRand();
        plumeSpeed[i] = 0.08 + bRand() * 0.12;
        const r = baseVisualRadius * (1.08 + plumeProgress[i] * 2.4);
        plumePos[i * 3] = dx * r;
        plumePos[i * 3 + 1] = dy * r;
        plumePos[i * 3 + 2] = dz * r;
      }
      const plumeGeo = new THREE.BufferGeometry();
      const plumePosAttr = new THREE.BufferAttribute(plumePos, 3);
      plumeGeo.setAttribute('position', plumePosAttr);
      const plumeMat = new THREE.PointsMaterial({
        map: softGlowTex,
        color: new THREE.Color('#FB923C'),
        size: 0.16,
        transparent: true,
        opacity: 0.48,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const plumePts = new THREE.Points(plumeGeo, plumeMat);
      root.add(plumePts);

      disposables.push(mat, haloMat, plumeGeo, plumeMat);

      updateBody = (_dtSim, rawDt, ambientTime, _camPos, controls) => {
        const pulse = Math.sin(ambientTime * 0.72);
        // Periodic replay of the 2019-2020 Great Dimming dust occultation cycle
        const dimWave = 0.5 + 0.5 * Math.sin(ambientTime * 0.32 - 0.8);
        const dimming = Math.pow(dimWave, 2.2);

        mat.uniforms.uTime.value = ambientTime;
        mat.uniforms.uPulse.value = pulse;
        mat.uniforms.uDimming.value = dimming;
        mat.uniforms.uGain.value = controls.starGain;
        mat.uniforms.uEnhanced.value = controls.enhancedColor ? 1.0 : 0.0;

        haloMat.uniforms.uTime.value = ambientTime;
        haloMat.uniforms.uIntensity.value = (0.52 - dimming * 0.25) * controls.starGain;
        glow.sprite.scale.setScalar(baseVisualRadius * (5.6 + pulse * 0.25) * controls.starSize);
        glow.mat.opacity = THREE.MathUtils.clamp((0.55 - dimming * 0.18) * controls.starGain, 0.16, 0.88);

        plumeMat.opacity = 0.34 + dimming * 0.32;
        plumePts.scale.setScalar(controls.starSize);
        const plumeStep = rawDt * (0.65 + dimming * 0.9);
        for (let i = 0; i < plumeCount; i++) {
          plumeProgress[i] = (plumeProgress[i] + plumeSpeed[i] * plumeStep) % 1;
          const r = baseVisualRadius * (1.06 + plumeProgress[i] * 2.5);
          plumePos[i * 3] = plumeDir[i * 3] * r;
          plumePos[i * 3 + 1] = plumeDir[i * 3 + 1] * r;
          plumePos[i * 3 + 2] = plumeDir[i * 3 + 2] * r;
        }
        plumePosAttr.needsUpdate = true;

        primaryMesh.scale.setScalar(baseVisualRadius * controls.starSize);
        haloMesh.scale.setScalar(baseVisualRadius * 1.24 * controls.starSize);
        primaryGroup.rotation.y += rawDt * 0.06;
      };
    } else if (sig === 'van-maanen-metal-accretion') {
      const mat = createMetalWhiteDwarfMaterial();
      primaryMesh = new THREE.Mesh(sharedSphereGeometry, mat);
      primaryMesh.scale.setScalar(baseVisualRadius);
      primaryGroup.add(primaryMesh);

      const glow = createCoronaSprite('#93C5FD', 0.44, disposables);
      glow.sprite.scale.setScalar(baseVisualRadius * 5.2);
      primaryGroup.add(glow.sprite);

      // Spiraling rocky debris accretion stream particles with Keplerian differential shear
      const count = 160;
      const pos = new Float32Array(count * 3);
      const phases = new Float32Array(count);
      const radii = new Float32Array(count);
      const heights = new Float32Array(count);
      for (let i = 0; i < count; i++) {
        const t = i / count;
        const r = 0.48 + t * 1.25;
        const a = t * Math.PI * 10;
        const y = (Math.random() - 0.5) * 0.06;
        pos[i * 3] = Math.cos(a) * r;
        pos[i * 3 + 1] = y;
        pos[i * 3 + 2] = Math.sin(a) * r;
        phases[i] = a;
        radii[i] = r;
        heights[i] = y;
      }
      const streamGeo = new THREE.BufferGeometry();
      const posAttr = new THREE.BufferAttribute(pos, 3);
      streamGeo.setAttribute('position', posAttr);
      const streamMat = new THREE.PointsMaterial({
        map: softGlowTex,
        color: '#93C5FD',
        size: 0.095,
        transparent: true,
        opacity: 0.78,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const streamPts = new THREE.Points(streamGeo, streamMat);
      streamPts.rotation.x = 0.35;
      root.add(streamPts);

      disposables.push(mat, streamGeo, streamMat);

      updateBody = (_dtSim, rawDt, ambientTime, _camPos, controls) => {
        mat.uniforms.uTime.value = ambientTime;
        mat.uniforms.uGain.value = controls.starGain;
        mat.uniforms.uEnhanced.value = controls.enhancedColor ? 1.0 : 0.0;
        primaryMesh.scale.setScalar(baseVisualRadius * controls.starSize);
        glow.sprite.scale.setScalar(baseVisualRadius * 5.2 * controls.starSize);
        glow.mat.opacity = THREE.MathUtils.clamp(0.44 * controls.starGain, 0.12, 0.85);
        primaryGroup.rotation.y += rawDt * 0.32;

        // Differential Keplerian shear (inner debris orbits faster than outer stream)
        const shearRate = rawDt * (0.28 + controls.timeScale * 0.32);
        for (let i = 0; i < count; i++) {
          const r = radii[i];
          phases[i] -= shearRate / Math.pow(r, 1.5);
          const a = phases[i];
          pos[i * 3] = Math.cos(a) * r;
          pos[i * 3 + 1] = heights[i] + Math.sin(ambientTime * 1.4 + i) * 0.008;
          pos[i * 3 + 2] = Math.sin(a) * r;
        }
        posAttr.needsUpdate = true;
        streamPts.scale.setScalar(controls.starSize);
      };
    } else if (sig === 'luhman-16-weather-bands') {
      const matA = createCoolPhotosphereMaterial(entry.trueColorHex, entry.enhancedColorHex, 7.5, 0.62);
      primaryMesh = new THREE.Mesh(sharedSphereGeometry, matA);
      primaryMesh.scale.setScalar(baseVisualRadius);
      primaryGroup.add(primaryMesh);

      const glowA = createCoronaSprite('#FB923C', 0.34, disposables);
      glowA.sprite.scale.setScalar(baseVisualRadius * 4.4);
      primaryGroup.add(glowA.sprite);

      const compSpec = entry.companion!;
      const matB = createBrownDwarfStormMaterial();
      const meshB = new THREE.Mesh(sharedSphereGeometry, matB);
      meshB.scale.setScalar(baseVisualRadius * 0.92);
      root.add(meshB);

      const glowB = createCoronaSprite('#FDBA74', 0.32, disposables);
      glowB.sprite.scale.setScalar(baseVisualRadius * 4.0);
      root.add(glowB.sprite);

      const orbitRing = createOrbitLoop(1, '#FB923C', 0.12);
      root.add(orbitRing);
      const orbitMat = orbitRing.material as THREE.LineBasicMaterial;

      disposables.push(matA, matB, orbitRing.geometry, orbitMat);

      let binAngle = 0.4;
      let currentSep = compSpec.exaggeratedSceneSep;

      updateBody = (dtSim, rawDt, ambientTime, cameraPos, controls, isSelected, isHovered) => {
        matA.uniforms.uTime.value = ambientTime;
        matA.uniforms.uGain.value = controls.starGain;
        matA.uniforms.uEnhanced.value = controls.enhancedColor ? 1.0 : 0.0;
        matB.uniforms.uTime.value = ambientTime;
        matB.uniforms.uGain.value = controls.starGain;
        matB.uniforms.uEnhanced.value = controls.enhancedColor ? 1.0 : 0.0;

        primaryMesh.scale.setScalar(baseVisualRadius * controls.starSize);
        glowA.sprite.scale.setScalar(baseVisualRadius * 4.4 * controls.starSize);
        meshB.scale.setScalar(baseVisualRadius * 0.92 * controls.starSize);
        glowB.sprite.scale.setScalar(baseVisualRadius * 4.0 * controls.starSize);

        const targetSep = controls.binaryExaggerated ? compSpec.exaggeratedSceneSep : 0.62;
        currentSep = THREE.MathUtils.damp(currentSep, targetSep, 6, rawDt);
        orbitRing.scale.setScalar(currentSep);

        const camDist = scratchCamLocal.copy(cameraPos).sub(root.position).length();
        const showOrbit = isSelected || isHovered || camDist < 12;
        orbitMat.opacity = THREE.MathUtils.damp(orbitMat.opacity, showOrbit ? 0.45 : 0.12, 8, rawDt);

        if (dtSim > 0) {
          binAngle += dtSim * 0.42 * controls.timeScale;
        }
        primaryGroup.position.set(-Math.cos(binAngle) * currentSep * 0.45, 0, -Math.sin(binAngle) * currentSep * 0.45);
        const bx = Math.cos(binAngle) * currentSep * 0.55;
        const bz = Math.sin(binAngle) * currentSep * 0.55;
        meshB.position.set(bx, 0, bz);
        glowB.sprite.position.set(bx, 0, bz);
        meshB.rotation.y += rawDt * 0.72;
      };
    } else if (sig === 'wise-0855-cold-ember') {
      // Strictly non-blooming 250 K IR ember (no additive corona sprite)
      const mat = createFalseColorIrEmberMaterial();
      primaryMesh = new THREE.Mesh(sharedSphereGeometry, mat);
      primaryMesh.scale.setScalar(baseVisualRadius);
      primaryGroup.add(primaryMesh);
      disposables.push(mat);

      updateBody = (_dtSim, rawDt, ambientTime, _camPos, controls) => {
        mat.uniforms.uTime.value = ambientTime;
        mat.uniforms.uGain.value = controls.starGain;
        primaryMesh.scale.setScalar(baseVisualRadius * controls.starSize);
        primaryGroup.rotation.y += rawDt * 0.35;
        primaryMesh.rotation.z = Math.sin(ambientTime * 0.6) * 0.04;
      };
    } else if (sig === 'rx-j1856-thermal-only') {
      // Strictly pure isotropic thermal glow, ZERO relativistic beams
      const mat = createThermalNeutronMaterial();
      primaryMesh = new THREE.Mesh(sharedSphereGeometry, mat);
      primaryMesh.scale.setScalar(baseVisualRadius);
      primaryGroup.add(primaryMesh);

      const haloMat = createFresnelHaloMaterial('#67E8F9', 2.8, 0.52, false);
      const haloMesh = new THREE.Mesh(sharedSphereGeometry, haloMat);
      haloMesh.scale.setScalar(baseVisualRadius * 1.45);
      primaryGroup.add(haloMesh);

      const glow = createCoronaSprite('#67E8F9', 0.48, disposables);
      glow.sprite.scale.setScalar(baseVisualRadius * 6.0);
      primaryGroup.add(glow.sprite);

      disposables.push(mat, haloMat);

      updateBody = (_dtSim, rawDt, ambientTime, _camPos, controls) => {
        const pulse = 0.92 + 0.08 * Math.sin(ambientTime * ((Math.PI * 2) / 7.055));
        mat.uniforms.uTime.value = ambientTime;
        mat.uniforms.uGain.value = controls.starGain;
        haloMat.uniforms.uTime.value = ambientTime;
        haloMat.uniforms.uIntensity.value = 0.52 * pulse * controls.starGain;
        glow.sprite.scale.setScalar(baseVisualRadius * (5.8 + 0.4 * pulse) * controls.starSize);
        glow.mat.opacity = THREE.MathUtils.clamp(0.48 * pulse * controls.starGain, 0.14, 0.85);
        primaryMesh.scale.setScalar(baseVisualRadius * controls.starSize);
        haloMesh.scale.setScalar(baseVisualRadius * 1.45 * controls.starSize);
        primaryGroup.rotation.y += (rawDt * (Math.PI * 2)) / 7.055;
      };
    } else if (sig === 'vela-fast-pulsar-glitch') {
      const crustMat = createPulsarCrustMaterial('#38BDF8', '#E0F2FE');
      primaryMesh = new THREE.Mesh(sharedSphereGeometry, crustMat);
      primaryMesh.scale.setScalar(baseVisualRadius);
      primaryGroup.add(primaryMesh);

      const glow = createCoronaSprite('#38BDF8', 0.52, disposables);
      glow.sprite.scale.setScalar(baseVisualRadius * 6.4);
      primaryGroup.add(glow.sprite);

      const spinGroup = new THREE.Group();
      root.add(spinGroup);

      // Magnetic dipole tilted 32 degrees from spin axis
      const dipoleGroup = new THREE.Group();
      dipoleGroup.rotation.z = THREE.MathUtils.degToRad(32);
      spinGroup.add(dipoleGroup);

      const coneGeo = new THREE.ConeGeometry(0.42, 3.2, 24, 1, true);
      const beamMat = createPulsarBeamShader('#38BDF8', false);

      const northCone = new THREE.Mesh(coneGeo, beamMat);
      northCone.position.y = 1.6;
      northCone.rotation.x = Math.PI;
      dipoleGroup.add(northCone);

      const southCone = new THREE.Mesh(coneGeo, beamMat);
      southCone.position.y = -1.6;
      dipoleGroup.add(southCone);

      // Pulsar Wind Nebula equatorial + polar plasma particle stream
      const pwnCount = 160;
      const pwnPos = new Float32Array(pwnCount * 3);
      const pwnAngles = new Float32Array(pwnCount);
      const pwnRadii = new Float32Array(pwnCount);
      const pwnY = new Float32Array(pwnCount);
      for (let i = 0; i < pwnCount; i++) {
        const frac = i / pwnCount;
        const r = 0.34 + frac * 1.95;
        const a = frac * Math.PI * 12;
        const y = ((i % 9) - 4) * 0.045;
        pwnRadii[i] = r;
        pwnAngles[i] = a;
        pwnY[i] = y;
        pwnPos[i * 3] = Math.cos(a) * r;
        pwnPos[i * 3 + 1] = y;
        pwnPos[i * 3 + 2] = Math.sin(a) * r;
      }
      const pwnGeo = new THREE.BufferGeometry();
      const pwnPosAttr = new THREE.BufferAttribute(pwnPos, 3);
      pwnGeo.setAttribute('position', pwnPosAttr);
      const pwnMat = new THREE.PointsMaterial({
        map: softGlowTex,
        color: new THREE.Color('#7DD3FC'),
        size: 0.11,
        transparent: true,
        opacity: 0.62,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const pwnPts = new THREE.Points(pwnGeo, pwnMat);
      root.add(pwnPts);

      disposables.push(crustMat, coneGeo, beamMat, pwnGeo, pwnMat);

      let glitchBoost = 0;
      let nextGlitchTimer = 6.5;
      let prevBeamAlign = 0;

      updateBody = (dtSim, rawDt, ambientTime, cameraPos, controls, isSelected) => {
        if (dtSim > 0 || isSelected) {
          nextGlitchTimer -= rawDt * (0.5 + controls.timeScale * 0.5);
          if (nextGlitchTimer <= 0) {
            glitchBoost = 1.0;
            nextGlitchTimer = 6.5 + Math.random() * 6.5;
          }
        }
        glitchBoost = Math.max(0, glitchBoost - rawDt * 0.85);

        const spinSpeed = (7.2 + glitchBoost * 5.8) * (0.4 + controls.timeScale * 0.6);
        spinGroup.rotation.y += rawDt * spinSpeed;
        primaryGroup.rotation.y = spinGroup.rotation.y;

        crustMat.uniforms.uTime.value = ambientTime;
        crustMat.uniforms.uGlitchBoost.value = glitchBoost;
        crustMat.uniforms.uGain.value = controls.starGain;

        beamMat.uniforms.uTime.value = ambientTime;
        beamMat.uniforms.uIntensity.value = (1.0 + glitchBoost * 0.8) * controls.flareBeamIntensity;

        glow.sprite.scale.setScalar(baseVisualRadius * (6.4 + glitchBoost * 2.0) * controls.starSize);
        glow.mat.opacity = THREE.MathUtils.clamp((0.5 + glitchBoost * 0.35) * controls.starGain, 0.16, 0.92);

        pwnMat.opacity = THREE.MathUtils.clamp((0.48 + glitchBoost * 0.35) * controls.flareBeamIntensity, 0.15, 0.9);
        pwnPts.scale.setScalar(controls.starSize);
        const pwnStep = rawDt * (0.85 + glitchBoost * 1.2) * (0.4 + controls.timeScale * 0.6);
        for (let i = 0; i < pwnCount; i++) {
          pwnRadii[i] += pwnStep * 0.52;
          if (pwnRadii[i] > 2.35) {
            pwnRadii[i] = 0.34;
          }
          pwnAngles[i] += pwnStep / Math.pow(pwnRadii[i], 0.9);
          const a = pwnAngles[i];
          const r = pwnRadii[i];
          pwnPos[i * 3] = Math.cos(a) * r;
          pwnPos[i * 3 + 1] = pwnY[i] * (0.6 + r * 0.4);
          pwnPos[i * 3 + 2] = Math.sin(a) * r;
        }
        pwnPosAttr.needsUpdate = true;

        primaryMesh.scale.setScalar(baseVisualRadius * controls.starSize);
        dipoleGroup.scale.setScalar(controls.starSize);

        // Fire audio tick ONLY when beam pole sweeps closest to observer sightline
        if (isSelected) {
          scratchDirToCam.subVectors(cameraPos, root.position).normalize();
          scratchBeamAxisWorld.set(0, 1, 0).applyQuaternion(dipoleGroup.getWorldQuaternion(scratchQuat)).normalize();
          const align = Math.abs(scratchBeamAxisWorld.dot(scratchDirToCam));
          if (align > 0.72 && prevBeamAlign <= 0.72) {
            callbacks.onPulsarSweep?.('vela', controls.flareBeamIntensity);
          }
          prevBeamAlign = align;
        } else {
          prevBeamAlign = 0;
        }
      };
    } else {
      // 13. Geminga: Radio-quiet GeV gamma-ray pulsar with wide slot-gap fan beams + gamma-ray wind nebula
      const crustMat = createPulsarCrustMaterial('#C084FC', '#F5D0FE');
      primaryMesh = new THREE.Mesh(sharedSphereGeometry, crustMat);
      primaryMesh.scale.setScalar(baseVisualRadius);
      primaryGroup.add(primaryMesh);

      const glow = createCoronaSprite('#E879F9', 0.5, disposables);
      glow.sprite.scale.setScalar(baseVisualRadius * 6.2);
      primaryGroup.add(glow.sprite);

      const spinGroup = new THREE.Group();
      root.add(spinGroup);

      const dipoleGroup = new THREE.Group();
      dipoleGroup.rotation.z = THREE.MathUtils.degToRad(48);
      spinGroup.add(dipoleGroup);

      const fanGeo = new THREE.PlaneGeometry(3.8, 2.4, 1, 1);
      const fanMat = createPulsarBeamShader('#E879F9', true);
      const fanA = new THREE.Mesh(fanGeo, fanMat);
      const fanB = new THREE.Mesh(fanGeo, fanMat);
      fanB.rotation.y = Math.PI * 0.5;
      dipoleGroup.add(fanA, fanB);

      const gwnCount = 140;
      const gwnPos = new Float32Array(gwnCount * 3);
      const gwnAngles = new Float32Array(gwnCount);
      const gwnRadii = new Float32Array(gwnCount);
      const gwnY = new Float32Array(gwnCount);
      for (let i = 0; i < gwnCount; i++) {
        const frac = i / gwnCount;
        const r = 0.36 + frac * 1.85;
        const a = frac * Math.PI * 10;
        const y = ((i % 7) - 3) * 0.055;
        gwnRadii[i] = r;
        gwnAngles[i] = a;
        gwnY[i] = y;
        gwnPos[i * 3] = Math.cos(a) * r;
        gwnPos[i * 3 + 1] = y;
        gwnPos[i * 3 + 2] = Math.sin(a) * r;
      }
      const gwnGeo = new THREE.BufferGeometry();
      const gwnPosAttr = new THREE.BufferAttribute(gwnPos, 3);
      gwnGeo.setAttribute('position', gwnPosAttr);
      const gwnMat = new THREE.PointsMaterial({
        map: softGlowTex,
        color: new THREE.Color('#E879F9'),
        size: 0.115,
        transparent: true,
        opacity: 0.54,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const gwnPts = new THREE.Points(gwnGeo, gwnMat);
      root.add(gwnPts);

      disposables.push(crustMat, fanGeo, fanMat, gwnGeo, gwnMat);

      let prevAlign = 0;

      updateBody = (_dtSim, rawDt, ambientTime, cameraPos, controls, isSelected) => {
        const spinSpeed = 3.2 * (0.4 + controls.timeScale * 0.6);
        spinGroup.rotation.y += rawDt * spinSpeed;
        primaryGroup.rotation.y = spinGroup.rotation.y;

        crustMat.uniforms.uTime.value = ambientTime;
        crustMat.uniforms.uGain.value = controls.starGain;
        fanMat.uniforms.uTime.value = ambientTime;
        fanMat.uniforms.uIntensity.value = controls.flareBeamIntensity;

        glow.sprite.scale.setScalar(baseVisualRadius * 6.2 * controls.starSize);
        glow.mat.opacity = THREE.MathUtils.clamp(0.5 * controls.starGain, 0.16, 0.88);
        gwnMat.opacity = THREE.MathUtils.clamp(0.54 * controls.flareBeamIntensity, 0.15, 0.85);
        gwnPts.scale.setScalar(controls.starSize);

        const gwnStep = rawDt * 0.68 * (0.4 + controls.timeScale * 0.6);
        for (let i = 0; i < gwnCount; i++) {
          gwnRadii[i] += gwnStep * 0.44;
          if (gwnRadii[i] > 2.25) {
            gwnRadii[i] = 0.36;
          }
          gwnAngles[i] -= gwnStep / Math.pow(gwnRadii[i], 0.85);
          const a = gwnAngles[i];
          const r = gwnRadii[i];
          gwnPos[i * 3] = Math.cos(a) * r;
          gwnPos[i * 3 + 1] = gwnY[i] * (0.6 + r * 0.4);
          gwnPos[i * 3 + 2] = Math.sin(a) * r;
        }
        gwnPosAttr.needsUpdate = true;

        primaryMesh.scale.setScalar(baseVisualRadius * controls.starSize);
        dipoleGroup.scale.setScalar(controls.starSize);

        if (isSelected) {
          scratchCamLocal.copy(cameraPos).sub(root.position).normalize();
          scratchBeamAxisWorld.set(1, 0, 0).applyQuaternion(dipoleGroup.getWorldQuaternion(scratchQuat)).normalize();
          const align = Math.abs(scratchBeamAxisWorld.dot(scratchCamLocal));
          if (align > 0.78 && prevAlign <= 0.78) {
            callbacks.onPulsarSweep?.('geminga', controls.flareBeamIntensity);
          }
          prevAlign = align;
        } else {
          prevAlign = 0;
        }
      };
    }

    const assembly: StellarBodyAssembly = {
      entry,
      root,
      primaryGroup,
      primaryMesh,
      hitProxy,
      selectionRing,
      baseVisualRadius,
      update: (dtSim, rawDt, ambientTime, cameraPos, controls, isSelected, isHovered) => {
        const ringMat = selectionRing.material as THREE.LineBasicMaterial;
        ringMat.opacity = THREE.MathUtils.damp(
          ringMat.opacity,
          isSelected ? 0.92 : isHovered ? 0.6 : 0,
          10,
          rawDt
        );
        selectionRing.scale.setScalar(controls.starSize);
        if (ringMat.opacity > 0.02) {
          selectionRing.rotation.y += rawDt * 0.6;
        }
        updateBody(dtSim, rawDt, ambientTime, cameraPos, controls, isSelected, isHovered);
      },
      dispose: () => {
        for (const d of disposables) {
          d.dispose();
        }
      },
    };

    assemblies.push(assembly);
    byId[entry.id] = assembly;
  }

  return { sharedSphereGeometry, assemblies, byId };
}
