import * as THREE from 'three';
import {
  EXTRAGALACTIC_CATALOG,
  ExtragalacticEntry,
  ExtragalacticTier,
  UNIVERSE_CMB_RADIUS_UNITS,
} from '../astronomy/extragalacticCatalog';
import { GLSL_SIMPLEX_NOISE_3D } from './glslNoise';
import {
  CLUSTER_SWARM_CONFIG,
  CosmicWebSettings,
  DEFAULT_COSMIC_WEB_SETTINGS,
  detectAutoGpuTier,
  getScaledCosmicWebBudget,
  GPU_QUALITY_MULTIPLIERS,
  GpuQualityTier,
  SUPERCLUSTER_FILAMENT_LINKS,
  UNIVERSE_WEB_CMB_CLAMP_RATIO,
  VIRGO_FILAMENT_LINKS,
  VIRGO_THERMAL_HUBS,
} from '../astronomy/cosmicWebConfig';
import {
  ClusterSwarmDescriptor,
  createCosmicWebFlythroughLayer,
  createGalaxyClusterSwarm,
  createLocalGroupDeepFieldBackdrop,
  createLocalGroupTidalStreams,
  createSuperclusterFilamentWeb,
  createUniverseCosmicWeb,
  createVoidBoundaryWisps,
  UpdatableWebLayer,
} from './cosmicWebShaders';
import { createRealGalaxyLayer } from './realGalaxyLayer';

export interface ExtragalacticStageHandles {
  root: THREE.Group;
  localGroupRoot: THREE.Group;
  virgoRoot: THREE.Group;
  superclusterRoot: THREE.Group;
  cosmicWebRoot: THREE.Group;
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
    showRings: boolean,
    pixelRatio?: number,
    webSettings?: CosmicWebSettings,
    reducedMotion?: boolean
  ) => void;
  dispose: () => void;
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
export function createExtragalacticStage(
  isMobile: boolean,
  gpuTier?: GpuQualityTier
): ExtragalacticStageHandles {
  const resolvedTier = gpuTier ?? detectAutoGpuTier(isMobile);
  const budget = getScaledCosmicWebBudget(isMobile, resolvedTier);
  const swarmMult = isMobile
    ? resolvedTier === 'low'
      ? 0.42
      : 0.58
    : GPU_QUALITY_MULTIPLIERS[resolvedTier];
  const scaleSwarm = (n: number) => Math.max(48, Math.round(n * swarmMult));

  const root = new THREE.Group();
  root.name = 'extragalactic-stage-root';
  root.visible = false;

  const localGroupRoot = new THREE.Group();
  localGroupRoot.name = 'tier-localgroup';
  localGroupRoot.visible = false;
  root.add(localGroupRoot);

  const virgoRoot = new THREE.Group();
  virgoRoot.name = 'tier-virgo';
  virgoRoot.visible = false;
  root.add(virgoRoot);

  const superclusterRoot = new THREE.Group();
  superclusterRoot.name = 'tier-supercluster';
  superclusterRoot.visible = false;
  root.add(superclusterRoot);

  const cosmicWebRoot = new THREE.Group();
  cosmicWebRoot.name = 'tier-cosmicweb';
  cosmicWebRoot.visible = false;
  root.add(cosmicWebRoot);

  const universeRoot = new THREE.Group();
  universeRoot.name = 'tier-universe';
  universeRoot.visible = false;
  root.add(universeRoot);

  const disposables: Array<{ dispose: () => void }> = [];
  const interactablesByTier: Record<ExtragalacticTier, THREE.Object3D[]> = {
    localgroup: [],
    virgo: [],
    supercluster: [],
    cosmicweb: [],
    universe: [],
  };
  const nodeById: Record<string, THREE.Object3D> = {};
  const reticleById: Record<string, { line: THREE.LineLoop; mat: THREE.LineBasicMaterial }> = {};
  const rotatingDisks: Array<{ obj: THREE.Object3D; speed: number }> = [];
  const scaleRingsGroups: THREE.Group[] = [];

  // Invisible raycast-only hit sphere (zero visible sphere blobs anywhere in extragalactic tiers)
  const hitSphereGeo = new THREE.SphereGeometry(1, 12, 10);
  const hitMat = new THREE.MeshBasicMaterial({
    transparent: true,
    opacity: 0,
    depthWrite: false,
  });
  disposables.push(hitSphereGeo, hitMat);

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

  // Magellanic Stream HI gas/star ribbon + M31 <-> MW mutual infall tidal bridge
  const lmcEntry = EXTRAGALACTIC_CATALOG.find((e) => e.id === 'lg-lmc');
  const smcEntry = EXTRAGALACTIC_CATALOG.find((e) => e.id === 'lg-smc');
  const lgStreamsLayer =
    mwEntry && m31Entry && lmcEntry && smcEntry
      ? createLocalGroupTidalStreams(
          new THREE.Vector3(mwEntry.pos.x, mwEntry.pos.y, mwEntry.pos.z),
          new THREE.Vector3(m31Entry.pos.x, m31Entry.pos.y, m31Entry.pos.z),
          new THREE.Vector3(lmcEntry.pos.x, lmcEntry.pos.y, lmcEntry.pos.z),
          new THREE.Vector3(smcEntry.pos.x, smcEntry.pos.y, smcEntry.pos.z),
          isMobile
        )
      : null;
  if (lgStreamsLayer) {
    localGroupRoot.add(lgStreamsLayer.group);
    disposables.push({ dispose: () => lgStreamsLayer.dispose() });
  }

  // Hubble Ultra Deep Field-style distant galaxy background so Local Group feels grounded & realistic
  const lgDeepField = createLocalGroupDeepFieldBackdrop(isMobile);
  localGroupRoot.add(lgDeepField.group);
  disposables.push({ dispose: () => lgDeepField.dispose() });

  const lgSwarmDescs: ClusterSwarmDescriptor[] = [];
  for (const entry of EXTRAGALACTIC_CATALOG.filter((e) => e.tier === 'localgroup')) {
    const g = new THREE.Group();
    const cPos = new THREE.Vector3(entry.pos.x, entry.pos.y, entry.pos.z);
    if (entry.kind === 'spiral') {
      const tiltGroup = new THREE.Group();
      if (entry.tilt) tiltGroup.rotation.set(entry.tilt[0], entry.tilt[1], entry.tilt[2]);
      g.add(tiltGroup);

      const isM31 = entry.id === 'lg-andromeda';
      const isM33 = entry.id === 'lg-triangulum';
      const isMW = entry.id === 'lg-milky-way';

      // 1. Primary logarithmic spiral galactic disk (high-res procedural texture)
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

      // 2. 3D particle bulge, stellar thick-disk & globular-cluster halo (zero sphere blobs!)
      lgSwarmDescs.push({
        center: cPos,
        radius: entry.visualRadius * 0.62,
        count: scaleSwarm(CLUSTER_SWARM_CONFIG.particlesPerCluster.localgroupSpiralHalo),
        coreColorHex: '#fff8dc',
        outerColorHex: isM31 ? '#f59e0b' : entry.accentHex,
        flattenY: 0.24,
        swirlSpeed: isM31 ? 0.08 : 0.11,
        tiltEuler: entry.tilt ? [entry.tilt[0], entry.tilt[1], entry.tilt[2]] : undefined,
      });

      // 3. Crisp equatorial optical radius ring (D25 isophote)
      const isoRing = createDistanceRing(entry.visualRadius * 1.02, new THREE.Color(entry.accentHex).getHex(), 0.2, 64);
      tiltGroup.add(isoRing);
      disposables.push(isoRing.geometry, isoRing.material as THREE.Material);
    } else {
      // Dwarf elliptical (dE/dSph) & barred irregular (Irr) animated particle swarms
      const isIrregular =
        entry.id === 'lg-lmc' ||
        entry.id === 'lg-smc' ||
        entry.id === 'lg-ngc6822' ||
        entry.id === 'lg-ic10';
      const isWarmElliptical =
        entry.id === 'lg-m32' || entry.id === 'lg-m110' || entry.id === 'lg-ngc147' || entry.id === 'lg-ngc185';

      lgSwarmDescs.push({
        center: cPos,
        radius: entry.visualRadius * 0.85,
        count: scaleSwarm(CLUSTER_SWARM_CONFIG.particlesPerCluster.localgroupDwarf),
        coreColorHex: isWarmElliptical ? '#fef3c7' : '#e0f2fe',
        outerColorHex: entry.accentHex,
        flattenY: isIrregular ? 0.36 : 0.68,
        swirlSpeed: isIrregular ? 0.13 : 0.09,
        isIrregular,
        tiltEuler: isIrregular ? [0.32, (entry.id.length * 0.9) % Math.PI, -0.24] : undefined,
      });
    }
    registerInteractiveNode(entry, localGroupRoot, g);
  }
  const lgSwarmLayer = createGalaxyClusterSwarm(
    lgSwarmDescs,
    'localgroup-galaxy-swarms',
    190.0,
    isMobile ? 16.0 : 22.0,
    0x10ca1501
  );
  localGroupRoot.add(lgSwarmLayer.group);
  disposables.push({ dispose: () => lgSwarmLayer.dispose() });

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

  // Organic particle-sampled Virgo & Laniakea galaxy filaments + IllustrisTNG thermal ICM hubs
  // Driven declaratively by SUPERCLUSTER_FILAMENT_LINKS in src/astronomy/cosmicWebConfig.ts
  const scEntries = EXTRAGALACTIC_CATALOG.filter((e) => e.tier === 'supercluster');
  const scPosById = new Map<string, THREE.Vector3>();
  for (const e of scEntries) {
    scPosById.set(e.id, new THREE.Vector3(e.pos.x, e.pos.y, e.pos.z));
  }
  const scWebLayer = createSuperclusterFilamentWeb(
    scPosById,
    SUPERCLUSTER_FILAMENT_LINKS,
    isMobile,
    undefined,
    budget.superclusterFilamentParticles
  );
  superclusterRoot.add(scWebLayer.group);
  disposables.push({ dispose: () => scWebLayer.dispose() });

  // GPU-animated swirling micro-galaxy cluster swarms (ZERO solid sphere blobs!)
  const scSwarmDescs: ClusterSwarmDescriptor[] = [];
  for (const entry of scEntries) {
    const g = new THREE.Group();
    const isHome = entry.id === 'sc-local-group';
    const isMajor =
      entry.id === 'sc-virgo' ||
      entry.id === 'sc-great-attractor' ||
      entry.id === 'sc-shapley' ||
      entry.id === 'sc-coma' ||
      entry.id === 'sc-centaurus' ||
      entry.id === 'sc-perseus-pisces';

    scSwarmDescs.push({
      center: new THREE.Vector3(entry.pos.x, entry.pos.y, entry.pos.z),
      radius: entry.visualRadius * (isMajor ? 1.42 : 1.18),
      count: scaleSwarm(
        isMajor
          ? CLUSTER_SWARM_CONFIG.particlesPerCluster.superclusterMajor
          : CLUSTER_SWARM_CONFIG.particlesPerCluster.superclusterMinor
      ),
      coreColorHex: isHome ? '#bae6fd' : '#fff7d6',
      outerColorHex: entry.accentHex,
      flattenY: isHome ? 0.52 : 0.66,
      swirlSpeed: isMajor ? 0.14 : 0.18,
      hasJet: entry.id === 'sc-virgo' || entry.id === 'sc-centaurus-a',
    });

    // Subtle virial radius equatorial indicator ring (toggled with scale rings)
    const vRing = createDistanceRing(
      entry.visualRadius * 1.35,
      new THREE.Color(entry.accentHex).getHex(),
      isHome ? 0.48 : 0.16,
      48
    );
    g.add(vRing);
    disposables.push(vRing.geometry, vRing.material as THREE.Material);

    registerInteractiveNode(entry, superclusterRoot, g);
  }
  const scSwarmLayer = createGalaxyClusterSwarm(
    scSwarmDescs,
    'supercluster-galaxy-swarms',
    245.0,
    isMobile ? 18.0 : 26.0,
    0x20140903
  );
  superclusterRoot.add(scSwarmLayer.group);
  disposables.push({ dispose: () => scSwarmLayer.dispose() });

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

  // Void-sculpted 3D Voronoi/Delaunay Cosmic Web (Millennium + IllustrisTNG GPU shader modes)
  // Strictly hard-clamped inside UNIVERSE_CMB_RADIUS_UNITS * UNIVERSE_WEB_CMB_CLAMP_RATIO
  const bootesEntry = EXTRAGALACTIC_CATALOG.find((e) => e.id === 'uni-bootes-void');
  const uniLandmarks = EXTRAGALACTIC_CATALOG.filter(
    (e) => e.tier === 'universe' && e.kind !== 'void' && e.kind !== 'horizon'
  ).map((e) => ({
    pos: new THREE.Vector3(e.pos.x, e.pos.y, e.pos.z),
    massWeight: e.id === 'uni-hercules-wall' ? 2.1 : e.id === 'uni-sloan-wall' ? 1.9 : 1.65,
  }));
  const uniWebLayer = createUniverseCosmicWeb(
    UNIVERSE_CMB_RADIUS_UNITS,
    uniLandmarks,
    bootesEntry ? new THREE.Vector3(bootesEntry.pos.x, bootesEntry.pos.y, bootesEntry.pos.z) : null,
    bootesEntry ? bootesEntry.visualRadius : 0,
    isMobile,
    resolvedTier
  );
  universeRoot.add(uniWebLayer.group);
  disposables.push({ dispose: () => uniWebLayer.dispose() });

  // Cosmic Microwave Background (CMB) 93 Gly spherical horizon shell
  const cmbGeo = new THREE.SphereGeometry(UNIVERSE_CMB_RADIUS_UNITS, 48, 36);
  const cmbMat = createCmbHorizonMaterial();
  const cmbMesh = new THREE.Mesh(cmbGeo, cmbMat);
  cmbMesh.name = 'cmb-horizon-sphere';
  cmbMesh.renderOrder = -1;
  universeRoot.add(cmbMesh);
  disposables.push(cmbGeo, cmbMat);

  const uniSwarmDescs: ClusterSwarmDescriptor[] = [];
  const uniVoidWisps: UpdatableWebLayer[] = [];

  for (const entry of EXTRAGALACTIC_CATALOG.filter((e) => e.tier === 'universe')) {
    const g = new THREE.Group();
    const cPos = new THREE.Vector3(entry.pos.x, entry.pos.y, entry.pos.z);
    if (entry.kind === 'void') {
      // Truly carved pitch-black Voronoi cavity with delicate boundary rim wisps (zero wireframe or solid sphere!)
      const wisps = createVoidBoundaryWisps(
        cPos,
        entry.visualRadius * 1.06,
        scaleSwarm(320),
        0xb007e5 + entry.id.length * 131
      );
      universeRoot.add(wisps.group);
      uniVoidWisps.push(wisps);
      disposables.push({ dispose: () => wisps.dispose() });
    } else if (entry.kind === 'horizon') {
      // Represented by the CMB horizon sphere above
    } else {
      const isHome = entry.id === 'uni-laniakea';
      const isWall = entry.kind === 'filament' || /wall|lqg/i.test(entry.id);

      if (isWall) {
        // Curved multi-knot Voronoi ridge particle swarm for Great Walls & LQGs (zero TubeGeometry!)
        const span = entry.visualRadius * 1.45;
        const wallCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(-span, -span * 0.18, span * 0.25),
          new THREE.Vector3(-span * 0.35, span * 0.14, -span * 0.12),
          new THREE.Vector3(span * 0.32, -span * 0.08, -span * 0.22),
          new THREE.Vector3(span, span * 0.2, span * 0.18),
        ]);
        uniSwarmDescs.push({
          center: cPos,
          radius: entry.visualRadius,
          count: scaleSwarm(CLUSTER_SWARM_CONFIG.particlesPerCluster.universeWall),
          coreColorHex: '#fff5d1',
          outerColorHex: entry.accentHex,
          ribbonCurve: wallCurve,
        });
      } else {
        uniSwarmDescs.push({
          center: cPos,
          radius: entry.visualRadius * (isHome ? 0.85 : 0.95),
          count: scaleSwarm(CLUSTER_SWARM_CONFIG.particlesPerCluster.universeNode),
          coreColorHex: isHome ? '#e0f2fe' : '#ffeaa0',
          outerColorHex: entry.accentHex,
          flattenY: 0.78,
          swirlSpeed: 0.11,
        });

        if (isHome) {
          const homeRing = createDistanceRing(entry.visualRadius * 1.45, 0x38bdf8, 0.55, 48);
          g.add(homeRing);
          disposables.push(homeRing.geometry, homeRing.material as THREE.Material);
        }
      }
    }
    registerInteractiveNode(entry, universeRoot, g);
  }
  const uniSwarmLayer = createGalaxyClusterSwarm(
    uniSwarmDescs,
    'universe-landmark-swarms',
    310.0,
    isMobile ? 20.0 : 28.0,
    0x9300f00d
  );
  universeRoot.add(uniSwarmLayer.group);
  disposables.push({ dispose: () => uniSwarmLayer.dispose() });

  // Scientifically bounded 3D deep-field galaxy populations with 5 Hubble-sequence morphologies:
  // 0 = Elliptical (E0-E6), 1 = Grand-design spiral (Sa/Sc + H-II knots), 2 = Barred spiral (SBb/SBc),
  // 3 = Edge-on dusty disk (S0/Sb with dark equatorial dust lane), 4 = Irregular blue dwarf (Irr).
  const addDeepFieldGalaxyCloud = (
    parent: THREE.Group,
    count: number,
    minR: number,
    maxR: number,
    baseSizeMin: number,
    baseSizeMax: number,
    seedInit: number,
    filamentBias: boolean
  ) => {
    let s = seedInit >>> 0;
    const rng = () => {
      s |= 0;
      s = (s + 0x6d2b79f5) | 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };

    const pos = new Float32Array(count * 3);
    const size = new Float32Array(count);
    const bright = new Float32Array(count);
    const gal = new Float32Array(count * 4); // angle, axisRatio, morphClass(0..4), tintSeed

    for (let i = 0; i < count; i++) {
      const r = minR + (maxR - minR) * Math.pow(rng(), filamentBias ? 0.62 : 0.72);
      const u = rng() * 2 - 1;
      const phi = rng() * Math.PI * 2;
      const sq = Math.sqrt(Math.max(0, 1 - u * u));
      let x = sq * Math.cos(phi) * r;
      let y = u * r * (filamentBias ? 0.78 : 0.88);
      let z = sq * Math.sin(phi) * r;

      if (filamentBias && rng() < 0.52) {
        // Organic clustering along cosmic-web sheets and filaments
        const wave = Math.sin(x * 0.028) * Math.cos(z * 0.028) * 16;
        y = y * 0.52 + wave;
      }

      // Hard spherical clamp so ZERO galaxies can ever leak past maxR (especially CMB horizon!)
      const finalR = Math.hypot(x, y, z);
      if (finalR > maxR) {
        const shrink = (maxR * (0.94 + 0.05 * rng())) / finalR;
        x *= shrink;
        y *= shrink;
        z *= shrink;
      }

      pos[i * 3] = x;
      pos[i * 3 + 1] = y;
      pos[i * 3 + 2] = z;

      // Realistic observed Hubble-sequence population mix
      const mRoll = rng();
      let morph = 0;
      let axisRatio = 0.65;
      if (mRoll < 0.26) {
        morph = 0; // E0-E6 warm elliptical
        axisRatio = 0.52 + rng() * 0.44;
      } else if (mRoll < 0.54) {
        morph = 1; // Sa/Sc grand-design spiral
        axisRatio = 0.34 + rng() * 0.56;
      } else if (mRoll < 0.76) {
        morph = 2; // SBb/SBc barred spiral
        axisRatio = 0.36 + rng() * 0.52;
      } else if (mRoll < 0.90) {
        morph = 3; // Edge-on disk with dark equatorial dust lane
        axisRatio = 0.14 + rng() * 0.14;
      } else {
        morph = 4; // Irregular / blue compact star-forming dwarf
        axisRatio = 0.48 + rng() * 0.40;
      }

      const roll = Math.pow(rng(), 2.6);
      size[i] = baseSizeMin + roll * (baseSizeMax - baseSizeMin);
      bright[i] = 0.22 + roll * 0.82;
      gal[i * 4] = rng() * Math.PI;
      gal[i * 4 + 1] = axisRatio;
      gal[i * 4 + 2] = morph;
      gal[i * 4 + 3] = rng();
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
    geo.setAttribute('aBright', new THREE.BufferAttribute(bright, 1));
    geo.setAttribute('aGal', new THREE.BufferAttribute(gal, 4));

    const mat = new THREE.ShaderMaterial({
      vertexShader: /* glsl */ `
        attribute float aSize;
        attribute float aBright;
        attribute vec4 aGal;
        varying float vBright;
        varying vec4 vGal;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          float d = max(12.0, -mv.z);
          gl_PointSize = clamp(aSize * (270.0 / d), 1.6, 28.0);
          vBright = aBright * smoothstep(1050.0, 260.0, d);
          vGal = aGal;
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        varying float vBright;
        varying vec4 vGal;
        void main() {
          if (vBright <= 0.005) discard;
          vec2 uv = (gl_PointCoord - vec2(0.5)) * 2.0;
          float rOut = length(uv);
          if (rOut > 1.0) discard;
          float outerMask = smoothstep(1.0, 0.46, rOut);

          float ang = vGal.x;
          float c = cos(ang);
          float s = sin(ang);
          vec2 rot = vec2(c * uv.x - s * uv.y, s * uv.x + c * uv.y);
          float ar = vGal.y;
          vec2 diskUv = vec2(rot.x, rot.y / ar);
          float rDisk = length(diskUv);
          float morph = vGal.z;
          float seed = vGal.w;

          vec3 col = vec3(1.0);
          float lum = 0.0;

          if (morph < 0.5) {
            // 0: E0-E6 Giant/Dwarf Elliptical (smooth warm de Vaucouleurs r^1/4 falloff)
            float profile = exp(-4.4 * pow(max(0.01, rDisk), 0.58));
            float core = exp(-rDisk * rDisk * 18.0);
            lum = (profile * 0.85 + core * 0.72) * outerMask;
            vec3 gold = mix(vec3(1.0, 0.82, 0.58), vec3(1.0, 0.90, 0.74), seed);
            col = mix(gold, vec3(1.0, 0.97, 0.90), clamp(core * 0.85, 0.0, 1.0));
          } else if (morph < 1.5) {
            // 1: Grand-design 2-arm Spiral (Sa/Sc) with subtle H-II pink star-forming knots
            float bulge = exp(-dot(rot, rot) * 26.0);
            float disk = exp(-rDisk * 3.1) * smoothstep(1.0, 0.22, rDisk);
            float theta = atan(diskUv.y, diskUv.x);
            float twist = mix(3.8, 6.2, seed);
            float armWave = 0.5 + 0.5 * cos(2.0 * theta - log(max(0.04, rDisk)) * twist);
            float armSharp = pow(armWave, 1.45);
            float knots = pow(0.5 + 0.5 * sin(theta * 7.0 + rDisk * 16.0 + seed * 12.0), 4.0) * armSharp;
            float spiralMod = mix(1.0, 0.35 + 0.95 * armSharp, smoothstep(0.10, 0.36, rDisk));
            lum = (bulge * 1.15 + disk * 0.68 * spiralMod) * outerMask;
            vec3 armCol = mix(vec3(0.66, 0.82, 1.0), vec3(0.84, 0.90, 1.0), seed * 0.6);
            armCol = mix(armCol, vec3(1.0, 0.64, 0.78), knots * 0.36 * smoothstep(0.2, 0.65, rDisk));
            col = mix(armCol, vec3(1.0, 0.93, 0.80), clamp(bulge * 0.92, 0.0, 1.0));
          } else if (morph < 2.5) {
            // 2: Barred Spiral (SBb/SBc) — elongated central stellar bar feeding open arms
            float bar = exp(-rot.x * rot.x * 11.0 - (rot.y / max(0.18, ar * 0.55)) * (rot.y / max(0.18, ar * 0.55)) * 28.0);
            float core = exp(-dot(rot, rot) * 32.0);
            float disk = exp(-rDisk * 2.95) * smoothstep(1.0, 0.24, rDisk);
            float theta = atan(diskUv.y, diskUv.x);
            float arms = pow(0.5 + 0.5 * cos(2.0 * theta - log(max(0.08, rDisk)) * 4.2), 1.5);
            float ring = exp(-pow((rDisk - 0.36) * 7.5, 2.0)) * 0.28;
            lum = (core * 1.0 + bar * 0.72 + (disk * (0.38 + 0.82 * arms) + ring) * smoothstep(0.18, 0.42, rDisk)) * outerMask;
            vec3 barGold = vec3(1.0, 0.89, 0.70);
            vec3 armBlue = mix(vec3(0.70, 0.85, 1.0), vec3(0.86, 0.92, 1.0), seed);
            col = mix(armBlue, barGold, clamp((core + bar) * 0.88, 0.0, 1.0));
          } else if (morph < 3.5) {
            // 3: Edge-on Disk / Lenticular (S0/Sb) bisected by a dark equatorial dust lane
            float spindle = exp(-abs(rot.x) * 2.9) * exp(-abs(rot.y / ar) * 3.4) * smoothstep(1.0, 0.25, abs(rot.x));
            float bulge = exp(-dot(rot, rot) * 20.0);
            float dustLane = 1.0 - 0.74 * exp(-pow((rot.y / max(0.08, ar * 0.35)), 2.0)) * smoothstep(0.95, 0.15, abs(rot.x));
            lum = (bulge * 1.05 + spindle * 0.85) * dustLane * outerMask;
            vec3 warmCore = vec3(1.0, 0.90, 0.72);
            vec3 edgeBlue = mix(vec3(0.86, 0.88, 0.95), vec3(0.74, 0.85, 1.0), seed);
            col = mix(edgeBlue, warmCore, clamp(bulge * 0.85, 0.0, 1.0));
          } else {
            // 4: Irregular / Blue Compact Star-Forming Dwarf (clumpy sapphire-cyan knots)
            float env = exp(-rDisk * rDisk * 3.8) * outerMask;
            float k1 = exp(-dot(diskUv - vec2(0.18, 0.10), diskUv - vec2(0.18, 0.10)) * 22.0);
            float k2 = exp(-dot(diskUv + vec2(0.22, -0.08), diskUv + vec2(0.22, -0.08)) * 26.0);
            float k3 = exp(-dot(diskUv - vec2(-0.05, 0.22), diskUv - vec2(-0.05, 0.22)) * 30.0);
            lum = (env * 0.45 + (k1 + k2 * 0.8 + k3 * 0.65) * 0.62) * outerMask;
            col = mix(vec3(0.62, 0.84, 1.0), vec3(0.95, 0.82, 1.0), k3 * 0.5);
          }

          float finalLum = lum * vBright;
          if (finalLum <= 0.004) discard;
          gl_FragColor = vec4(col * finalLum, clamp(finalLum, 0.0, 1.0));
        }
      `,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.AdditiveBlending,
    });

    const pts = new THREE.Points(geo, mat);
    pts.name = `${parent.name}-deep-field-galaxies`;
    pts.frustumCulled = false;
    pts.renderOrder = -1;
    parent.add(pts);
    disposables.push(geo, mat);
    return pts;
  };

  const lgGalCloud = addDeepFieldGalaxyCloud(
    localGroupRoot,
    budget.localGroupGalaxySprites,
    24,
    285,
    2.2,
    13.5,
    0x17a4d21b,
    false
  );
  const scGalCloud = addDeepFieldGalaxyCloud(
    superclusterRoot,
    budget.superclusterGalaxySprites,
    14,
    330,
    2.6,
    16.5,
    0x39b8e14f,
    true
  );
  // Strictly bounded INSIDE the 93 Gly CMB horizon sphere (never leaking outside the universe!)
  const uniGalCloud = addDeepFieldGalaxyCloud(
    universeRoot,
    budget.universeGalaxySprites,
    28,
    UNIVERSE_CMB_RADIUS_UNITS * UNIVERSE_WEB_CMB_CLAMP_RATIO,
    2.4,
    16.5,
    0x61c2f983,
    true
  );

  // =========================================================================
  // TIER 5B: VIRGO SUPERCLUSTER ATLAS (1 unit = 0.50 Mly, ~110 Mly span)
  // =========================================================================
  const vgRings = new THREE.Group();
  for (const [r, major] of [
    [40, false],  // 20 Mly
    [108, true],  // 54 Mly (Virgo Cluster distance)
    [180, false], // 90 Mly
    [240, false], // 120 Mly
  ] as const) {
    const loop = createDistanceRing(r, major ? 0xfde047 : 0x334155, major ? 0.16 : 0.08);
    vgRings.add(loop);
    disposables.push(loop.geometry, loop.material as THREE.Material);
  }
  virgoRoot.add(vgRings);
  scaleRingsGroups.push(vgRings);

  const vgEntries = EXTRAGALACTIC_CATALOG.filter((e) => e.tier === 'virgo');
  const vgPosById = new Map<string, THREE.Vector3>();
  for (const e of vgEntries) vgPosById.set(e.id, new THREE.Vector3(e.pos.x, e.pos.y, e.pos.z));
  const vgWebLayer = createSuperclusterFilamentWeb(
    vgPosById,
    VIRGO_FILAMENT_LINKS,
    isMobile,
    VIRGO_THERMAL_HUBS,
    budget.virgoFilamentParticles
  );
  virgoRoot.add(vgWebLayer.group);
  disposables.push({ dispose: () => vgWebLayer.dispose() });

  const vgDeepField = createLocalGroupDeepFieldBackdrop(isMobile);
  virgoRoot.add(vgDeepField.group);
  disposables.push({ dispose: () => vgDeepField.dispose() });

  // GPU-animated Virgo Local Volume micro-galaxy swarms (M87 core with relativistic jet + spiral groups)
  const vgSwarmDescs: ClusterSwarmDescriptor[] = [];
  for (const entry of vgEntries) {
    const g = new THREE.Group();
    const isCore = entry.id === 'vg-virgo-core';
    const isCenA = entry.id === 'vg-centaurus-a';
    vgSwarmDescs.push({
      center: new THREE.Vector3(entry.pos.x, entry.pos.y, entry.pos.z),
      radius: entry.visualRadius * (isCore ? 1.15 : 0.95),
      count: scaleSwarm(
        isCore
          ? CLUSTER_SWARM_CONFIG.particlesPerCluster.virgoCore
          : CLUSTER_SWARM_CONFIG.particlesPerCluster.virgoGroup
      ),
      coreColorHex: isCore ? '#fff8d6' : entry.kind === 'spiral' ? '#e0f2fe' : '#fef3c7',
      outerColorHex: entry.accentHex,
      flattenY: entry.kind === 'spiral' ? 0.28 : 0.68,
      swirlSpeed: isCore ? 0.14 : 0.19,
      hasJet: isCore || isCenA,
    });
    registerInteractiveNode(entry, virgoRoot, g);
  }
  const vgSwarmLayer = createGalaxyClusterSwarm(
    vgSwarmDescs,
    'virgo-cluster-swarms',
    240.0,
    isMobile ? 18.0 : 26.0,
    0x71960a87
  );
  virgoRoot.add(vgSwarmLayer.group);
  disposables.push({ dispose: () => vgSwarmLayer.dispose() });

  // =========================================================================
  // TIER 6B: COSMIC WEB FLYTHROUGH (1 unit = 12 Mly, true 3D Voronoi purple/magenta/gold)
  // =========================================================================
  const cwEntries = EXTRAGALACTIC_CATALOG.filter((e) => e.tier === 'cosmicweb');
  const cwLandmarks = cwEntries
    .filter((e) => e.kind !== 'void')
    .map((e) => ({
      pos: new THREE.Vector3(e.pos.x, e.pos.y, e.pos.z),
      weight: e.kind === 'attractor' ? 2.6 : 1.85,
    }));
  const cwAnchoredVoids = cwEntries
    .filter((e) => e.kind === 'void')
    .map((e) => ({
      pos: new THREE.Vector3(e.pos.x, e.pos.y, e.pos.z),
      radius: e.visualRadius,
    }));
  const cwWebLayer = createCosmicWebFlythroughLayer(
    cwLandmarks,
    isMobile,
    cwAnchoredVoids,
    resolvedTier
  );
  cosmicWebRoot.add(cwWebLayer.group);
  disposables.push({ dispose: () => cwWebLayer.dispose() });

  const cwSwarmDescs: ClusterSwarmDescriptor[] = [];
  const cwVoidWisps: UpdatableWebLayer[] = [];
  for (const entry of cwEntries) {
    const g = new THREE.Group();
    const cPos = new THREE.Vector3(entry.pos.x, entry.pos.y, entry.pos.z);
    if (entry.kind === 'void') {
      const wisps = createVoidBoundaryWisps(
        cPos,
        entry.visualRadius * 1.04,
        scaleSwarm(240),
        0xc05701d + entry.id.length * 79
      );
      cosmicWebRoot.add(wisps.group);
      cwVoidWisps.push(wisps);
      disposables.push({ dispose: () => wisps.dispose() });
    } else {
      cwSwarmDescs.push({
        center: cPos,
        radius: entry.visualRadius * 0.65,
        count: scaleSwarm(CLUSTER_SWARM_CONFIG.particlesPerCluster.cosmicWebKnot),
        coreColorHex: '#fff9dc',
        outerColorHex: entry.accentHex,
        flattenY: 0.74,
        swirlSpeed: 0.13,
      });
    }
    registerInteractiveNode(entry, cosmicWebRoot, g);
  }
  const cwSwarmLayer = createGalaxyClusterSwarm(
    cwSwarmDescs,
    'cosmicweb-knot-swarms',
    305.0,
    isMobile ? 20.0 : 28.0,
    0xc05a1c99
  );
  cosmicWebRoot.add(cwSwarmLayer.group);
  disposables.push({ dispose: () => cwSwarmLayer.dispose() });

  // Real-sky NED/CF4/2MRS extragalactic landmark catalog layers scaled to each tier's exact Mpc ratio
  // (1 Mpc = 3.26156 Mly: Virgo 0.50 Mly/u -> 6.523 u/Mpc, Supercluster 2.0 Mly/u -> 1.631 u/Mpc, Cosmic Web 12 Mly/u -> 0.272 u/Mpc)
  const vgRealGalaxies = createRealGalaxyLayer(6.523, 5.0);
  virgoRoot.add(vgRealGalaxies.group);
  disposables.push({ dispose: () => vgRealGalaxies.dispose() });

  const scRealGalaxies = createRealGalaxyLayer(1.631, 4.4);
  superclusterRoot.add(scRealGalaxies.group);
  disposables.push({ dispose: () => scRealGalaxies.dispose() });

  const cwRealGalaxies = createRealGalaxyLayer(0.272, 3.8);
  cosmicWebRoot.add(cwRealGalaxies.group);
  disposables.push({ dispose: () => cwRealGalaxies.dispose() });

  return {
    root,
    localGroupRoot,
    virgoRoot,
    superclusterRoot,
    cosmicWebRoot,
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
      if (entry.tier === 'virgo') return Math.max(22, entry.visualRadius * 5.5);
      if (entry.tier === 'supercluster') return Math.max(26, entry.visualRadius * 6.2);
      if (entry.tier === 'cosmicweb') return Math.max(40, entry.visualRadius * 5.0);
      if (entry.kind === 'horizon') return 520;
      return Math.max(60, entry.visualRadius * 4.5);
    },
    update: (
      rawDt,
      ambientTime,
      activeTier,
      selectedId,
      hoveredId,
      showRings,
      pixelRatio = 1,
      webSettings = DEFAULT_COSMIC_WEB_SETTINGS,
      reducedMotion = false
    ) => {
      root.visible = activeTier !== null;
      if (!activeTier) return;
      localGroupRoot.visible = activeTier === 'localgroup';
      virgoRoot.visible = activeTier === 'virgo';
      superclusterRoot.visible = activeTier === 'supercluster';
      cosmicWebRoot.visible = activeTier === 'cosmicweb';
      universeRoot.visible = activeTier === 'universe';

      for (let i = 0; i < scaleRingsGroups.length; i++) {
        scaleRingsGroups[i].visible = showRings;
      }

      // Only update the currently active tier's GPU uniforms for maximum efficiency
      if (activeTier === 'localgroup') {
        lgGalCloud.visible = true;
        lgDeepField.update(ambientTime, rawDt, pixelRatio, webSettings, reducedMotion);
        lgStreamsLayer?.update(ambientTime, rawDt, pixelRatio, webSettings, reducedMotion);
        lgSwarmLayer.update(ambientTime, rawDt, pixelRatio, webSettings, reducedMotion);
      } else if (activeTier === 'virgo') {
        vgRealGalaxies.group.visible = webSettings.showGalaxies;
        vgRealGalaxies.setPixelRatio(pixelRatio);
        vgDeepField.update(ambientTime, rawDt, pixelRatio, webSettings, reducedMotion);
        vgWebLayer.update(ambientTime, rawDt, pixelRatio, webSettings, reducedMotion);
        vgSwarmLayer.update(ambientTime, rawDt, pixelRatio, webSettings, reducedMotion);
      } else if (activeTier === 'supercluster') {
        scRealGalaxies.group.visible = webSettings.showGalaxies;
        scRealGalaxies.setPixelRatio(pixelRatio);
        scGalCloud.visible = webSettings.showGalaxies;
        scWebLayer.update(ambientTime, rawDt, pixelRatio, webSettings, reducedMotion);
        scSwarmLayer.update(ambientTime, rawDt, pixelRatio, webSettings, reducedMotion);
      } else if (activeTier === 'cosmicweb') {
        cwRealGalaxies.group.visible = webSettings.showGalaxies;
        cwRealGalaxies.setPixelRatio(pixelRatio);
        cwWebLayer.update(ambientTime, rawDt, pixelRatio, webSettings, reducedMotion);
        cwSwarmLayer.update(ambientTime, rawDt, pixelRatio, webSettings, reducedMotion);
        for (let i = 0; i < cwVoidWisps.length; i++) {
          cwVoidWisps[i].update(ambientTime, rawDt, pixelRatio, webSettings, reducedMotion);
        }
      } else if (activeTier === 'universe') {
        uniGalCloud.visible = webSettings.showGalaxies;
        cmbMat.uniforms.uTime.value = ambientTime;
        uniWebLayer.update(ambientTime, rawDt, pixelRatio, webSettings, reducedMotion);
        uniSwarmLayer.update(ambientTime, rawDt, pixelRatio, webSettings, reducedMotion);
        for (let i = 0; i < uniVoidWisps.length; i++) {
          uniVoidWisps[i].update(ambientTime, rawDt, pixelRatio, webSettings, reducedMotion);
        }
      }

      if (!reducedMotion) {
        for (let i = 0; i < rotatingDisks.length; i++) {
          rotatingDisks[i].obj.rotation.y += rawDt * rotatingDisks[i].speed;
        }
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
