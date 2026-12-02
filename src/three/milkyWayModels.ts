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

  const armPoints = buildSpiralArmPoints(10_800, 0, false);
  armPoints.name = 'milky-way-spiral-arms';
  root.add(armPoints);

  const armForegroundPoints = buildSpiralArmPoints(1_600, 3, true);
  armForegroundPoints.name = 'milky-way-spiral-foreground';
  root.add(armForegroundPoints);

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

    // Deep unlit dark-brown absorbing interstellar dust (#120804 .. #221109)
    const shade = 0.65 + rand() * 0.65;
    darkCol[i * 3] = 0.075 * shade;
    darkCol[i * 3 + 1] = 0.036 * shade;
    darkCol[i * 3 + 2] = 0.020 * shade;
    darkSize[i] = ptSize;
    darkAlpha[i] = baseOp;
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
  // 3. SAGITTARIUS A* SUPERMASSIVE BLACK HOLE CORE (Doppler Disk + Photon Ring)
  // =========================================================================
  const sgrCoreGroup = new THREE.Group();
  const sgrEventHorizon = new THREE.Mesh(
    new THREE.SphereGeometry(0.95, 32, 32),
    new THREE.MeshBasicMaterial({ color: 0x000000 })
  );
  sgrEventHorizon.renderOrder = 4;
  sgrCoreGroup.add(sgrEventHorizon);

  const sgrAccretionMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
    },
    vertexShader: `
      varying vec3 vLocalPos;
      void main() {
        vLocalPos = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      varying vec3 vLocalPos;
      void main() {
        float r = length(vLocalPos.xz);
        if (r < 1.15 || r > 6.4) discard;
        float t = clamp((r - 1.15) / 5.25, 0.0, 1.0);
        float ang = atan(vLocalPos.z, vLocalPos.x) - uTime * (1.8 / pow(max(0.2, t + 0.15), 1.3));
        float spiral = 0.65 + 0.35 * sin(ang * 3.0 + r * 2.4);
        float photonRing = exp(-abs(r - 1.48) * 4.2);
        float diskEnv = smoothstep(1.15, 1.55, r) * pow(1.0 - t, 1.45);
        vec3 col = mix(vec3(1.0, 0.94, 0.76), vec3(0.96, 0.56, 0.14), smoothstep(0.05, 0.65, t));
        float alpha = (photonRing * 0.92 + diskEnv * spiral * 0.65);
        gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.9));
      }
    `,
  });
  const sgrDiskGeo = new THREE.RingGeometry(1.15, 6.4, 96, 16);
  sgrDiskGeo.rotateX(-Math.PI / 2);
  const sgrAccretionDisk = new THREE.Mesh(sgrDiskGeo, sgrAccretionMat);
  sgrAccretionDisk.renderOrder = 3;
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

    (corePoints.material as THREE.ShaderMaterial).uniforms.uTime.value = elapsedVisual;
    (armPoints.material as THREE.ShaderMaterial).uniforms.uTime.value = elapsedVisual;
    (armForegroundPoints.material as THREE.ShaderMaterial).uniforms.uTime.value = elapsedVisual;
    corePoints.rotation.y = elapsedVisual * 0.014;
    armPoints.rotation.y = elapsedVisual * 0.008;
    armForegroundPoints.rotation.y = elapsedVisual * 0.008;
    darkDustPoints.rotation.y = elapsedVisual * 0.008;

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
