import * as THREE from 'three';
import { checkRepoAssetExists } from './repoAssets';

const J2000_OBLIQUITY_RAD = THREE.MathUtils.degToRad(23.4392911);
const COS_OBL = Math.cos(J2000_OBLIQUITY_RAD);
const SIN_OBL = Math.sin(J2000_OBLIQUITY_RAD);

/**
 * Bright J2000 anchor catalog ([raHours, decDeg, vMag, bvColorIndex]) covering
 * primary navigation stars (Sirius, Canopus, Arcturus, Vega, Rigel, Betelgeuse, Polaris, etc.)
 * Used immediately and expanded up to 5,000 catalog stars if `/data/hyg_bright.json` is present.
 */
const J2000_ANCHOR_STARS: ReadonlyArray<readonly [number, number, number, number]> = [
  [6.7525, -16.7161, -1.46, 0.0],   // Sirius
  [6.3992, -52.6957, -0.74, 0.15],  // Canopus
  [14.6601, -60.8351, -0.01, 0.71], // Rigil Kentaurus
  [14.2610, 19.1824, -0.05, 1.23],  // Arcturus
  [18.6156, 38.7837, 0.03, 0.0],    // Vega
  [5.2782, 45.998, 0.08, 0.8],      // Capella
  [5.2423, -8.2016, 0.13, -0.03],   // Rigel
  [7.6550, 5.225, 0.34, 0.42],      // Procyon
  [5.9195, 7.4071, 0.42, 1.85],     // Betelgeuse
  [1.6286, -57.2368, 0.46, -0.16],  // Achernar
  [14.0637, -60.373, 0.61, -0.23],  // Hadar
  [19.8464, 8.8683, 0.76, 0.22],    // Altair
  [12.4433, -63.0991, 0.77, -0.24], // Acrux
  [4.5987, 16.5093, 0.86, 1.54],    // Aldebaran
  [16.4901, -26.432, 0.96, 1.83],   // Antares
  [13.4199, -11.1613, 0.97, -0.23], // Spica
  [7.7553, 28.0262, 1.14, 1.0],     // Pollux
  [22.9608, -29.6222, 1.16, 0.09],  // Fomalhaut
  [20.6905, 45.2803, 1.25, 0.09],   // Deneb
  [12.7953, -59.6888, 1.25, -0.23], // Mimosa
  [10.1395, 11.9672, 1.35, -0.11],  // Regulus
  [6.9771, -28.9721, 1.5, -0.21],   // Adhara
  [7.5767, 31.8883, 1.58, 0.03],    // Castor
  [17.5601, -37.1038, 1.62, -0.22], // Shaula
  [5.4189, 6.3497, 1.64, -0.22],    // Bellatrix
  [5.4382, 28.6074, 1.65, -0.13],   // Elnath
  [9.22, -69.7172, 1.68, 0.0],      // Miaplacidus
  [5.6036, -1.2019, 1.69, -0.18],   // Alnilam
  [22.1372, -46.961, 1.74, -0.13],  // Alnair
  [12.9005, 55.9598, 1.77, -0.02],  // Alioth
  [11.0621, 61.751, 1.79, 1.07],    // Dubhe
  [3.4054, 49.8612, 1.79, 0.48],    // Mirfak
  [7.1399, -26.3932, 1.83, 0.67],   // Wezen
  [17.622, -42.9978, 1.86, 0.4],    // Sargas
  [18.4029, -34.3846, 1.85, -0.03], // Kaus Australis
  [13.7923, 49.3133, 1.86, -0.19],  // Alkaid
  [2.5303, 89.2641, 1.98, 0.6],     // Polaris
  [0.1398, 29.0904, 2.06, -0.11],   // Alpheratz
  [0.6751, 56.5373, 2.23, 1.17],    // Schedar
  [2.0663, 23.4624, 2.0, 1.15],     // Hamal
  [3.1361, 40.9556, 2.12, -0.05],   // Algol
  [20.3705, 40.2567, 2.23, 0.67],   // Sadr
];

type HygCatalogObject = {
  ra?: number;
  raHours?: number;
  dec?: number;
  decDeg?: number;
  mag: number;
  ci?: number;
  bv?: number;
};

type HygCatalogRow = readonly [number, number, number, number] | HygCatalogObject;

function equatorialToEclipticScene(
  raHours: number,
  decDeg: number,
  radius: number,
  out: THREE.Vector3
): THREE.Vector3 {
  const ra = (raHours / 24) * Math.PI * 2;
  const dec = THREE.MathUtils.degToRad(decDeg);
  const cosDec = Math.cos(dec);
  const xEq = cosDec * Math.cos(ra);
  const yEq = cosDec * Math.sin(ra);
  const zEq = Math.sin(dec);

  // Rotate J2000 equatorial -> J2000 ecliptic (around vernal equinox X axis)
  const yEcl = yEq * COS_OBL + zEq * SIN_OBL;
  const zEcl = -yEq * SIN_OBL + zEq * COS_OBL;

  // Map ecliptic (x, y, z) to Three.js scene axes (X = vernal equinox, Y = ecliptic north, Z = -yEcl)
  return out.set(xEq * radius, zEcl * radius, -yEcl * radius);
}

/**
 * Converts an astronomical B-V color index (range -0.35 O/B hot blue .. +1.85 M cool red-orange)
 * into a physically calibrated linear-sRGB star chromaticity using Ballesteros' Planckian formula.
 */
function bvIndexToLinearRgb(bv: number, out: THREE.Color): THREE.Color {
  const clampedBv = Math.max(-0.35, Math.min(1.9, bv));
  const tEff =
    4600 * (1 / (0.92 * clampedBv + 1.7) + 1 / (0.92 * clampedBv + 0.62));

  const t = Math.max(2600, Math.min(32000, tEff)) / 100;
  let r = 1.0;
  let g = 1.0;
  let b = 1.0;

  if (t <= 66) {
    r = 1.0;
    g = Math.max(0, Math.min(1, (99.4708025861 * Math.log(t) - 161.1195681661) / 255));
    if (t <= 19) {
      b = 0.0;
    } else {
      b = Math.max(0, Math.min(1, (138.5177312231 * Math.log(t - 10) - 305.0447927307) / 255));
    }
  } else {
    r = Math.max(0, Math.min(1, (329.698727446 * Math.pow(t - 60, -0.1332047592)) / 255));
    g = Math.max(0, Math.min(1, (288.1221695283 * Math.pow(t - 60, -0.0755148492)) / 255));
    b = 1.0;
  }

  out.setRGB(
    0.16 + 0.84 * r,
    0.18 + 0.82 * g,
    0.18 + 0.82 * b
  );
  return out;
}

/**
 * High-performance procedural + HYG catalog deep-space star-field rendering 56,000+ stars
 * inside a single THREE.Points buffer geometry with:
 *  - Solid spherical distribution (zero cube clusters) + real J2000 HYG bright catalog stars
 *  - Realistic B-V stellar color indices & Salpeter apparent magnitude distribution
 *  - True deep-space parallax tracking relative to an anchoring infinity boundary via `aDepth`
 *  - Subtle stochastic optical scintillation & diffraction spikes on brightest stars
 */
export class DistantStarField {
  public readonly starCount: number;
  public readonly geometry: THREE.BufferGeometry;
  public readonly material: THREE.ShaderMaterial;
  public readonly points: THREE.Points;

  private readonly _parallaxDelta = new THREE.Vector3();
  private disposed = false;

  constructor(starCount = 56_000, minRadius = 460, maxRadius = 2400) {
    this.starCount = starCount;

    const positions = new Float32Array(starCount * 3);
    const colors = new Float32Array(starCount * 3);
    const sizes = new Float32Array(starCount);
    const depths = new Float32Array(starCount);
    const magnitudes = new Float32Array(starCount);
    const phases = new Float32Array(starCount);
    const twinkleSpeeds = new Float32Array(starCount);
    const seeds = new Float32Array(starCount);
    const scintAmps = new Float32Array(starCount);

    const tiltAxis = new THREE.Vector3(1, 0, 0.35).normalize();
    const tempPos = new THREE.Vector3();
    const tempCol = new THREE.Color();

    let seed = 42197;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    const writeCatalogStar = (
      slot: number,
      raHours: number,
      decDeg: number,
      vMag: number,
      bvIndex: number
    ) => {
      const catalogRadius = maxRadius * 0.985;
      equatorialToEclipticScene(raHours, decDeg, catalogRadius, tempPos);
      positions[slot * 3] = tempPos.x;
      positions[slot * 3 + 1] = tempPos.y;
      positions[slot * 3 + 2] = tempPos.z;
      depths[slot] = 1.0;

      const clampedMag = Math.max(-1.5, Math.min(7.5, vMag));
      const starSize = THREE.MathUtils.clamp(14.5 - clampedMag * 1.95, 2.2, 16.5);
      sizes[slot] = starSize;
      magnitudes[slot] = Math.max(0.24, Math.min(1.6, Math.pow(10, -0.18 * (clampedMag - 3.4))));

      bvIndexToLinearRgb(bvIndex, tempCol);
      const lumScale = 0.58 + 0.42 * Math.min(1.25, magnitudes[slot]);
      colors[slot * 3] = tempCol.r * lumScale;
      colors[slot * 3 + 1] = tempCol.g * lumScale;
      colors[slot * 3 + 2] = tempCol.b * lumScale;
      scintAmps[slot] = clampedMag < 2.0 ? 0.14 : 0.08;
    };

    for (let i = 0; i < starCount; i++) {
      const depth = 0.05 + Math.pow(rand(), 0.78) * 0.95;
      depths[i] = depth;

      const dist = minRadius + depth * (maxRadius - minRadius);

      const az = rand() * Math.PI * 2;
      const uBand = rand();
      let sinEl: number;
      if (uBand < 0.38) {
        const bandEl = (rand() + rand() - 1) * 0.26;
        sinEl = Math.sin(bandEl);
      } else {
        sinEl = 2 * rand() - 1;
      }
      const cosEl = Math.sqrt(Math.max(0, 1 - sinEl * sinEl));

      tempPos.set(
        dist * cosEl * Math.cos(az),
        dist * sinEl,
        dist * cosEl * Math.sin(az)
      );
      tempPos.applyAxisAngle(tiltAxis, 0.45);

      positions[i * 3] = tempPos.x;
      positions[i * 3 + 1] = tempPos.y;
      positions[i * 3 + 2] = tempPos.z;

      const magRoll = rand();
      let appMag: number;
      let starSize: number;
      if (magRoll > 0.992) {
        appMag = -0.4 + rand() * 1.8;
        starSize = 10.5 + rand() * 4.8;
      } else if (magRoll > 0.945) {
        appMag = 1.4 + rand() * 2.0;
        starSize = 5.4 + rand() * 3.4;
      } else if (magRoll > 0.72) {
        appMag = 3.4 + rand() * 2.4;
        starSize = 2.6 + rand() * 2.1;
      } else {
        appMag = 5.8 + Math.pow(rand(), 0.85) * 3.0;
        starSize = 1.15 + Math.pow(rand(), 1.65) * 1.45;
      }

      sizes[i] = starSize;
      magnitudes[i] = Math.max(0.18, Math.min(1.45, Math.pow(10, -0.16 * (appMag - 3.6))));

      const popRoll = rand();
      let bvIndex: number;
      if (magRoll > 0.94 || popRoll < 0.24) {
        bvIndex = -0.32 + rand() * 0.56;
      } else if (popRoll < 0.62) {
        bvIndex = 0.25 + rand() * 0.51;
      } else {
        bvIndex = 0.78 + Math.pow(rand(), 1.15) * 0.84;
      }

      bvIndexToLinearRgb(bvIndex, tempCol);
      const lumScale = (0.48 + 0.52 * Math.min(1.2, magnitudes[i])) * (0.76 + (1.0 - depth) * 0.24);
      colors[i * 3] = tempCol.r * lumScale;
      colors[i * 3 + 1] = tempCol.g * lumScale;
      colors[i * 3 + 2] = tempCol.b * lumScale;

      phases[i] = rand() * Math.PI * 2;
      twinkleSpeeds[i] = 0.65 + rand() * 2.2;
      seeds[i] = rand() * 997.3;
      scintAmps[i] = (0.06 + rand() * 0.12) * (magRoll > 0.85 ? 1.25 : 0.75);
    }

    // Seed exact J2000 bright navigation stars into the leading catalog slots immediately
    for (let k = 0; k < J2000_ANCHOR_STARS.length && k < starCount; k++) {
      const [ra, dec, mag, bv] = J2000_ANCHOR_STARS[k];
      writeCatalogStar(k, ra, dec, mag, bv);
    }

    this.geometry = new THREE.BufferGeometry();
    const posAttr = new THREE.BufferAttribute(positions, 3);
    const colAttr = new THREE.BufferAttribute(colors, 3);
    const sizeAttr = new THREE.BufferAttribute(sizes, 1);
    const depthAttr = new THREE.BufferAttribute(depths, 1);
    const magAttr = new THREE.BufferAttribute(magnitudes, 1);
    const scintAttr = new THREE.BufferAttribute(scintAmps, 1);

    this.geometry.setAttribute('position', posAttr);
    this.geometry.setAttribute('aColor', colAttr);
    this.geometry.setAttribute('aSize', sizeAttr);
    this.geometry.setAttribute('aDepth', depthAttr);
    this.geometry.setAttribute('aMag', magAttr);
    this.geometry.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
    this.geometry.setAttribute('aTwinkleSpeed', new THREE.BufferAttribute(twinkleSpeeds, 1));
    this.geometry.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1));
    this.geometry.setAttribute('aScintAmp', scintAttr);

    // Optional HYG bright-star catalog layer (~5,000 real stars if `/public/data/hyg_bright.json` is supplied)
    void (async () => {
      if (!(await checkRepoAssetExists('/data/hyg_bright.json'))) return;
      try {
        const res = await fetch('/data/hyg_bright.json');
        if (!res.ok || this.disposed) return;
        const ct = (res.headers.get('content-type') || '').toLowerCase();
        if (ct.includes('text/html')) return;
        const rows = (await res.json()) as HygCatalogRow[];
        if (!Array.isArray(rows) || this.disposed) return;

        const maxCatalog = Math.min(5000, rows.length, starCount);
        for (let i = 0; i < maxCatalog; i++) {
          const row = rows[i];
          if (Array.isArray(row)) {
            writeCatalogStar(i, row[0] ?? 0, row[1] ?? 0, row[2] ?? 5.5, row[3] ?? 0.35);
          } else if (row && typeof row === 'object') {
            const obj = row as HygCatalogObject;
            writeCatalogStar(
              i,
              obj.raHours ?? obj.ra ?? 0,
              obj.decDeg ?? obj.dec ?? 0,
              obj.mag ?? 5.5,
              obj.ci ?? obj.bv ?? 0.35
            );
          }
        }
        posAttr.needsUpdate = true;
        colAttr.needsUpdate = true;
        sizeAttr.needsUpdate = true;
        depthAttr.needsUpdate = true;
        magAttr.needsUpdate = true;
        scintAttr.needsUpdate = true;
      } catch {
        // Keep built-in J2000 anchor stars + procedural field cleanly
      }
    })();

    this.material = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uThemeIntensity: { value: 1.0 },
        uPixelRatio: { value: 1.0 },
        uParallaxDelta: { value: new THREE.Vector3() },
        uParallaxScale: { value: 0.24 },
      },
      vertexShader: /* glsl */ `
        attribute vec3 aColor;
        attribute float aSize;
        attribute float aDepth;
        attribute float aMag;
        attribute float aPhase;
        attribute float aTwinkleSpeed;
        attribute float aSeed;
        attribute float aScintAmp;

        uniform float uTime;
        uniform float uPixelRatio;
        uniform vec3 uParallaxDelta;
        uniform float uParallaxScale;

        varying vec3 vColor;
        varying float vFlare;
        varying float vTwinkle;
        varying float vMag;
        varying float vChromaShift;

        float hash11(float p) {
          p = fract(p * 0.1031);
          p *= p + 33.33;
          p *= p + p;
          return fract(p);
        }

        float valueNoise1D(float x) {
          float i = floor(x);
          float f = fract(x);
          float u = f * f * (3.0 - 2.0 * f);
          return mix(hash11(i), hash11(i + 1.0), u);
        }

        void main() {
          vColor = aColor;
          vMag = aMag;

          float t = uTime * aTwinkleSpeed;
          float nSlow = valueNoise1D(t * 0.52 + aSeed) * 2.0 - 1.0;
          float nFast = valueNoise1D(t * 1.43 + aSeed * 2.17) * 2.0 - 1.0;
          float irrWave = 0.58 * sin(t + aPhase) + 0.42 * sin(t * 1.61803 + aPhase * 2.71828);
          float stochastic = 0.6 * (0.65 * nSlow + 0.35 * nFast) + 0.4 * irrWave;

          float shimmer = 1.0 + stochastic * aScintAmp;
          vTwinkle = clamp(shimmer, 0.78, 1.32);
          vChromaShift = stochastic * 0.09;
          vFlare = clamp(smoothstep(7.8, 13.5, aSize), 0.0, 1.1);

          float rawShiftMag = length(uParallaxDelta);
          vec3 boundedDelta = rawShiftMag > 1e-4
            ? uParallaxDelta * (260.0 / (rawShiftMag + 260.0))
            : vec3(0.0);
          vec3 shiftedPos = position - boundedDelta * (1.0 - aDepth) * uParallaxScale;

          vec4 mvPosition = modelViewMatrix * vec4(shiftedPos, 1.0);
          float viewDist = max(140.0, -mvPosition.z);
          float sizePulse = 0.94 + 0.06 * shimmer;
          float depthSizeBoost = 1.18 - aDepth * 0.32;
          gl_PointSize = clamp(
            aSize * depthSizeBoost * uPixelRatio * (680.0 / viewDist) * sizePulse,
            1.15,
            24.0
          );
          gl_Position = projectionMatrix * mvPosition;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uThemeIntensity;
        varying vec3 vColor;
        varying float vFlare;
        varying float vTwinkle;
        varying float vMag;
        varying float vChromaShift;

        void main() {
          vec2 uv = gl_PointCoord - vec2(0.5);
          float d = length(uv) * 2.0;
          if (d > 1.0) discard;

          float edgeFade = smoothstep(1.0, 0.65, d);
          float core = exp(-d * d * 24.0);
          float halo = exp(-d * 4.8) * 0.46 * edgeFade;

          float ax = abs(uv.x);
          float ay = abs(uv.y);
          float spikeX = exp(-ay * 34.0) * exp(-ax * 6.2);
          float spikeY = exp(-ax * 34.0) * exp(-ay * 6.2);
          float spikes = (spikeX + spikeY) * 0.52 * vFlare * edgeFade;

          vec3 scintTint = vColor * vec3(1.0 + vChromaShift * 0.35, 1.0, 1.0 - vChromaShift * 0.35);
          float lum = (core + halo + spikes) * vTwinkle * vMag;
          vec3 col = mix(scintTint, vec3(1.0), clamp(core * 0.5 + spikes * 0.42, 0.0, 0.85)) * uThemeIntensity;
          gl_FragColor = vec4(col * lum, clamp(lum, 0.0, 1.0));
        }
      `,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.AdditiveBlending,
    });

    this.points = new THREE.Points(this.geometry, this.material);
    this.points.name = 'distant-star-field';
    this.points.frustumCulled = false;
    this.points.renderOrder = -5;
  }

  /**
   * Updates parallax relative to the camera's anchoring infinity boundary and advances subtle scintillation.
   * Zero per-frame heap allocations.
   */
  public update(
    cameraWorldPos: THREE.Vector3,
    anchorInfinityPos: THREE.Vector3,
    elapsedTime: number,
    themeIntensity: number,
    pixelRatio: number
  ): void {
    this.points.position.copy(cameraWorldPos);
    this._parallaxDelta.subVectors(cameraWorldPos, anchorInfinityPos);

    this.material.uniforms.uParallaxDelta.value.copy(this._parallaxDelta);
    this.material.uniforms.uTime.value = elapsedTime;
    this.material.uniforms.uThemeIntensity.value = 0.88 + (themeIntensity - 1.0) * 0.45;
    this.material.uniforms.uPixelRatio.value = pixelRatio;
  }

  public dispose(): void {
    this.disposed = true;
    this.geometry.dispose();
    this.material.dispose();
  }
}
