import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import {
  CELESTIAL_BODIES,
  EXOTIC_ORDER,
  MoonId,
  PLANET_ORDER,
} from '../astronomy/planetsData';
import {
  BodyAstrophysicsTelemetry,
  computeBodyAstrophysics,
  computeCometState,
  computePlanetState,
  computeSolarBarycenterOffset,
  dateToJulianDate,
  HeliocentricState,
  julianDateToDate,
} from '../astronomy/ephemeris';
import {
  computeSolarGalacticPosition,
  ExoticOrbitalTelemetry,
} from '../astronomy/galactic';
import {
  buildAllPlanetAssemblies,
  createAsteroidBeltWithPhysics,
  createDeepSpaceNebulaDome,
  createEclipticReferenceGroup,
  createGravityWellGrid,
  createKuiperBeltInstanced,
  createSolarFlareParticles,
  createSolarWindParticles,
  createSunAssembly,
  MoonAssembly,
} from './celestialModels';
import { computeDynamicCameraFrustum } from './cameraFrustum';
import { DistantStarField } from './distantStarField';
import { initRepoAssetLoaders } from './repoAssets';
import { buildAllSpacecraftAssemblies } from './spacecraftModels';
import { createMilkyWayAssembly } from './milkyWayModels';
import { createConstellationsAssembly } from './constellationModels';
import { createCometAssembly } from './cometModels';
import { createTon618Assembly, createWarpStreaksAssembly } from './quasarModels';
import { buildExoticAssemblies } from './exoticModels';
import { createSpacetimeMatrixAssembly, SpacetimeMassWell } from './spacetimeMatrix';
import { createNeighborhoodStage, NeighborhoodStageHandles } from './neighborhoodTier';
import { createSolarSkyBridge } from './solarSkyBridge';
import { createExtragalacticStage, ExtragalacticStageHandles } from './extragalacticModels';
import { detectAutoGpuTier } from '../astronomy/cosmicWebConfig';
import { propagateMissionState } from '../astronomy/missionEphemeris';
import { runStartupGpuProbe } from './frameBudget';
import { createPr45Runtime, VIZ_FILL_DISCLOSURE, VIZ_FILL_INTENSITY } from './pr45Runtime';
import { createHipsSkyDome } from './hipsSkyDome';
import { createTrekTileRuntime } from './trekTileRuntime';
import {
  CanvasRuntimeProps,
  HELICAL_TRAIL_LEN,
  isExtragalacticView,
  MilkyWayStageHandles,
  OVERVIEW_CAM_POS,
  OVERVIEW_TARGET,
  PLANET_MASS_WEIGHTS,
  SolarSceneHandles,
  TON618_WORLD_POS,
  Ton618StageHandles,
  TransitionState,
} from './solarTypes';

export interface SceneSetupOptions {
  container: HTMLDivElement;
  viewportEl: HTMLElement;
  propsRef: { current: CanvasRuntimeProps };
  transitionRef: { current: TransitionState };
  onContextLostChange: (lost: boolean) => void;
}

export function createSolarScene(options: SceneSetupOptions): SolarSceneHandles {
  const { container, viewportEl, propsRef, transitionRef, onContextLostChange } = options;

  const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const isMobileDevice = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent);
  const gpuProbe = runStartupGpuProbe(isMobileDevice);
  const isSoftwareGl = gpuProbe.isSoftware;
  const initialGpuTier = gpuProbe.tier;

  const width = container.clientWidth || window.innerWidth;
  const height = container.clientHeight || window.innerHeight;

  const renderer = new THREE.WebGLRenderer({
    // EffectComposer renders into its own HDR target on GPU; skip redundant backbuffer MSAA resolve
    antialias: false,
    powerPreference: 'high-performance',
  });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  const maxDpr = isSoftwareGl ? 1 : isMobileDevice ? 1.25 : Math.min(window.devicePixelRatio, 1.5);
  renderer.setPixelRatio(maxDpr);
  renderer.setSize(width, height);
  // No light in the scene casts shadow maps; keep shadowMap disabled to avoid dead shader/pass cost
  renderer.shadowMap.enabled = false;

  // Initialize KTX2/Basis transcoder support detection immediately after WebGLRenderer creation
  initRepoAssetLoaders(renderer);

  const canvas = renderer.domElement;
  canvas.style.display = 'block';
  canvas.style.width = '100%';
  canvas.style.height = '100%';
  canvas.style.touchAction = 'none';
  canvas.style.outline = 'none';
  canvas.tabIndex = 0;
  canvas.setAttribute('data-testid', 'solar-system-canvas');
  container.appendChild(canvas);

  const onContextLost = (e: Event) => {
    e.preventDefault();
    onContextLostChange(true);
  };
  const onContextRestored = () => {
    onContextLostChange(false);
  };
  canvas.addEventListener('webglcontextlost', onContextLost);
  canvas.addEventListener('webglcontextrestored', onContextRestored);

  const scene = new THREE.Scene();
  const bgColor = new THREE.Color(0x000000);
  scene.background = bgColor;
  scene.fog = new THREE.FogExp2(0x000000, 0.00018);

  // Deep-space vacuum baseline (no studio environment box).
  // SVS 1K Milky Way EXR IBL loads asynchronously only when enableSvsSpaceIbl is enabled.
  const envTex: THREE.Texture | null = null;
  scene.environment = null;
  const vizFillLight = new THREE.HemisphereLight(0x8aa4d6, 0x161922, VIZ_FILL_INTENSITY);
  vizFillLight.name = 'visualization-fill-light';
  vizFillLight.userData.disclosure = VIZ_FILL_DISCLOSURE;
  scene.add(vizFillLight);

  const initialSolarDist = OVERVIEW_CAM_POS.distanceTo(OVERVIEW_TARGET);
  const initialFrustum = computeDynamicCameraFrustum({
    viewMode: propsRef.current.viewMode,
    isWarping: false,
    showNbInSolar: false,
    camDistOrigin: OVERVIEW_CAM_POS.length(),
    solarCamDistSun: initialSolarDist,
    focusDist: initialSolarDist,
    nearestSolidDist: Math.max(1, initialSolarDist - 160),
    hasCloseSelection: propsRef.current.selectedId !== null,
  });
  const camera = new THREE.PerspectiveCamera(
    48,
    width / height,
    initialFrustum.near,
    initialFrustum.far
  );
  camera.position.copy(OVERVIEW_CAM_POS);

  // GPU-only Half-Float HDR UnrealBloomPass + OutputPass post-processing (threshold >= 1.04 so planets never bloom)
  let hdrTarget: THREE.WebGLRenderTarget | null = null;
  let composer: EffectComposer | null = null;
  let bloomPass: UnrealBloomPass | null = null;
  if (!isSoftwareGl) {
    const hdrSamples = isMobileDevice || maxDpr > 1.25 ? 0 : 2;
    hdrTarget = new THREE.WebGLRenderTarget(width, height, {
      type: THREE.HalfFloatType,
      samples: hdrSamples,
    });
    composer = new EffectComposer(renderer, hdrTarget);
    composer.addPass(new RenderPass(scene, camera));
    // Capped bloom buffer (max 640x360) cuts GPU Gaussian fill-rate dramatically on 1440p/4K screens
    const bloomW = Math.min(640, Math.max(1, Math.floor(width * 0.5)));
    const bloomH = Math.min(360, Math.max(1, Math.floor(height * 0.5)));
    bloomPass = new UnrealBloomPass(
      new THREE.Vector2(bloomW, bloomH),
      0.42,
      0.6,
      1.06
    );
    composer.addPass(bloomPass);
    composer.addPass(new OutputPass());
  }

  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = !isSoftwareGl;
  controls.dampingFactor = 0.06;
  controls.minDistance = 0.02;
  controls.maxDistance = 4200;
  controls.minPolarAngle = 0.02;
  controls.maxPolarAngle = Math.PI - 0.02;
  controls.screenSpacePanning = true;
  controls.target.copy(OVERVIEW_TARGET);
  controls.update();

  controls.addEventListener('start', () => {
    if (
      transitionRef.current.protectUntil &&
      performance.now() < transitionRef.current.protectUntil
    ) {
      return;
    }
    transitionRef.current.active = false;
  });

  // Global Cosmic Backdrop: True Vacuum Dome + Progressive HiPS Survey Plates + Dynamic Spectral Starfield
  const nebulaDome = createDeepSpaceNebulaDome();
  scene.add(nebulaDome.mesh);

  const hipsSkyDome = createHipsSkyDome(isSoftwareGl);
  scene.add(hipsSkyDome.group);

  const trekTileRuntime = createTrekTileRuntime(isSoftwareGl);

  const starfield = new DistantStarField(isMobileDevice ? 18_000 : 38_000);
  scene.add(starfield.points);
  scene.add(starfield.warpLines);

  // =========================================================================
  // STAGE 1: SOLAR SYSTEM GROUP (Single solarLight HDR lighting discipline)
  // =========================================================================
  const solarGroup = new THREE.Group();
  solarGroup.name = 'solar-system-stage';
  scene.add(solarGroup);

  const solarLight = new THREE.PointLight(0xfff4dd, 3.25, 0, 0);
  solarLight.position.set(0, 0, 0);
  solarGroup.add(solarLight);

  const initialJd = dateToJulianDate(new Date());
  const maxAniso = renderer.capabilities.getMaxAnisotropy();

  const eclipticGrid = createEclipticReferenceGroup();
  solarGroup.add(eclipticGrid);

  const gravityWell = createGravityWellGrid();
  gravityWell.root.visible = propsRef.current.showGravityWell;
  solarGroup.add(gravityWell.root);

  const solarWind = createSolarWindParticles(520);
  solarGroup.add(solarWind.points);

  const asteroidBeltPhysics = createAsteroidBeltWithPhysics(760);
  const asteroidBelt = asteroidBeltPhysics.group;
  solarGroup.add(asteroidBelt);

  const kuiperBelt = createKuiperBeltInstanced(520);
  solarGroup.add(kuiperBelt);

  const sun = createSunAssembly();
  solarGroup.add(sun.root);

  const solarFlares = createSolarFlareParticles(22, 44);
  sun.root.add(solarFlares.points);

  const planets = buildAllPlanetAssemblies(maxAniso, isSoftwareGl, initialJd);
  const planetInteractables: THREE.Object3D[] = [sun.hitProxy];
  const moonMap = new Map<MoonId, MoonAssembly>();

  for (const id of PLANET_ORDER) {
    const p = planets[id];
    if (!p) continue;
    solarGroup.add(p.orbitLine);
    solarGroup.add(p.root);
    planetInteractables.push(p.hitProxy);
    for (const m of p.moons ?? []) {
      if (m) moonMap.set(m.id, m);
    }
  }

  // Procedural Periodic Comet with Elliptical Orbit & Dynamic Dual Tail
  const comet = createCometAssembly(maxAniso, isSoftwareGl, initialJd);
  solarGroup.add(comet.orbitLine);
  solarGroup.add(comet.root);
  solarGroup.add(comet.tailPlumeGroup);
  solarGroup.add(comet.tailPoints);
  planetInteractables.push(comet.hitProxy);

  // Artificial Satellites & Deep Space Probes
  const spacecraft = buildAllSpacecraftAssemblies();
  if (spacecraft.iss?.orbitRing && planets.earth?.axialGroup) {
    planets.earth.axialGroup.add(spacecraft.iss.orbitRing);
  }
  if (spacecraft.iss?.root && planets.earth?.root) {
    planets.earth.root.add(spacecraft.iss.root);
  }

  if (spacecraft.hubble?.orbitRing && planets.earth?.root) {
    spacecraft.hubble.orbitRing.rotation.x = THREE.MathUtils.degToRad(28.5);
    planets.earth.root.add(spacecraft.hubble.orbitRing);
  }
  if (spacecraft.hubble?.root && planets.earth?.root) {
    planets.earth.root.add(spacecraft.hubble.root);
  }

  if (spacecraft.jwst?.root) {
    solarGroup.add(spacecraft.jwst.root);
  }

  const parkerOrbitGroup = new THREE.Group();
  parkerOrbitGroup.rotation.set(THREE.MathUtils.degToRad(3.4), 0.4, THREE.MathUtils.degToRad(-2.5));
  if (spacecraft.parker?.orbitRing) parkerOrbitGroup.add(spacecraft.parker.orbitRing);
  if (spacecraft.parker?.root) parkerOrbitGroup.add(spacecraft.parker.root);
  solarGroup.add(parkerOrbitGroup);

  const junoOrbitGroup = new THREE.Group();
  junoOrbitGroup.rotation.x = Math.PI * 0.44;
  if (spacecraft.juno?.orbitRing) junoOrbitGroup.add(spacecraft.juno.orbitRing);
  if (spacecraft.juno?.root) junoOrbitGroup.add(spacecraft.juno.root);
  planets.jupiter?.root.add(junoOrbitGroup);

  const cassiniOrbitGroup = new THREE.Group();
  cassiniOrbitGroup.rotation.set(THREE.MathUtils.degToRad(62), 0.35, 0);
  if (spacecraft.cassini?.orbitRing) cassiniOrbitGroup.add(spacecraft.cassini.orbitRing);
  if (spacecraft.cassini?.root) cassiniOrbitGroup.add(spacecraft.cassini.root);
  planets.saturn?.root.add(cassiniOrbitGroup);

  const voyagerInitProp = propagateMissionState('voyager1', initialJd);
  const voyagerInitScale = THREE.MathUtils.clamp(voyagerInitProp.distanceAU / 166.4, 0.22, 3.2);
  const voyagerBasePos = new THREE.Vector3(
    voyagerInitProp.sceneDir[0] * 181 * voyagerInitScale,
    voyagerInitProp.sceneDir[1] * 181 * voyagerInitScale,
    voyagerInitProp.sceneDir[2] * 181 * voyagerInitScale
  );
  spacecraft.voyager1.root.position.copy(voyagerBasePos);
  spacecraft.voyager1.modelGroup.lookAt(0, 0, 0);
  solarGroup.add(spacecraft.voyager1.root);

  const voyagerRayGeo = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(0, 0, 0),
    voyagerBasePos.clone().multiplyScalar(1.22),
  ]);
  const voyagerRayLine = new THREE.Line(
    voyagerRayGeo,
    new THREE.LineDashedMaterial({
      color: 0xa78bfa,
      dashSize: 2.2,
      gapSize: 1.6,
      transparent: true,
      opacity: 0.48,
    })
  );
  voyagerRayLine.computeLineDistances();
  solarGroup.add(voyagerRayLine);

  const pr45Runtime = createPr45Runtime({
    scene,
    renderer,
    solarGroup,
    planets,
    moonMap,
    initialJd,
    initialGpuTier,
  });

  const solarSkyBridge = createSolarSkyBridge();
  solarGroup.add(solarSkyBridge.root);

  // Live Helical Trajectory Gradient Trails
  const helicalGroup = new THREE.Group();
  helicalGroup.visible = false;
  scene.add(helicalGroup);

  const sunHelicalPositions = new Float32Array(HELICAL_TRAIL_LEN * 3);
  const sunHelicalGeo = new THREE.BufferGeometry();
  sunHelicalGeo.setAttribute('position', new THREE.BufferAttribute(sunHelicalPositions, 3));
  const sunHelicalLine = new THREE.Line(
    sunHelicalGeo,
    new THREE.LineBasicMaterial({ color: 0xf59e0b, transparent: true, opacity: 0.85 })
  );
  sunHelicalLine.frustumCulled = false;
  helicalGroup.add(sunHelicalLine);

  const planetHelicalTrails: Record<
    string,
    { positions: Float32Array; geo: THREE.BufferGeometry; line: THREE.Line }
  > = {};
  for (const id of PLANET_ORDER) {
    const positions = new Float32Array(HELICAL_TRAIL_LEN * 3);
    const colors = new Float32Array(HELICAL_TRAIL_LEN * 3);
    const baseCol = new THREE.Color(CELESTIAL_BODIES[id].accentColor);
    for (let i = 0; i < HELICAL_TRAIL_LEN; i++) {
      const f = 0.25 + 0.75 * (i / (HELICAL_TRAIL_LEN - 1));
      colors[i * 3] = baseCol.r * f;
      colors[i * 3 + 1] = baseCol.g * f;
      colors[i * 3 + 2] = baseCol.b * f;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const line = new THREE.Line(
      geo,
      new THREE.LineBasicMaterial({
        vertexColors: true,
        transparent: true,
        opacity: 0.8,
      })
    );
    line.frustumCulled = false;
    helicalGroup.add(line);
    planetHelicalTrails[id] = { positions, geo, line };
  }

  // Standalone Warp Speed Streaks (lightweight, shared across all deep-space stage transits)
  const warpStreaksAssembly = createWarpStreaksAssembly();
  scene.add(warpStreaksAssembly.warpStreaks);

  // =========================================================================
  // VOLUMETRIC 3D SPACETIME METRIC MATRIX VIEWER
  // =========================================================================
  const spacetimeMatrix = createSpacetimeMatrixAssembly();
  spacetimeMatrix.root.visible = propsRef.current.showSpacetimeMatrix;
  scene.add(spacetimeMatrix.root);

  const matrixWellsPool: SpacetimeMassWell[] = Array.from({ length: 12 }, () => ({
    x: 0,
    y: 0,
    z: 0,
    massWeight: 1,
    softening: 4,
  }));
  const matrixWellsActive: SpacetimeMassWell[] = [];
  const matrixCenterScratch = new THREE.Vector3();

  // Position planets at initial UTC ephemeris
  const latestStates: Record<string, HeliocentricState> = {};
  const latestPhysics: Record<string, BodyAstrophysicsTelemetry> = {};
  const latestExoticStates: Record<string, ExoticOrbitalTelemetry> = {};
  const massInputs: Array<{ x: number; z: number; massWeight: number }> = [];

  for (const id of PLANET_ORDER) {
    const p = planets[id];
    const st = computePlanetState(id, initialJd);
    if (!st || !Number.isFinite(st.sceneX) || !Number.isFinite(st.sceneY) || !Number.isFinite(st.sceneZ)) {
      continue;
    }
    latestStates[id] = st;
    if (p?.root) {
      p.root.position.set(st.sceneX, st.sceneY, st.sceneZ);
    }
    massInputs.push({ x: st.sceneX, z: st.sceneZ, massWeight: PLANET_MASS_WEIGHTS[id] ?? 1 });
  }
  const initCometSt = computeCometState('comet', initialJd);
  const initCometAhead = computeCometState('comet', initialJd + 0.05);
  if (initCometSt && initCometAhead) {
    latestStates.comet = initCometSt;
    comet.updateComet(
      initCometSt,
      initCometAhead,
      0,
      0,
      1.0,
      renderer.getPixelRatio(),
      propsRef.current.showOrbits,
      false,
      0.016
    );
  }

  const latestBarycenter = computeSolarBarycenterOffset(latestStates);
  for (const id of PLANET_ORDER) {
    const st = latestStates[id];
    if (st) {
      latestPhysics[id] = computeBodyAstrophysics(id, st, latestStates);
    }
  }
  latestPhysics.comet = computeBodyAstrophysics('comet', initCometSt, latestStates);
  gravityWell.updateGravityWell(massInputs, 1.0);

  const initialGalState = computeSolarGalacticPosition(0.68);

  // =========================================================================
  // LAZY STAGE 2 & STAGE 3 INITIALIZERS (Milky Way + Exotic, TON 618)
  // =========================================================================
  let milkyWayStage: MilkyWayStageHandles | null = null;
  let ton618Stage: Ton618StageHandles | null = null;
  let neighborhoodStage: NeighborhoodStageHandles | null = null;
  let extragalacticStage: ExtragalacticStageHandles | null = null;

  const ensureNeighborhoodStage = (): NeighborhoodStageHandles => {
    if (neighborhoodStage) return neighborhoodStage;
    const nb = createNeighborhoodStage();
    scene.add(nb.root);
    neighborhoodStage = nb;
    return nb;
  };

  const ensureExtragalacticStage = (): ExtragalacticStageHandles => {
    if (extragalacticStage) return extragalacticStage;
    const autoGpuTier = detectAutoGpuTier(isMobileDevice, renderer.getContext());
    const eg = createExtragalacticStage(isMobileDevice, autoGpuTier);
    eg.root.visible = false;
    scene.add(eg.root);
    extragalacticStage = eg;
    return eg;
  };

  const ensureMilkyWayStage = (): MilkyWayStageHandles => {
    if (milkyWayStage) return milkyWayStage;

    const milkyWay = createMilkyWayAssembly();
    milkyWay.root.visible = false;
    scene.add(milkyWay.root);
    const milkyWayInteractables: THREE.Object3D[] = [milkyWay.sgrAHitProxy, milkyWay.solarHitProxy];

    const exoticAssemblies = buildExoticAssemblies();
    for (const eId of EXOTIC_ORDER) {
      const ex = exoticAssemblies[eId];
      milkyWay.root.add(ex.orbitLine);
      milkyWay.root.add(ex.root);
      milkyWayInteractables.push(ex.hitProxy);

      ex.heroRoot.visible = false;
      ex.transitBridge.visible = false;
      scene.add(ex.transitBridge);
      scene.add(ex.heroRoot);
    }

    const constellations = createConstellationsAssembly();
    milkyWay.root.add(constellations.root);

    milkyWay.updateGalacticMotion(0.68, 0);
    for (const eId of EXOTIC_ORDER) {
      latestExoticStates[eId] = exoticAssemblies[eId].update(
        initialJd,
        0,
        0,
        propsRef.current.speedDaysPerSec,
        0,
        1.0,
        renderer.getPixelRatio(),
        camera.position,
        propsRef.current.showOrbits,
        propsRef.current.showVectors,
        false,
        false,
        false,
        0.016
      );
    }

    milkyWayStage = {
      milkyWay,
      milkyWayInteractables,
      exoticAssemblies,
      constellations,
    };
    return milkyWayStage;
  };

  const ensureTon618Stage = (): Ton618StageHandles => {
    if (ton618Stage) return ton618Stage;

    const ton618 = createTon618Assembly(TON618_WORLD_POS);
    ton618.root.visible = false;
    ton618.intergalacticBridge.visible = false;
    scene.add(ton618.intergalacticBridge);
    scene.add(ton618.root);
    const ton618Interactables: THREE.Object3D[] = [ton618.hitProxy];

    ton618Stage = {
      ton618,
      ton618Interactables,
    };
    return ton618Stage;
  };

  // Pre-build Stage 2/3/5+ immediately if initial viewMode already targets them
  if (propsRef.current.viewMode === 'neighborhood') {
    ensureNeighborhoodStage();
  } else if (isExtragalacticView(propsRef.current.viewMode)) {
    ensureExtragalacticStage();
  } else if (propsRef.current.viewMode !== 'solar') {
    ensureMilkyWayStage();
    if (propsRef.current.viewMode === 'ton618') {
      ensureTon618Stage();
    }
  }

  propsRef.current.onSimulationTick({
    julianDate: initialJd,
    utcDate: julianDateToDate(initialJd),
    planetStates: { ...latestStates },
    planetaryPhysics: { ...latestPhysics },
    barycenterOffset: latestBarycenter,
    galacticState: initialGalState,
    exoticStates: { ...latestExoticStates },
    matrixProbe: null,
    cameraAzimuthDeg: 0,
    cameraElevationDeg: 28,
    cameraDistanceUnits: camera.position.length(),
  });

  if (!isSoftwareGl) {
    requestAnimationFrame(() => {
      try {
        renderer.compile(scene, camera);
      } catch {
        // Ignore if context disposed before deferred compile
      }
    });
  }

  const setHdrMsaaSamplesZero = () => {
    if (!hdrTarget || !composer || hdrTarget.samples === 0) return;
    const prevTarget = hdrTarget;
    const nextW = prevTarget.width;
    const nextH = prevTarget.height;
    const nextTarget = new THREE.WebGLRenderTarget(nextW, nextH, {
      type: THREE.HalfFloatType,
      samples: 0,
    });
    composer.reset(nextTarget);
    prevTarget.dispose();
    hdrTarget = nextTarget;
  };

  const disposeScene = () => {
    canvas.removeEventListener('webglcontextlost', onContextLost);
    canvas.removeEventListener('webglcontextrestored', onContextRestored);
    controls.dispose();
    hipsSkyDome.dispose();
    trekTileRuntime.dispose();
    starfield.dispose();
    solarSkyBridge.dispose();
    neighborhoodStage?.dispose();
    extragalacticStage?.dispose();
    pr45Runtime.dispose();
    hdrTarget?.dispose();
    composer?.dispose();
    scene.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh || (obj as THREE.Points).isPoints || (obj as THREE.Line).isLine) {
        const m = obj as THREE.Mesh;
        m.geometry.dispose();
        if (Array.isArray(m.material)) {
          m.material.forEach((mat) => mat.dispose());
        } else if (m.material) {
          m.material.dispose();
        }
      }
    });
    renderer.dispose();
    if (canvas.parentNode === container) {
      container.removeChild(canvas);
    }
  };

  return {
    container,
    viewportEl,
    prefersReducedMotion,
    isSoftwareGl,
    initialGpuTier,
    renderer,
    canvas,
    scene,
    envTex,
    vizFillLight,
    camera,
    hdrTarget,
    composer,
    bloomPass,
    controls,
    nebulaDome,
    hipsSkyDome,
    trekTileRuntime,
    starfield,
    solarGroup,
    solarLight,
    eclipticGrid,
    gravityWell,
    solarWind,
    asteroidBelt,
    asteroidBeltPhysics,
    kuiperBelt,
    sun,
    solarFlares,
    planets,
    planetInteractables,
    moonMap,
    comet,
    spacecraft,
    voyagerRayLine,
    solarSkyBridge,
    helicalGroup,
    sunHelicalPositions,
    sunHelicalGeo,
    planetHelicalTrails,
    spacetimeMatrix,
    matrixWellsPool,
    matrixWellsActive,
    matrixCenterScratch,
    warpStreaksAssembly,
    initialJd,
    latestStates,
    latestPhysics,
    latestExoticStates,
    latestBarycenter,
    massInputs,
    getMilkyWayStage: () => milkyWayStage,
    ensureMilkyWayStage,
    getTon618Stage: () => ton618Stage,
    ensureTon618Stage,
    getNeighborhoodStage: () => neighborhoodStage,
    ensureNeighborhoodStage,
    getExtragalacticStage: () => extragalacticStage,
    ensureExtragalacticStage,
    setHdrMsaaSamplesZero,
    pr45Runtime,
    disposeScene,
  };
}
