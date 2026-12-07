import * as THREE from 'three';
import {
  computeSolarGalacticPosition,
  GALACTIC_CONSTANTS,
  lyToGalacticScene,
  sampleLogSpiralPoint,
} from '../astronomy/galactic';
import { CelestialBodyId } from '../astronomy/planetsData';

export interface MilkyWayAssembly {
  root: THREE.Group;
  solarSystemMarker: THREE.Group;
  miniPlanetsGroup: THREE.Group;
  trailLine: THREE.Line;
  trailPositions: Float32Array;
  trailCount: number;
  apexArrow: THREE.ArrowHelper;
  sgrCoreGroup: THREE.Group;
  sgrAHitProxy: THREE.Mesh;
  solarHitProxy: THREE.Mesh;
  armLabelAnchors: Array<{ name: string; position: THREE.Vector3 }>;
  updateGalacticMotion: (phaseRad: number, elapsedVisual?: number) => void;
}

const TRAIL_SEGMENTS = 160;

function createGalacticCircleGeometry(radius: number, segments = 160): THREE.BufferGeometry {
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i < segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    pts.push(new THREE.Vector3(Math.cos(a) * radius, 0, Math.sin(a) * radius));
  }
  return new THREE.BufferGeometry().setFromPoints(pts);
}

/**
 * Creates a smooth Gaussian stellar PSF ShaderMaterial for galactic star populations.
 */
function createGalacticStarShaderMaterial(baseOpacity = 0.94): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uOpacity: { value: baseOpacity },
      uTime: { value: 0 },
    },
    vertexShader: /* glsl */ `
      attribute vec3 aColor;
      attribute float aSize;
      attribute float aBright;
      uniform float uTime;
      varying vec3 vColor;
      varying float vBright;

      void main() {
        vColor = aColor;
        float twinkle = 0.91 + 0.09 * sin(uTime * 1.45 + position.x * 0.63 + position.z * 0.77);
        vBright = aBright * twinkle;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        float dist = max(8.0, -mvPos.z);
        gl_PointSize = clamp(aSize * (185.0 / dist), 1.35, 16.0);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uOpacity;
      varying vec3 vColor;
      varying float vBright;

      void main() {
        vec2 uv = gl_PointCoord - vec2(0.5);
        float d = length(uv) * 2.0;
        if (d > 1.0) discard;

        float edgeFade = smoothstep(1.0, 0.58, d);
        float core = exp(-d * d * 18.0);
        float halo = exp(-d * 4.2) * 0.44 * edgeFade;
        float lum = (core + halo) * vBright * uOpacity;
        vec3 col = mix(vColor, vec3(1.0), clamp(core * 0.42, 0.0, 0.72));
        gl_FragColor = vec4(col * lum, clamp(lum, 0.0, 1.0));
      }
    `,
  });
}

/**
 * Unlit absorbing dark-brown interstellar dust shader (NormalBlending) that smoothly
 * attenuates/masks light from core & spiral-arm stars behind each filament without hard square edges.
 */
function createDarkDustShaderMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.NormalBlending,
    uniforms: {},
    vertexShader: /* glsl */ `
      attribute vec3 aColor;
      attribute float aSize;
      attribute float aOpacity;
      attribute float aSeed;
      varying vec3 vColor;
      varying float vOpacity;
      varying float vSeed;

      void main() {
        vColor = aColor;
        vOpacity = aOpacity;
        vSeed = aSeed;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        float dist = max(10.0, -mvPos.z);
        gl_PointSize = clamp(aSize * (260.0 / dist), 3.0, 48.0);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vColor;
      varying float vOpacity;
      varying float vSeed;

      float hash2(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
      }
      float vnoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash2(i), hash2(i + vec2(1.0, 0.0)), u.x),
          mix(hash2(i + vec2(0.0, 1.0)), hash2(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }

      void main() {
        vec2 uv = gl_PointCoord - vec2(0.5);
        float d = length(uv) * 2.0;
        if (d > 1.0) discard;

        float angle = atan(uv.y, uv.x) + vSeed * 6.28318;
        float wisp = 0.62 + 0.38 * vnoise(vec2(cos(angle) * 2.2 + vSeed * 11.0, sin(angle) * 2.2 + d * 3.1));
        float radial = pow(clamp(1.0 - d, 0.0, 1.0), 1.65) * smoothstep(1.0, 0.72, d);
        float alpha = radial * wisp * vOpacity;
        gl_FragColor = vec4(vColor, clamp(alpha, 0.0, 0.92));
      }
    `,
  });
}

/**
 * Builds the Milky Way Barred Spiral Galaxy (scale: 1 unit = 500 ly) from
 * three combined astrophotographic particle systems:
 *  1) Dense golden-white central bar & nuclear bulge population (`corePoints`)
 *  2) Four sweeping logarithmic spiral arms + Orion Spur of young bright blue stars (`armPoints` + foreground scatter)
 *  3) Dynamic dark-brown Interstellar Dust Lanes masking light behind them (`darkDustPoints`)
 */
export function createMilkyWayAssembly(): MilkyWayAssembly {
  const root = new THREE.Group();
  root.name = 'milky-way-galaxy';

  let seed = 88421;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  const color = new THREE.Color();
  // Milky Way bar inclination ~27 deg
  const barAngleRad = THREE.MathUtils.degToRad(27);
  const cosBar = Math.cos(barAngleRad);
  const sinBar = Math.sin(barAngleRad);

  // =========================================================================
  // PHOTOMETRIC SBbc BARRED LOGARITHMIC-SPIRAL DISK (1024x1024 continuous glow)
  // Gives the Milky Way authentic unresolved starlight, 4 major spiral arms,
  // 27-deg golden central bar, pink H II regions, and dark trailing dust lanes.
  // =========================================================================
  const diskSize = 512;
  const diskCanvas = document.createElement('canvas');
  diskCanvas.width = diskSize;
  diskCanvas.height = diskSize;
  const dCtx = diskCanvas.getContext('2d');
  if (dCtx) {
    const img = dCtx.createImageData(diskSize, diskSize);
    const d = img.data;
    const half = diskSize * 0.5;
    for (let py = 0; py < diskSize; py++) {
      const ny = (py - half) / half;
      for (let px = 0; px < diskSize; px++) {
        const nx = (px - half) / half;
        const r = Math.hypot(nx, ny);
        const idx = (py * diskSize + px) * 4;
        if (r >= 0.99) continue;

        const theta = Math.atan2(ny, nx);
        const logR = Math.log(Math.max(0.03, r));
        // 4 logarithmic arms (Scutum-Centaurus, Perseus, Sagittarius-Carina, Norma-Outer)
        const sp4 = theta * 4.0 - logR * 13.2 + 0.55;
        const sp2 = theta * 2.0 - logR * 6.6 + 0.55;
        const majorArms = Math.pow(0.5 + 0.5 * Math.cos(sp2), 3.15) * 0.86;
        const minorArms = Math.pow(0.5 + 0.5 * Math.cos(sp4), 3.65) * 0.52;
        const spurs = Math.pow(0.5 + 0.5 * Math.cos(sp4 * 2.0 + r * 11.5), 4.8) * 0.22;

        // Sharp trailing dark molecular dust lanes on the concave inner shock front of each arm
        const dust = Math.pow(0.5 + 0.5 * Math.cos(sp4 + 0.58), 4.4) * Math.exp(-r * 1.72) * 0.68;

        // 27-degree central stellar bar + warm triaxial nuclear bulge
        const bx = nx * cosBar + ny * sinBar;
        const by = -nx * sinBar + ny * cosBar;
        const bar = Math.exp(-(bx * bx) / 0.052 - (by * by) / 0.0078) * 0.96;
        const bulge = Math.exp(-r * r * 17.5) * 1.24;

        const radialEnv = Math.exp(-r * 2.25) * Math.max(0, 1 - Math.pow(r, 4.0));
        const diskBase = radialEnv * 0.21;
        const armLight = radialEnv * (majorArms + minorArms + spurs) * (1.0 - dust);

        // Distinct magenta-rose H II ionized hydrogen star-forming knots strictly along spiral shock ridges
        const knotWave = 0.5 + 0.5 * Math.sin(nx * 46.0 + ny * 31.0) * Math.cos(ny * 41.0 - nx * 27.0);
        const hii = Math.max(0, majorArms + minorArms - 0.44) * Math.pow(knotWave, 5.2) * radialEnv * 1.95;

        const coreWeight = Math.min(1, bulge + bar * 0.88);
        // Blend warm golden-ivory bulge/bar with young sapphire-white OB spiral arms and rose-magenta H II knots
        const cr = coreWeight * 1.0 + armLight * 0.58 + diskBase * 0.74 + hii * 1.0;
        const cg = coreWeight * 0.85 + armLight * 0.77 + diskBase * 0.70 + hii * 0.32;
        const cb = coreWeight * 0.54 + armLight * 1.0 + diskBase * 0.82 + hii * 0.66;

        const alpha = Math.min(0.9, (coreWeight * 0.82 + armLight * 0.74 + diskBase * 0.28 + hii * 0.48) * (1.0 - dust * 0.52));
        d[idx] = Math.min(255, Math.round(cr * 255));
        d[idx + 1] = Math.min(255, Math.round(cg * 255));
        d[idx + 2] = Math.min(255, Math.round(cb * 255));
        d[idx + 3] = Math.min(255, Math.round(alpha * 255));
      }
    }
    dCtx.putImageData(img, 0, 0);
  }
  const diskTex = new THREE.CanvasTexture(diskCanvas);
  diskTex.colorSpace = THREE.SRGBColorSpace;
  diskTex.needsUpdate = true;

  const spiralDiskMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(224, 224),
    new THREE.MeshBasicMaterial({
      map: diskTex,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    })
  );
  spiralDiskMesh.name = 'milky-way-photometric-disk';
  spiralDiskMesh.rotation.x = -Math.PI / 2;
  spiralDiskMesh.position.y = -0.18;
  spiralDiskMesh.renderOrder = -1;
  root.add(spiralDiskMesh);

  // =========================================================================
  // PARTICLE SYSTEM 1: DENSE GOLDEN-WHITE CENTRAL BAR & BULGE (5,600 stars)
  // =========================================================================
  const coreCount = 5600;
  const corePos = new Float32Array(coreCount * 3);
  const coreCol = new Float32Array(coreCount * 3);
  const coreSize = new Float32Array(coreCount);
  const coreBright = new Float32Array(coreCount);

  for (let i = 0; i < coreCount; i++) {
    const isNuclearBulge = i < 2000;
    let x = 0;
    let y = 0;
    let z = 0;

    if (isNuclearBulge) {
      // Dense golden-white spheroidal nuclear bulge concentrating strongly toward Sgr A*
      const r = Math.pow(rand(), 1.85) * 11.5;
      const a = rand() * Math.PI * 2;
      const cosPhi = 2 * rand() - 1;
      const sinPhi = Math.sqrt(Math.max(0, 1 - cosPhi * cosPhi));
      x = r * sinPhi * Math.cos(a);
      z = r * sinPhi * Math.sin(a);
      y = r * cosPhi * 0.42;
    } else {
      // Elongated 27-deg Galactic Bar spanning ~27,000 ly (±27 units)
      const u = (rand() + rand() - 1) * 19.5;
      const v = (rand() + rand() - 1) * (5.6 * (0.45 + 0.55 * (1 - Math.abs(u) / 21)));
      x = u * cosBar - v * sinBar;
      z = u * sinBar + v * cosBar;
      const rPlane = Math.hypot(x, z);
      y = (rand() + rand() - 1) * (3.1 * Math.exp(-rPlane / 16));
    }

    corePos[i * 3] = x;
    corePos[i * 3 + 1] = y;
    corePos[i * 3 + 2] = z;

    const radialDist = Math.hypot(x, z);
    const coreProximity = Math.exp(-radialDist / 11.0);
    // Hot brilliant golden-white core -> warm cream-gold outer bar
    const lum = 0.52 + coreProximity * 0.48 + rand() * 0.22;
    color.setRGB(
      1.0,
      0.84 + coreProximity * 0.13 - rand() * 0.06,
      0.54 + coreProximity * 0.36 - rand() * 0.08
    );
    coreCol[i * 3] = color.r;
    coreCol[i * 3 + 1] = color.g;
    coreCol[i * 3 + 2] = color.b;
    coreSize[i] = 1.45 + Math.pow(rand(), 2.2) * 2.4 + coreProximity * 0.85;
    coreBright[i] = Math.min(1.2, lum);
  }

  const coreGeo = new THREE.BufferGeometry();
  coreGeo.setAttribute('position', new THREE.BufferAttribute(corePos, 3));
  coreGeo.setAttribute('aColor', new THREE.BufferAttribute(coreCol, 3));
  coreGeo.setAttribute('aSize', new THREE.BufferAttribute(coreSize, 1));
  coreGeo.setAttribute('aBright', new THREE.BufferAttribute(coreBright, 1));
  const corePoints = new THREE.Points(coreGeo, createGalacticStarShaderMaterial(0.86));
  corePoints.name = 'milky-way-core-bulge';
  corePoints.frustumCulled = false;
  corePoints.renderOrder = 0;
  root.add(corePoints);

  // =========================================================================
  // PARTICLE SYSTEM 2: FOUR LOGARITHMIC SPIRAL ARMS (Young Bright Blue Stars)
  //   Split cleanly across background/disk (`renderOrder: 0`, 10,800 stars)
  //   and foreground above/below dust midplane (`renderOrder: 3`, 1,600 stars)
  // =========================================================================
  function buildSpiralArmPoints(count: number, renderOrder: number, isForeground: boolean): THREE.Points {
    const pos = new Float32Array(count * 3);
    const col = new Float32Array(count * 3);
    const sz = new Float32Array(count);
    const br = new Float32Array(count);

    for (let i = 0; i < count; i++) {
      let x = 0;
      let y = 0;
      let z = 0;
      const isSpur = i > count * 0.91;

      if (!isSpur) {
        const armIndex = i % 4;
        const t = Math.pow(rand(), 0.88);
        const pt = sampleLogSpiralPoint(armIndex, 4, t, 0.22);
        // Tight young O/B ridge along spine + broader disk star dispersion
        const ridge = rand() < 0.62 ? 1.55 + t * 3.8 : 2.8 + t * 7.8;
        x = pt.x + (rand() + rand() - 1) * ridge;
        z = pt.z + (rand() + rand() - 1) * ridge;
        y = (rand() + rand() - 1) * (isForeground ? 1.45 - t * 0.45 : 1.05 - t * 0.5);
        if (isForeground) {
          // Bias foreground scatter slightly off exact midplane so stars shine cleanly over dust silhouettes
          y += (y >= 0 ? 0.35 : -0.35);
        }
      } else {
        // Orion-Cygnus Local Spur around Solar galactocentric radius (~53.34 units)
        const spurT = rand();
        const angle = 0.22 + spurT * 0.92;
        const r = 47.5 + spurT * 11.2 + (rand() - 0.5) * 3.2;
        x = r * Math.cos(angle);
        z = r * Math.sin(angle);
        y = (rand() - 0.5) * 1.1;
      }

      pos[i * 3] = x;
      pos[i * 3 + 1] = y;
      pos[i * 3 + 2] = z;

      const roll = rand();
      const lum = 0.58 + rand() * 0.46;
      if (roll > 0.95) {
        // Restrained H-alpha star-forming emission knot (rose-crimson)
        color.setRGB(0.95, 0.42, 0.54);
      } else if (roll > 0.38) {
        // Young hot bright O/B spiral-arm stars (sapphire-blue to icy blue-white)
        const blueMix = (roll - 0.38) / 0.57;
        color.setRGB(0.56 + blueMix * 0.28, 0.78 + blueMix * 0.16, 1.0);
      } else if (roll > 0.14) {
        // Crisp white A/F stars
        color.setRGB(0.92, 0.95, 1.0);
      } else {
        // Scattered disk G/K stars
        color.setRGB(0.98, 0.88, 0.70);
      }

      col[i * 3] = color.r;
      col[i * 3 + 1] = color.g;
      col[i * 3 + 2] = color.b;
      sz[i] = roll > 0.88 ? 2.6 + rand() * 2.2 : 1.3 + Math.pow(rand(), 1.8) * 1.9;
      br[i] = lum;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aColor', new THREE.BufferAttribute(col, 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(sz, 1));
    geo.setAttribute('aBright', new THREE.BufferAttribute(br, 1));

    const pts = new THREE.Points(geo, createGalacticStarShaderMaterial(0.94));
    pts.frustumCulled = false;
    pts.renderOrder = renderOrder;
    return pts;
  }

  const armPoints = buildSpiralArmPoints(11_400, 0, false);
  armPoints.name = 'milky-way-spiral-arms';
  root.add(armPoints);

  const armForegroundPoints = buildSpiralArmPoints(1_800, 3, true);
  armForegroundPoints.name = 'milky-way-spiral-foreground';
  root.add(armForegroundPoints);

  // PARTICLE SYSTEM 2B: IONIZED H-II STAR-FORMING NEBULAR KNOTS (magenta-rose glowing clusters along arm ridges)
  const hiiCount = 420;
  const hiiPos = new Float32Array(hiiCount * 3);
  const hiiCol = new Float32Array(hiiCount * 3);
  const hiiSize = new Float32Array(hiiCount);
  const hiiBright = new Float32Array(hiiCount);
  for (let i = 0; i < hiiCount; i++) {
    const isOrionKnot = i > hiiCount * 0.88;
    let x = 0, y = 0, z = 0;
    if (!isOrionKnot) {
      const armIdx = i % 4;
      const t = 0.14 + Math.pow(rand(), 0.92) * 0.74;
      const pt = sampleLogSpiralPoint(armIdx, 4, t, 0.22);
      const spread = 1.0 + t * 2.2;
      x = pt.x + (rand() + rand() - 1) * spread;
      z = pt.z + (rand() + rand() - 1) * spread;
      y = (rand() - 0.5) * 0.55;
    } else {
      const st = rand();
      const ang = 0.25 + st * 0.85;
      const r = 48.0 + st * 10.5 + (rand() - 0.5) * 2.2;
      x = r * Math.cos(ang);
      z = r * Math.sin(ang);
      y = (rand() - 0.5) * 0.5;
    }
    hiiPos[i * 3] = x;
    hiiPos[i * 3 + 1] = y;
    hiiPos[i * 3 + 2] = z;
    // Subtle H-alpha warm rose-crimson emission tint embedded in spiral dust ridges
    const pinkMix = rand();
    hiiCol[i * 3] = 0.88;
    hiiCol[i * 3 + 1] = 0.42 + pinkMix * 0.20;
    hiiCol[i * 3 + 2] = 0.56 + pinkMix * 0.18;
    hiiSize[i] = 3.2 + Math.pow(rand(), 2.0) * 4.4;
    hiiBright[i] = 0.12 + rand() * 0.16;
  }
  const hiiGeo = new THREE.BufferGeometry();
  hiiGeo.setAttribute('position', new THREE.BufferAttribute(hiiPos, 3));
  hiiGeo.setAttribute('aColor', new THREE.BufferAttribute(hiiCol, 3));
  hiiGeo.setAttribute('aSize', new THREE.BufferAttribute(hiiSize, 1));
  hiiGeo.setAttribute('aBright', new THREE.BufferAttribute(hiiBright, 1));
  const hiiPoints = new THREE.Points(hiiGeo, createGalacticStarShaderMaterial(0.46));
  hiiPoints.name = 'milky-way-hii-knots';
  hiiPoints.frustumCulled = false;
  hiiPoints.renderOrder = 1;
  root.add(hiiPoints);

  // =========================================================================
  // PARTICLE SYSTEM 3: DYNAMIC DARK INTERSTELLAR DUST LANES (3,200 unlit dark-brown clusters)
  //   `renderOrder: 2` with NormalBlending genuinely absorbs & masks light from
  //   the golden-white core & background spiral arm stars sitting behind them.
  // =========================================================================
  const darkDustCount = 3200;
  const darkPos = new Float32Array(darkDustCount * 3);
  const darkCol = new Float32Array(darkDustCount * 3);
  const darkSize = new Float32Array(darkDustCount);
  const darkAlpha = new Float32Array(darkDustCount);
  const darkSeed = new Float32Array(darkDustCount);

  for (let i = 0; i < darkDustCount; i++) {
    let x = 0;
    let y = 0;
    let z = 0;
    let baseOp = 0.72;
    let ptSize = 5.4;

    if (i < 550) {
      // Barred dust channels sweeping inward along leading bar edges
      const side = i % 2 === 0 ? 1 : -1;
      const u = (rand() * 0.92 + 0.08) * 23.0 * side;
      const v = side * 2.1 + (rand() - 0.5) * 3.4;
      x = u * cosBar - v * sinBar;
      z = u * sinBar + v * cosBar;
      y = (rand() - 0.5) * 0.65;
      baseOp = 0.64 + rand() * 0.24;
      ptSize = 4.6 + rand() * 3.2;
    } else {
      // Dense dust lanes hugging the inner concave shock front of all 4 logarithmic arms
      const armIndex = i % 4;
      const t = 0.04 + Math.pow(rand(), 0.88) * 0.92;
      const pt = sampleLogSpiralPoint(armIndex, 4, t, 0.22);
      const rLen = Math.hypot(pt.x, pt.z) || 1;
      const inwardShift = 1.6 + t * 2.8;
      const rFactor = Math.max(0.18, (rLen - inwardShift) / rLen);
      const jitter = 1.15 + t * 2.4;
      x = pt.x * rFactor + (rand() - 0.5) * jitter;
      z = pt.z * rFactor + (rand() - 0.5) * jitter;
      y = (rand() - 0.5) * 0.48;
      baseOp = (0.58 + rand() * 0.28) * (1.0 - t * 0.28);
      ptSize = 4.2 + t * 5.2 + rand() * 2.6;
    }

    darkPos[i * 3] = x;
    darkPos[i * 3 + 1] = y;
    darkPos[i * 3 + 2] = z;

    // Deep unlit dark-brown/charcoal absorbing interstellar dust (#0e0603 .. #1e0f08)
    const shade = 0.56 + rand() * 0.56;
    darkCol[i * 3] = 0.068 * shade;
    darkCol[i * 3 + 1] = 0.032 * shade;
    darkCol[i * 3 + 2] = 0.018 * shade;
    darkSize[i] = ptSize * 1.1;
    darkAlpha[i] = Math.min(0.92, baseOp * 1.14);
    darkSeed[i] = rand();
  }

  const darkDustGeo = new THREE.BufferGeometry();
  darkDustGeo.setAttribute('position', new THREE.BufferAttribute(darkPos, 3));
  darkDustGeo.setAttribute('aColor', new THREE.BufferAttribute(darkCol, 3));
  darkDustGeo.setAttribute('aSize', new THREE.BufferAttribute(darkSize, 1));
  darkDustGeo.setAttribute('aOpacity', new THREE.BufferAttribute(darkAlpha, 1));
  darkDustGeo.setAttribute('aSeed', new THREE.BufferAttribute(darkSeed, 1));

  const darkDustPoints = new THREE.Points(darkDustGeo, createDarkDustShaderMaterial());
  darkDustPoints.name = 'milky-way-dark-dust-lanes';
  darkDustPoints.frustumCulled = false;
  darkDustPoints.renderOrder = 2;
  root.add(darkDustPoints);

  // =========================================================================
  // 3. SAGITTARIUS A* SUPERMASSIVE BLACK HOLE CORE (Relativistic Raymarcher)
  //    Integrates curved Schwarzschild null geodesics around R_h = 0.92 with
  //    EHT-calibrated golden-amber synchrotron emission, primary/secondary
  //    lensed arches, photon sphere ring, and relativistic Doppler beaming.
  // =========================================================================
  const sgrCoreGroup = new THREE.Group();
  const sgrEventHorizon = new THREE.Mesh(
    new THREE.SphereGeometry(0.88, 28, 28),
    new THREE.MeshBasicMaterial({ color: 0x000000 })
  );
  sgrEventHorizon.renderOrder = 3;
  sgrCoreGroup.add(sgrEventHorizon);

  const sgrAccretionMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.NormalBlending,
    side: THREE.BackSide,
    uniforms: {
      uTime: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      varying vec3 vWorldPos;

      float hash21(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }

      float noise2(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
          mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }

      vec4 sampleSgrDisk(vec3 pt, vec3 camPos, float t) {
        float r = length(pt.xz);
        const float rIn = 1.48;
        const float rOut = 6.8;
        if (r < rIn || r > rOut) return vec4(0.0);
        float u = (r - rIn) / (rOut - rIn);
        float ang = atan(pt.z, pt.x);
        float omega = 1.65 / pow(max(0.22, u + 0.16), 1.35);
        float sheared = ang - t * omega * 0.45;
        vec2 uvA = vec2(cos(sheared) * (1.8 + r * 0.55), sin(sheared) * (1.8 + r * 0.55));
        float turb = noise2(uvA * 1.15 + vec2(r * 0.7, -t * 0.18)) * 0.65
                   + noise2(uvA * 2.45 - vec2(t * 0.24, r * 1.2)) * 0.35;
        float spiral = 0.62 + 0.38 * sin(sheared * 2.0 + r * 2.6 - turb * 2.2);
        float env = smoothstep(rIn, rIn + 0.42, r) * pow(1.0 - u, 1.65);

        // Relativistic Doppler beaming: approaching side brighter & hotter
        vec3 tanVel = normalize(vec3(-pt.z, 0.0, pt.x));
        vec3 toCam = normalize(camPos - pt);
        float beta = 0.46 * (1.0 - u * 0.62);
        float gamma = inversesqrt(max(0.18, 1.0 - beta * beta));
        float D = 1.0 / (gamma * (1.0 - beta * clamp(dot(tanVel, toCam), -1.0, 1.0)));
        float beam = clamp(pow(D, 2.85), 0.24, 3.6);

        // EHT 2022 Sgr A* calibrated synchrotron palette (white-gold inner -> amber -> deep ember)
        vec3 innerCol = vec3(1.0, 0.96, 0.84);
        vec3 midCol = vec3(1.0, 0.68, 0.24);
        vec3 outerCol = vec3(0.76, 0.24, 0.06);
        vec3 col = mix(innerCol, midCol, smoothstep(0.0, 0.38, u));
        col = mix(col, outerCol, smoothstep(0.35, 1.0, u));
        col = mix(col, vec3(1.0, 0.98, 0.92), clamp((D - 1.0) * 0.55, 0.0, 0.45));

        float a = env * spiral * (0.48 + 0.52 * turb) * (0.45 + 0.55 * beam) * 0.88;
        return vec4(col * (0.72 + 0.42 * beam), clamp(a, 0.0, 0.95));
      }

      void main() {
        const float R_BOUND = 7.4;
        const float R_HORIZON = 0.92;
        const float R_PHOTON = 1.38;

        vec3 ro = cameraPosition;
        vec3 rd = normalize(vWorldPos - cameraPosition);

        float b = dot(ro, rd);
        float c = dot(ro, ro) - R_BOUND * R_BOUND;
        float disc = b * b - c;
        if (disc <= 0.0) discard;

        float sq = sqrt(disc);
        float t0 = max(0.0, -b - sq);
        vec3 pos = ro + rd * t0;
        vec3 vel = rd;

        vec3 accum = vec3(0.0);
        float trans = 1.0;
        float minR = length(pos);
        bool captured = false;

        for (int i = 0; i < 34; i++) {
          float r = length(pos);
          minR = min(minR, r);
          if (r < R_HORIZON) {
            captured = true;
            break;
          }
          if (r > R_BOUND + 0.25 && dot(pos, vel) > 0.0) break;
          if (trans < 0.03) break;

          float hStep = clamp(0.24 * (r - 0.72), 0.075, 0.78);
          vec3 L = cross(pos, vel);
          float L2 = dot(L, L);
          // Schwarzschild null geodesic acceleration (3/2 * Rs * L^2 / r^5)
          vec3 acc = -1.38 * L2 * pos / pow(max(r, 0.5), 5.0);
          vec3 nextVel = normalize(vel + acc * hStep);
          vec3 nextPos = pos + nextVel * hStep;

          // Equatorial disk plane crossing check (y = 0)
          if (pos.y * nextPos.y <= 0.0 && abs(nextPos.y - pos.y) > 1e-5) {
            float frac = clamp(-pos.y / (nextPos.y - pos.y), 0.0, 1.0);
            vec3 hit = mix(pos, nextPos, frac);
            vec4 dSample = sampleSgrDisk(hit, ro, uTime);
            accum += dSample.rgb * dSample.a * trans;
            trans *= (1.0 - dSample.a * 0.82);
          }

          pos = nextPos;
          vel = nextVel;
        }

        // Razor-sharp photon sphere Einstein ring glow
        float photonRing = exp(-pow((minR - R_PHOTON) * 7.8, 2.0)) * (captured ? 0.45 : 0.92);
        accum += vec3(1.0, 0.88, 0.58) * photonRing * trans;

        float alpha = captured ? 1.0 : clamp(1.0 - trans + photonRing * 0.65, 0.0, 1.0);
        if (alpha < 0.015) discard;
        gl_FragColor = vec4(accum, alpha);
      }
    `,
  });
  const sgrBoundGeo = new THREE.SphereGeometry(7.4, 36, 28);
  const sgrAccretionDisk = new THREE.Mesh(sgrBoundGeo, sgrAccretionMat);
  sgrAccretionDisk.name = 'sgr-a-raymarched-core';
  sgrAccretionDisk.renderOrder = 4;
  sgrCoreGroup.add(sgrAccretionDisk);

  const sgrAHitProxy = new THREE.Mesh(
    new THREE.SphereGeometry(5.5, 14, 14),
    new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, colorWrite: false })
  );
  sgrAHitProxy.userData.bodyId = 'sagittarius-a' as CelestialBodyId;
  sgrCoreGroup.add(sgrAHitProxy);
  root.add(sgrCoreGroup);

  // =========================================================================
  // 4. SOLAR GALACTIC ORBIT CIRCLE & MIDPLANE GRID
  // =========================================================================
  const sunOrbitRadius = lyToGalacticScene(GALACTIC_CONSTANTS.galactocentricRadiusLy);
  const galacticOrbitRing = new THREE.LineLoop(
    createGalacticCircleGeometry(sunOrbitRadius, 220),
    new THREE.LineBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.14,
      depthWrite: false,
    })
  );
  root.add(galacticOrbitRing);

  [20_000, 40_000, 52_000].forEach((ly) => {
    const gridRing = new THREE.LineLoop(
      createGalacticCircleGeometry(lyToGalacticScene(ly), 160),
      new THREE.LineBasicMaterial({
        color: 0x64748b,
        transparent: true,
        opacity: 0.05,
        depthWrite: false,
      })
    );
    gridRing.position.y = -0.15;
    root.add(gridRing);
  });

  // 5. Live Dynamic Gradient Trailing Galactic Trajectory Line
  const trailPositions = new Float32Array(TRAIL_SEGMENTS * 3);
  const trailColors = new Float32Array(TRAIL_SEGMENTS * 3);
  for (let i = 0; i < TRAIL_SEGMENTS; i++) {
    const frac = i / (TRAIL_SEGMENTS - 1);
    trailColors[i * 3] = 0.08 + frac * 0.22;
    trailColors[i * 3 + 1] = 0.25 + frac * 0.65;
    trailColors[i * 3 + 2] = 0.45 + frac * 0.55;
  }
  const trailGeo = new THREE.BufferGeometry();
  trailGeo.setAttribute('position', new THREE.BufferAttribute(trailPositions, 3));
  trailGeo.setAttribute('color', new THREE.BufferAttribute(trailColors, 3));
  const trailLine = new THREE.Line(
    trailGeo,
    new THREE.LineBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.96,
    })
  );
  trailLine.frustumCulled = false;
  root.add(trailLine);

  // 6. Moving Solar System Marker
  const solarSystemMarker = new THREE.Group();
  const sunBeacon = new THREE.Mesh(
    new THREE.SphereGeometry(0.95, 20, 20),
    new THREE.MeshBasicMaterial({ color: 0xfde047 })
  );
  solarSystemMarker.add(sunBeacon);

  const locatorRing = new THREE.LineLoop(
    createGalacticCircleGeometry(3.8, 48),
    new THREE.LineBasicMaterial({ color: 0xf59e0b, transparent: true, opacity: 0.55, depthWrite: false })
  );
  solarSystemMarker.add(locatorRing);

  const miniPlanetsGroup = new THREE.Group();
  miniPlanetsGroup.rotation.z = THREE.MathUtils.degToRad(GALACTIC_CONSTANTS.eclipticToGalacticTiltDeg);

  const miniOrbitRing = new THREE.LineLoop(
    createGalacticCircleGeometry(2.8, 48),
    new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.42, depthWrite: false })
  );
  miniPlanetsGroup.add(miniOrbitRing);

  const miniColors = [0x94a3b8, 0xfbbf24, 0x38bdf8, 0xf97316, 0xfb923c, 0xeab308];
  miniColors.forEach((col, idx) => {
    const r = 1.2 + idx * 0.34;
    const dot = new THREE.Mesh(
      new THREE.SphereGeometry(idx >= 4 ? 0.16 : 0.11, 8, 8),
      new THREE.MeshBasicMaterial({ color: col })
    );
    dot.userData.miniR = r;
    dot.userData.miniSpeed = 2.6 / Math.pow(r, 1.3);
    dot.userData.miniOffset = idx * 1.1;
    miniPlanetsGroup.add(dot);
  });
  solarSystemMarker.add(miniPlanetsGroup);

  const apexArrow = new THREE.ArrowHelper(
    new THREE.Vector3(0, 0, 1),
    new THREE.Vector3(0, 0, 0),
    11.0,
    0x38bdf8,
    2.4,
    1.2
  );
  solarSystemMarker.add(apexArrow);

  // =========================================================================
  // ORION-CYGNUS SPUR EXACT ENTRY / EXIT PORTAL GATE (8.178 kpc / 26,670 ly)
  // =========================================================================
  const portalGateGroup = new THREE.Group();
  portalGateGroup.name = 'orion-spur-portal-gate';

  const portalOuterMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.72,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const portalOuterRing = new THREE.Mesh(
    new THREE.TorusGeometry(6.4, 0.11, 10, 64),
    portalOuterMat
  );
  portalOuterRing.rotation.x = Math.PI / 2;
  portalGateGroup.add(portalOuterRing);

  const portalInnerMat = new THREE.MeshBasicMaterial({
    color: 0xfbbf24,
    transparent: true,
    opacity: 0.65,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const portalInnerRing = new THREE.Mesh(
    new THREE.TorusGeometry(5.1, 0.075, 8, 48),
    portalInnerMat
  );
  portalInnerRing.rotation.x = Math.PI / 2;
  portalGateGroup.add(portalInnerRing);

  // 4 glowing diamond chevron brackets pointing inward to exact Sol coordinates
  const chevronGeo = new THREE.ConeGeometry(0.46, 1.35, 4);
  chevronGeo.rotateX(Math.PI / 2);
  const chevronMat = new THREE.MeshBasicMaterial({
    color: 0xbae6fd,
    transparent: true,
    opacity: 0.9,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  for (let i = 0; i < 4; i++) {
    const angle = (i * Math.PI) / 2;
    const chev = new THREE.Mesh(chevronGeo, chevronMat);
    chev.position.set(Math.cos(angle) * 7.6, 0, Math.sin(angle) * 7.6);
    chev.lookAt(0, 0, 0);
    portalGateGroup.add(chev);
  }

  // Vertical galactic-plane beacon spire so pilots spot the exact gate from anywhere
  const spireGeo = new THREE.CylinderGeometry(0.055, 0.055, 24, 8, 1, true);
  const spireMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.34,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const spire = new THREE.Mesh(spireGeo, spireMat);
  portalGateGroup.add(spire);

  // Polar marker diamonds above & below galactic plane
  const capGeo = new THREE.OctahedronGeometry(0.45, 0);
  const topCap = new THREE.Mesh(capGeo, chevronMat);
  topCap.position.y = 12.2;
  portalGateGroup.add(topCap);
  const botCap = new THREE.Mesh(capGeo, chevronMat);
  botCap.position.y = -12.2;
  portalGateGroup.add(botCap);

  solarSystemMarker.add(portalGateGroup);

  const solarHitProxy = new THREE.Mesh(
    new THREE.SphereGeometry(4.5, 14, 14),
    new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, colorWrite: false })
  );
  solarHitProxy.userData.bodyId = 'solar-galactic' as CelestialBodyId;
  solarSystemMarker.add(solarHitProxy);

  root.add(solarSystemMarker);

  const pPerseus = sampleLogSpiralPoint(0, 4, 0.62, 0.22);
  const pSag = sampleLogSpiralPoint(2, 4, 0.45, 0.22);
  const armLabelAnchors = [
    { name: 'Sagittarius A* (Core)', position: new THREE.Vector3(0, 2.2, 0) },
    { name: 'Perseus Arm', position: new THREE.Vector3(pPerseus.x, 1.8, pPerseus.z) },
    { name: 'Sagittarius Arm', position: new THREE.Vector3(pSag.x, 1.8, pSag.z) },
  ];

  const _tangent = new THREE.Vector3();

  function updateGalacticMotion(phaseRad: number, elapsedVisual = 0) {
    const st = computeSolarGalacticPosition(phaseRad);
    const sx = lyToGalacticScene(st.xLy);
    const sy = lyToGalacticScene(st.yLy);
    const sz = lyToGalacticScene(st.zLy);

    solarSystemMarker.position.set(sx, sy, sz);
    sgrAccretionMat.uniforms.uTime.value = elapsedVisual;
    sgrCoreGroup.rotation.y = elapsedVisual * 0.35;
    locatorRing.rotation.y = -elapsedVisual * 0.35;
    portalGateGroup.rotation.y = elapsedVisual * 0.42;
    const gatePulse = 0.5 + 0.5 * Math.sin(elapsedVisual * 2.8);
    portalOuterMat.opacity = 0.48 + gatePulse * 0.38;
    portalInnerMat.opacity = 0.42 + (1 - gatePulse) * 0.34;
    const gateScale = 1 + gatePulse * 0.06;
    portalOuterRing.scale.set(gateScale, gateScale, 1);
    spireMat.opacity = 0.22 + gatePulse * 0.2;

    (corePoints.material as THREE.ShaderMaterial).uniforms.uTime.value = elapsedVisual;
    (armPoints.material as THREE.ShaderMaterial).uniforms.uTime.value = elapsedVisual;
    (armForegroundPoints.material as THREE.ShaderMaterial).uniforms.uTime.value = elapsedVisual;
    (hiiPoints.material as THREE.ShaderMaterial).uniforms.uTime.value = elapsedVisual;
    corePoints.rotation.y = elapsedVisual * 0.015;
    armPoints.rotation.y = elapsedVisual * 0.008;
    armForegroundPoints.rotation.y = elapsedVisual * 0.008;
    hiiPoints.rotation.y = elapsedVisual * 0.008;
    darkDustPoints.rotation.y = elapsedVisual * 0.008;
    spiralDiskMesh.rotation.z = -elapsedVisual * 0.008;

    _tangent.set(-Math.sin(phaseRad), 0, Math.cos(phaseRad)).normalize();
    apexArrow.setDirection(_tangent);

    const arcSpan = 1.15;
    for (let i = 0; i < TRAIL_SEGMENTS; i++) {
      const frac = i / (TRAIL_SEGMENTS - 1);
      const pPhase = phaseRad - (1 - frac) * arcSpan;
      const pSt = computeSolarGalacticPosition(pPhase);
      trailPositions[i * 3] = lyToGalacticScene(pSt.xLy);
      trailPositions[i * 3 + 1] = lyToGalacticScene(pSt.yLy);
      trailPositions[i * 3 + 2] = lyToGalacticScene(pSt.zLy);
    }
    trailGeo.attributes.position.needsUpdate = true;

    const t = phaseRad * 40;
    miniPlanetsGroup.children.forEach((child) => {
      if (child.userData.miniR !== undefined) {
        const mr = child.userData.miniR as number;
        const ms = child.userData.miniSpeed as number;
        const mo = child.userData.miniOffset as number;
        const a = t * ms + mo;
        child.position.set(Math.cos(a) * mr, 0, -Math.sin(a) * mr);
      }
    });
  }

  updateGalacticMotion(0.65, 0);

  return {
    root,
    solarSystemMarker,
    miniPlanetsGroup,
    trailLine,
    trailPositions,
    trailCount: TRAIL_SEGMENTS,
    apexArrow,
    sgrCoreGroup,
    sgrAHitProxy,
    solarHitProxy,
    armLabelAnchors,
    updateGalacticMotion,
  };
}
