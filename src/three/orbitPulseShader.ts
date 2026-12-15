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
      uDepthFade: { value: opts.depthFade ?? 0.32 },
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

      varying float vArc;
      varying float vViewDist;

      const float TAU = 6.28318530718;

      void main() {
        // Subtle marching dash-offset flowing in prograde orbital direction
        float phase = fract(vArc * uDashCount - uTime * uFlowSpeed * uDashCount + uPhaseOffset);
        float duty = mix(uDutyCycle, min(0.76, uDutyCycle + 0.14), uEmphasis);
        float feather = 0.09;
        float dashMask = smoothstep(0.0, feather, phase) * (1.0 - smoothstep(duty - feather, duty, phase));

        // Subtle continuous baseline keeps full elliptical geometry readable between dashes
        float baseTrack = mix(0.26, 0.50, uEmphasis);
        float pattern = mix(baseTrack, 1.0, dashMask);

        // Smooth traveling luminous comet-wave for trajectory direction & visual depth
        float waveCoord = vArc - uTime * uPulseSpeed + uPhaseOffset * 0.17;
        float waveA = pow(0.5 + 0.5 * cos(TAU * waveCoord), 7.0);
        float waveB = pow(0.5 + 0.5 * cos(TAU * (waveCoord * 2.0 + 0.31)), 5.0);
        float pulse = waveA * (0.48 + 0.72 * uEmphasis) + waveB * (0.14 + 0.22 * uEmphasis);

        // Gentle breathing shimmer so selected/active Keplerian trajectories feel alive
        float breathe = 0.90 + 0.10 * sin(uTime * 1.45 + uPhaseOffset * TAU);

        // Subtle atmospheric/depth attenuation across huge orbital ellipses
        float depthScale = 1.0 - uDepthFade * smoothstep(90.0, 560.0, vViewDist);

        float alpha = uOpacity * (pattern * breathe + pulse * 0.55) * depthScale;
        if (alpha <= 0.004) discard;

        // Slightly whiten the crest of the traveling wave for observatory clarity
        vec3 col = mix(uColor, vec3(0.92, 0.97, 1.0), clamp(pulse * 0.52 + uEmphasis * 0.16, 0.0, 0.62));
        gl_FragColor = vec4(col * (1.0 + pulse * 0.65), clamp(alpha, 0.0, 1.0));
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
  reducedMotion = false
): void {
  if (!isKeplerianOrbitMaterial(mat)) return;
  mat.uniforms.uTime.value = reducedMotion ? 0 : time;
  mat.uniforms.uEmphasis.value = THREE.MathUtils.clamp(emphasis, 0, 1);
}
