/**
 * Reusable GLSL pulsing dash-offset shader for Keplerian orbit trajectories.
 *
 * Exposes `.color` (THREE.Color) and `.opacity` (number) getter/setter properties
 * mirroring THREE.LineBasicMaterial so existing simulation code remains drop-in compatible.
 */
import * as THREE from 'three';

export interface KeplerianOrbitMaterial extends THREE.ShaderMaterial {
  color: THREE.Color;
  opacity: number;
  uniforms: {
    uColor: { value: THREE.Color };
    uOpacity: { value: number };
    uTime: { value: number };
    uDashCount: { value: number };
    uDutyCycle: { value: number };
    uFlowSpeed: { value: number };
    uPulseSpeed: { value: number };
    uEmphasis: { value: number };
    uPhaseOffset: { value: number };
    uDepthFade: { value: number };
    uBodyArc: { value: number };
  };
}

export interface KeplerianOrbitMaterialOptions {
  color: THREE.Color | string | number;
  opacity?: number;
  dashCount?: number;
  dutyCycle?: number;
  flowSpeed?: number;
  pulseSpeed?: number;
  phaseOffset?: number;
  depthFade?: number;
  depthWrite?: boolean;
  bodyArc?: number;
}

/**
 * Computes normalized cumulative arc-length `[0..1)` along a BufferGeometry's
 * `position` attribute (closing the loop back to vertex 0) and writes it to `aArc`.
 */
export function attachOrbitArcLengthAttribute(
  geometry: THREE.BufferGeometry,
  closed = true
): void {
  const posAttr = geometry.getAttribute('position') as THREE.BufferAttribute | undefined;
  if (!posAttr || posAttr.count === 0) return;

  const n = posAttr.count;
  const arc = new Float32Array(n);
  let total = 0;

  for (let i = 1; i < n; i++) {
    const dx = posAttr.getX(i) - posAttr.getX(i - 1);
    const dy = posAttr.getY(i) - posAttr.getY(i - 1);
    const dz = posAttr.getZ(i) - posAttr.getZ(i - 1);
    total += Math.hypot(dx, dy, dz);
    arc[i] = total;
  }

  if (closed && n > 2) {
    const dx = posAttr.getX(0) - posAttr.getX(n - 1);
    const dy = posAttr.getY(0) - posAttr.getY(n - 1);
    const dz = posAttr.getZ(0) - posAttr.getZ(n - 1);
    total += Math.hypot(dx, dy, dz);
  }

  const invTotal = total > 1e-6 ? 1 / total : 0;
  for (let i = 0; i < n; i++) {
    arc[i] *= invTotal;
  }

  const existing = geometry.getAttribute('aArc') as THREE.BufferAttribute | undefined;
  if (existing && existing.count === n) {
    existing.copyArray(arc);
    existing.needsUpdate = true;
  } else {
    geometry.setAttribute('aArc', new THREE.BufferAttribute(arc, 1));
  }
}

export function createKeplerianOrbitMaterial(
  opts: KeplerianOrbitMaterialOptions
): KeplerianOrbitMaterial {
  const colorVal = opts.color instanceof THREE.Color ? opts.color.clone() : new THREE.Color(opts.color);
  const initialOpacity = opts.opacity ?? 0.38;

  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: opts.depthWrite ?? false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uColor: { value: colorVal },
      uOpacity: { value: initialOpacity },
      uTime: { value: 0 },
      uDashCount: { value: opts.dashCount ?? 42 },
      uDutyCycle: { value: opts.dutyCycle ?? 0.56 },
      uFlowSpeed: { value: opts.flowSpeed ?? 0.045 },
      uPulseSpeed: { value: opts.pulseSpeed ?? 0.09 },
      uEmphasis: { value: 0 },
      uPhaseOffset: { value: opts.phaseOffset ?? 0 },
      uDepthFade: { value: opts.depthFade ?? 0.34 },
      uBodyArc: { value: opts.bodyArc ?? -1 },
    },
    vertexShader: /* glsl */ `
      attribute float aArc;
      varying float vArc;
      varying float vViewDist;
      void main() {
        vArc = aArc;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewDist = length(mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uOpacity;
      uniform float uTime;
      uniform float uDashCount;
      uniform float uDutyCycle;
      uniform float uFlowSpeed;
      uniform float uPulseSpeed;
      uniform float uEmphasis;
      uniform float uPhaseOffset;
      uniform float uDepthFade;
      uniform float uBodyArc;

      varying float vArc;
      varying float vViewDist;

      const float TAU = 6.28318530718;

      void main() {
        // Crisp observatory ephemeris track with both live trailing wake and animated prograde pulse wave
        float baseTrack = mix(0.46, 0.72, uEmphasis);
        float wake = 0.0;
        float headHighlight = 0.0;

        // Animated prograde pulse wave flowing smoothly forward along the orbit
        float flowCoord = fract(vArc - uTime * uFlowSpeed + uPhaseOffset);
        float flowPulse = pow(0.5 + 0.5 * cos(TAU * flowCoord), 4.0) * 0.42;
        float fineWave = pow(0.5 + 0.5 * cos(TAU * (vArc * 2.0 - uTime * uPulseSpeed * 1.1 + uPhaseOffset)), 6.0) * 0.24;

        if (uBodyArc >= 0.0) {
          // Distance trailing behind the live orbiting body (0 right behind planet -> 1 just ahead of it)
          float behind = fract(uBodyArc - vArc);
          // Smooth exponential trailing comet fade across ~230° of the past orbit
          wake = exp(-behind * 3.1) * (1.0 - smoothstep(0.66, 0.96, behind));
          // Razor-sharp highlight directly behind the body's live osculating position
          headHighlight = exp(-behind * 32.0) * (0.55 + 0.45 * uEmphasis);
        } else {
          wake = flowPulse;
        }

        // Gentle distance attenuation across vast outer ellipses
        float depthScale = 1.0 - uDepthFade * 0.65 * smoothstep(140.0, 900.0, vViewDist);

        float alpha = uOpacity * (baseTrack + wake * (0.82 + 0.48 * uEmphasis) + flowPulse * 0.55 + fineWave + headHighlight * 0.65) * depthScale;
        if (alpha <= 0.004) discard;

        // Slightly whiten the trailing crest and moving pulse for crisp clarity
        vec3 col = mix(
          uColor,
          vec3(0.95, 0.98, 1.0),
          clamp(headHighlight * 0.65 + wake * 0.20 + flowPulse * 0.16 + uEmphasis * 0.14, 0.0, 0.72)
        );
        gl_FragColor = vec4(col * (1.05 + wake * 0.35 + flowPulse * 0.25 + headHighlight * 0.6), clamp(alpha, 0.0, 1.0));
      }
    `,
  }) as KeplerianOrbitMaterial;

  // Expose drop-in `.color` and `.opacity` accessors compatible with LineBasicMaterial consumers
  Object.defineProperty(mat, 'color', {
    get() {
      return mat.uniforms.uColor.value;
    },
    set(val: THREE.Color) {
      mat.uniforms.uColor.value.copy(val);
    },
    enumerable: true,
    configurable: true,
  });

  Object.defineProperty(mat, 'opacity', {
    get() {
      return mat.uniforms.uOpacity.value;
    },
    set(val: number) {
      mat.uniforms.uOpacity.value = val;
    },
    enumerable: true,
    configurable: true,
  });

  return mat;
}

export function isKeplerianOrbitMaterial(
  mat: THREE.Material | undefined | null
): mat is KeplerianOrbitMaterial {
  return Boolean(mat && mat instanceof THREE.ShaderMaterial && 'uDashCount' in mat.uniforms);
}

/**
 * Updates animated uniforms on a Keplerian orbit material without allocations.
 */
export function updateKeplerianOrbitPulse(
  mat: THREE.Material | undefined | null,
  time: number,
  emphasis: number,
  reducedMotion = false,
  bodyArc?: number
): void {
  if (!isKeplerianOrbitMaterial(mat)) return;
  mat.uniforms.uTime.value = reducedMotion ? 0 : time;
  mat.uniforms.uEmphasis.value = THREE.MathUtils.clamp(emphasis, 0, 1);
  if (typeof bodyArc === 'number' && Number.isFinite(bodyArc)) {
    mat.uniforms.uBodyArc.value = ((bodyArc % 1) + 1) % 1;
  }
}
