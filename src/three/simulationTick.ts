import * as THREE from 'three';
import {
  CELESTIAL_BODIES,
  CelestialBodyId,
  EXOTIC_BODIES_BY_ID,
  EXOTIC_ORDER,
  isMoonId,
  MOONS_BY_ID,
  PLANET_ORDER,
  SPACECRAFT_ORDER,
} from '../astronomy/planetsData';
import {
  computeBodyAstrophysics,
  computeCometState,
  computePlanetState,
  computeSolarBarycenterOffset,
  computeSolarIrradianceWm2,
  dateToJulianDate,
  julianDateToDate,
} from '../astronomy/ephemeris';
import {
  computeSolarGalacticPosition,
  computeSpacetimeMetricTelemetry,
  GalacticState,
  getExoticHeroStageSpec,
} from '../astronomy/galactic';
import { eclipticToIcrsVec3, icrsToEclipticVec3 } from '../astronomy/coords';
import { InputController } from './inputController';
import { createLabelProjector } from './labelProjector';
import {
  NEIGHBORHOOD_OVERVIEW_CAM_POS,
  NEIGHBORHOOD_OVERVIEW_TARGET,
} from './neighborhoodTier';
import {
  NEIGHBORHOOD_TO_SOLAR_ZOOM_THRESHOLD,
  SOLAR_TO_NEIGHBORHOOD_ZOOM_THRESHOLD,
} from './solarSkyBridge';
import { stellarAudio } from './stellarAudio';
import {
  CameraMode,
  CanvasRuntimeProps,
  HELICAL_APEX_DIR,
  HELICAL_TRAIL_LEN,
  isDeepSpaceView,
  isExoticView,
  MILKY_WAY_CAM_POS,
  MILKY_WAY_TARGET,
  MilkyWayZoomKind,
  NeighborhoodWaypointRequest,
  OVERVIEW_CAM_POS,
  OVERVIEW_TARGET,
  PLANET_MASS_WEIGHTS,
  SeamlessHandoffState,
  SharedScratch,
  SolarSceneHandles,
  SpacetimeMatrixProbe,
  TON618_HERO_CAM_POS,
  TON618_WORLD_POS,
  TransitionState,
  ViewMode,
  WarpRequestState,
  WarpState,
} from './solarTypes';

export interface SimulationLoopContext {
  sceneHandles: SolarSceneHandles;
  inputController: InputController;
  labelProjector: ReturnType<typeof createLabelProjector>;
  propsRef: { current: CanvasRuntimeProps };
  transitionRef: { current: TransitionState };
  seamlessHandoffRef: { current: SeamlessHandoffState };
  warpRequestRef: { current: WarpRequestState };
  zoomRequestRef: { current: { factor: number; nonce: number } | null };
  mwZoomRequestRef: { current: { kind: MilkyWayZoomKind; nonce: number } | null };
  epochJumpRef: { current: { jd: number; nonce: number } | null };
  syncLiveRequestedRef: { current: number };
  exportPngNonceRef: { current: number };
  waypointRequestRef: { current: NeighborhoodWaypointRequest | null };
  scratch: SharedScratch;
}

export function startSimulationLoop(ctx: SimulationLoopContext): () => void {
  const {
    sceneHandles,
    inputController,
    labelProjector,
    propsRef,
    transitionRef,
    seamlessHandoffRef,
    warpRequestRef,
    zoomRequestRef,
    mwZoomRequestRef,
    epochJumpRef,
    syncLiveRequestedRef,
    exportPngNonceRef,
    waypointRequestRef,
    scratch,
  } = ctx;

  const {
    prefersReducedMotion,
    isSoftwareGl,
    renderer,
    scene,
    camera,
    composer,
    bloomPass,
    controls,
    nebulaDome,
    starfield,
    solarGroup,
    solarSkyBridge,
    solarLight,
    eclipticGrid,
    gravityWell,
    solarWind,
    asteroidBelt,
    kuiperBelt,
    sun,
    solarFlares,
    planets,
    comet,
    spacecraft,
    voyagerRayLine,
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
    massInputs,
    getMilkyWayStage,
    ensureMilkyWayStage,
    getTon618Stage,
    ensureTon618Stage,
    getNeighborhoodStage,
    ensureNeighborhoodStage,
  } = sceneHandles;

  const { getBodyWorldPos, getRecommendedFocusDistance, projectAllLabels } = labelProjector;

  // Pre-allocated scratch helpers specific to tick loop (zero per-frame GC)
  const mwZoomDestPos = new THREE.Vector3();
  const mwZoomDestTarget = new THREE.Vector3(0, 0, 0);
  const helicalShiftBack = new THREE.Vector3();
  const nbFlyStartPos = new THREE.Vector3();
  const nbFlyStartTarget = new THREE.Vector3();
  const nbFlyCtrlPos = new THREE.Vector3();
  const nbFlyEndPos = new THREE.Vector3();
  const nbFlyEndTarget = new THREE.Vector3();
  const nbFlyDelta = new THREE.Vector3();
  const nbFlySide = new THREE.Vector3();
  const handoffDirScratch = new THREE.Vector3();
  const handoffCamEndPos = new THREE.Vector3();
  const handoffTargetZero = new THREE.Vector3(0, 0, 0);
  const issLookScratch = new THREE.Vector3();
  const junoFocusScratch = new THREE.Vector3();
  let handoffCooldownUntil = 0;
  let handoffStreakStart = 0;
  let handoffStreakUntil = 0;
  let prevSolarCamDist = 0;
  let prevNbCamDist = 0;

  let simJd = initialJd;
  let latestBarycenter = sceneHandles.latestBarycenter;
  let galacticPhaseRad = 0.68;
  let galacticTimeMyr = 0;
  let latestMatrixProbe: SpacetimeMatrixProbe | null = null;

  let helicalSampleAccum = 0;
  let helicalInitialized = false;
  function pushHelicalSample() {
    if (!helicalInitialized) {
      helicalInitialized = true;
      for (let i = 0; i < HELICAL_TRAIL_LEN; i++) {
        sunHelicalPositions[i * 3] = solarGroup.position.x;
        sunHelicalPositions[i * 3 + 1] = solarGroup.position.y;
        sunHelicalPositions[i * 3 + 2] = solarGroup.position.z;
      }
      for (const id of PLANET_ORDER) {
        planets[id].root.getWorldPosition(scratch.vec);
        const arr = planetHelicalTrails[id].positions;
        for (let i = 0; i < HELICAL_TRAIL_LEN; i++) {
          arr[i * 3] = scratch.vec.x;
          arr[i * 3 + 1] = scratch.vec.y;
          arr[i * 3 + 2] = scratch.vec.z;
        }
        planetHelicalTrails[id].geo.attributes.position.needsUpdate = true;
      }
      sunHelicalGeo.attributes.position.needsUpdate = true;
      return;
    }

    sunHelicalPositions.copyWithin(0, 3);
    const lastIdx = (HELICAL_TRAIL_LEN - 1) * 3;
    sunHelicalPositions[lastIdx] = solarGroup.position.x;
    sunHelicalPositions[lastIdx + 1] = solarGroup.position.y;
    sunHelicalPositions[lastIdx + 2] = solarGroup.position.z;
    sunHelicalGeo.attributes.position.needsUpdate = true;

    for (const id of PLANET_ORDER) {
      planets[id].root.getWorldPosition(scratch.vec);
      const trail = planetHelicalTrails[id];
      trail.positions.copyWithin(0, 3);
      trail.positions[lastIdx] = scratch.vec.x;
      trail.positions[lastIdx + 1] = scratch.vec.y;
      trail.positions[lastIdx + 2] = scratch.vec.z;
      trail.geo.attributes.position.needsUpdate = true;
    }
  }

  let frameId = 0;
  let disposed = false;
  let lastTime = performance.now();
  let elapsedVisual = 0;
  let ambientTime = 0;
  let lastHudEmit = 0;
  let lastSyncHandled = syncLiveRequestedRef.current;
  let lastExportPngHandled = exportPngNonceRef.current;
  let lastWaypointHandled = 0;
  let lastZoomHandled = 0;
  let lastMwZoomHandled = 0;
  let lastEpochHandled = 0;
  let lastWarpHandled = 0;
  let trackedId: CelestialBodyId | null = null;
  let prevHelical = propsRef.current.helicalMode;
  let prevCamMode: CameraMode = propsRef.current.cameraMode;
  let prevQuality: 'high' | 'balanced' = propsRef.current.neighborhoodControls.quality;
  let nbFlyActive = false;
  let nbFlyElapsed = 0;
  let nbFlyTargetKey = '';
  let nbFlyDuration = 2.4;
  let nbFlyUseStreaks = false;
  let nbFlyShouldChime = false;
  let constellationsOpacity =
    propsRef.current.viewMode === 'milkyway' && propsRef.current.showConstellations ? 1 : 0;
  let solarFlaresOpacity = propsRef.current.showSolarFlares ? 1 : 0;
  let currentExposure = 1.04;

  const warpState: WarpState = {
    active: false,
    fromStage: 'solar',
    toStage: 'solar',
    progress: 0,
    duration: 3.6,
    startPos: OVERVIEW_CAM_POS.clone(),
    startTarget: OVERVIEW_TARGET.clone(),
    ctrl1: new THREE.Vector3(),
    ctrl2: new THREE.Vector3(),
  };

  const resolveStageAnchorAndCam = (
    stage: ViewMode,
    outTarget: THREE.Vector3,
    outCam: THREE.Vector3
  ) => {
    if (stage === 'neighborhood') {
      outTarget.copy(NEIGHBORHOOD_OVERVIEW_TARGET);
      outCam.copy(NEIGHBORHOOD_OVERVIEW_CAM_POS);
    } else if (stage === 'ton618') {
      outTarget.copy(TON618_WORLD_POS);
      outCam.copy(TON618_HERO_CAM_POS);
    } else if (isExoticView(stage)) {
      const hSpec = getExoticHeroStageSpec(stage);
      outTarget.copy(hSpec.stagePos);
      outCam.copy(hSpec.stagePos).add(hSpec.heroCamOffset);
    } else if (stage === 'milkyway') {
      outTarget.copy(MILKY_WAY_TARGET);
      outCam.copy(MILKY_WAY_CAM_POS);
    } else {
      outTarget.copy(solarGroup.position);
      outCam.copy(OVERVIEW_CAM_POS).add(solarGroup.position);
    }
  };
  let lastWarpEmit = 0;

  function afterDraw(cb: () => void) {
    const gl = renderer.getContext() as WebGL2RenderingContext;
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (disposed) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        frameId = window.setTimeout(cb, 80);
      }
    };
    frameId = window.setTimeout(poll, 5);
  }

  function renderFrame() {
    if (composer) {
      composer.render();
    } else {
      renderer.render(scene, camera);
    }
  }

  function tick() {
    if (disposed) return;

    const now = performance.now();
    const rawDt = Math.min(0.1, Math.max(0.001, (now - lastTime) / 1000));
    lastTime = now;

    const {
      viewMode: curViewMode,
      cameraMode: curCamMode,
      helicalMode: curHelical,
      graphicsTheme: curTheme,
      exposureMode: curExposureMode,
      selectedId: curSelected,
      isPlaying: playing,
      speedDaysPerSec: speedDays,
      showOrbits: orbitsVis,
      showBelts: beltsVis,
      showLabels: labelsVis,
      showGravityWell: gravWellVis,
      showSpacetimeMatrix: matrixVis,
      matrixMode: curMatrixMode,
      matrixWarpStrength: matrixWarp,
      showVectors: vectorsVis,
      showConstellations: constellVis,
      showSolarFlares: flaresVis,
      onSimulationTick: emitTick,
    } = propsRef.current;

    const hoveredId = inputController.pollHover(now);
    const hoveredStellarId = inputController.getHoveredStellarId();
    const hoveredBridgeId = inputController.getHoveredBridgeId();
    const nbControls = propsRef.current.neighborhoodControls;

    if (!prefersReducedMotion) {
      ambientTime += rawDt;
    }

    if (!isSoftwareGl && curViewMode === 'neighborhood' && nbControls.quality !== prevQuality) {
      prevQuality = nbControls.quality;
      const nextRatio =
        nbControls.quality === 'high' ? Math.min(window.devicePixelRatio, 2) : 1;
      renderer.setPixelRatio(nextRatio);
      if (composer) {
        composer.setPixelRatio(nextRatio);
      }
    }

    // Apply Color / Graphics Theme + Exposure Adaptation + Vacuum Dome + Scintillation Starfield
    const isVibrant = curTheme === 'vibrant';
    const isSpectral = curTheme === 'spectral';
    const themeIntensity = isVibrant ? 1.24 : isSpectral ? 1.14 : 1.0;
    const baseExposure =
      curViewMode === 'neighborhood'
        ? nbControls.exposure
        : isVibrant
          ? 1.12
          : isSpectral
            ? 1.08
            : 1.02;
    let targetExposure = baseExposure;
    if (curExposureMode === 'physical-irradiance' && curViewMode === 'solar') {
      let refAU = 1.0;
      if (curSelected === 'sun') {
        refAU = 0.35;
      } else if (curSelected && curSelected in planets) {
        refAU = latestStates[curSelected]?.distanceAU ?? 1.0;
      } else if (curSelected === 'comet') {
        refAU = latestStates.comet?.distanceAU ?? 1.0;
      } else if (curSelected && isMoonId(curSelected)) {
        const parentId = MOONS_BY_ID[curSelected].parentId;
        refAU = latestStates[parentId]?.distanceAU ?? 1.0;
      }
      const irr = computeSolarIrradianceWm2(refAU);
      const logScale = Math.log10(1361 / Math.max(0.5, irr));
      targetExposure = THREE.MathUtils.clamp(baseExposure + logScale * 0.24, 0.7, 1.86);
    }
    currentExposure = THREE.MathUtils.damp(currentExposure, targetExposure, 5.0, rawDt);
    renderer.toneMappingExposure = currentExposure;

    nebulaDome.material.uniforms.uIntensity.value = isVibrant ? 1.18 : isSpectral ? 1.06 : 0.88;
    nebulaDome.material.uniforms.uTintShift.value = isSpectral ? 1.0 : 0.0;
    nebulaDome.material.uniforms.uTime.value = ambientTime;
    if (bloomPass) {
      bloomPass.strength =
        curViewMode === 'neighborhood'
          ? nbControls.bloom
          : isVibrant
            ? 0.56
            : isSpectral
              ? 0.48
              : 0.36;
    }

    // Handle interactive Zoom Handle clicks
    if (zoomRequestRef.current && zoomRequestRef.current.nonce !== lastZoomHandled) {
      lastZoomHandled = zoomRequestRef.current.nonce;
      const factor = zoomRequestRef.current.factor;
      if (curCamMode === 'free') {
        const nextSpeed = Math.max(
          0.5,
          Math.min(240, inputController.getFreeFlySpeed() * (factor < 1 ? 1.35 : 0.74))
        );
        inputController.setFreeFlySpeed(nextSpeed);
        propsRef.current.onFlySpeedChange?.(nextSpeed);
      } else {
        scratch.delta.subVectors(camera.position, controls.target);
        const nextLen = Math.max(0.4, Math.min(2800, scratch.delta.length() * factor));
        scratch.delta.setLength(nextLen);
        camera.position.copy(controls.target).add(scratch.delta);
      }
    }

    // Handle explicit Milky Way Zoom In / Zoom Out from Milky Way transitions
    if (mwZoomRequestRef.current && mwZoomRequestRef.current.nonce !== lastMwZoomHandled) {
      lastMwZoomHandled = mwZoomRequestRef.current.nonce;
      const kind = mwZoomRequestRef.current.kind;
      if (kind === 'core') {
        mwZoomDestPos.set(12, 24, 34);
      } else if (kind === 'disk') {
        mwZoomDestPos.copy(MILKY_WAY_CAM_POS);
      } else if (kind === 'halo') {
        mwZoomDestPos.set(95, 245, 380);
      } else {
        scratch.delta.copy(camera.position);
        if (scratch.delta.lengthSq() < 4) {
          scratch.delta.copy(MILKY_WAY_CAM_POS);
        }
        const curLen = scratch.delta.length();
        const nextLen =
          kind === 'out'
            ? Math.min(1380, Math.max(95, curLen * 1.72))
            : Math.max(16, curLen * 0.56);
        scratch.delta.normalize().multiplyScalar(nextLen);
        if (kind === 'out' && scratch.delta.y < nextLen * 0.36) {
          scratch.delta.y = nextLen * 0.42;
          scratch.delta.setLength(nextLen);
        }
        mwZoomDestPos.copy(scratch.delta);
      }
      mwZoomDestTarget.set(0, 0, 0);
      transitionRef.current = {
        active: true,
        targetId: null,
        toOverview: false,
        customPos: mwZoomDestPos,
        customTarget: mwZoomDestTarget,
      };
    }

    // Handle interactive Epoch Scrubber Handle jumps
    if (epochJumpRef.current && epochJumpRef.current.nonce !== lastEpochHandled) {
      lastEpochHandled = epochJumpRef.current.nonce;
      simJd = epochJumpRef.current.jd;
    }

    // Handle direct Present-Location -> Next-Location Deep-Space Transit Requests
    if (warpRequestRef.current.nonce !== lastWarpHandled) {
      lastWarpHandled = warpRequestRef.current.nonce;
      const req = warpRequestRef.current;
      warpState.active = true;
      warpState.fromStage = req.fromStage;
      warpState.toStage = req.toStage;
      warpState.progress = 0;
      trackedId = null;
      transitionRef.current.active = false;

      warpState.startPos.copy(camera.position);
      if (curCamMode === 'free') {
        camera.getWorldDirection(scratch.forward);
        warpState.startTarget.copy(camera.position).addScaledVector(scratch.forward, 45);
      } else {
        warpState.startTarget.copy(controls.target);
      }

      resolveStageAnchorAndCam(req.toStage, scratch.warpEndTarget, scratch.warpEndCam);
      scratch.warpDir.subVectors(scratch.warpEndCam, warpState.startPos);
      const chordLen = scratch.warpDir.length();
      warpState.duration = THREE.MathUtils.clamp(1.8 + chordLen / 420, 1.9, 4.2);

      if (chordLen > 1) {
        scratch.warpSide.crossVectors(scratch.warpDir, scratch.up);
        if (scratch.warpSide.lengthSq() < 1e-4) scratch.warpSide.set(1, 0, 0);
        else scratch.warpSide.normalize();
        const arcLift = Math.min(260, chordLen * 0.16);
        const arcSide = Math.min(220, chordLen * 0.14);
        warpState.ctrl1
          .copy(warpState.startPos)
          .addScaledVector(scratch.warpDir, 0.3)
          .addScaledVector(scratch.up, arcLift)
          .addScaledVector(scratch.warpSide, arcSide);
        warpState.ctrl2
          .copy(warpState.startPos)
          .addScaledVector(scratch.warpDir, 0.72)
          .addScaledVector(scratch.up, arcLift * 0.85)
          .addScaledVector(scratch.warpSide, -arcSide * 0.65);
      } else {
        warpState.ctrl1.copy(warpState.startPos);
        warpState.ctrl2.copy(scratch.warpEndCam);
      }

      if (req.fromStage === 'neighborhood' || req.toStage === 'neighborhood') {
        stellarAudio.playWarpWhoosh();
      }

      propsRef.current.onWarpProgress?.({
        active: true,
        progress: 0,
        fromStage: req.fromStage,
        toStage: req.toStage,
      });
    }

    const isNeighborhood = curViewMode === 'neighborhood';
    const isGalaxy = curViewMode === 'milkyway';
    const isTon618 = curViewMode === 'ton618';
    const isExoticHero = isExoticView(curViewMode);
    const isDeepSpace = isDeepSpaceView(curViewMode);
    const isWarping = warpState.active;
    const camDistOrigin = camera.position.length();

    // Lazy stage initialization only when deep-space / neighborhood / galactic stages become active
    const needsNeighborhoodStage =
      isNeighborhood ||
      (isWarping && (warpState.fromStage === 'neighborhood' || warpState.toStage === 'neighborhood'));
    const nbStage = needsNeighborhoodStage ? ensureNeighborhoodStage() : getNeighborhoodStage();

    const needsMilkyWayStage = isGalaxy || isDeepSpace || (isWarping && !isNeighborhood && warpState.toStage !== 'neighborhood');
    const mwStage = needsMilkyWayStage ? ensureMilkyWayStage() : getMilkyWayStage();

    const needsTon618Stage =
      isTon618 ||
      (isWarping && (warpState.fromStage === 'ton618' || warpState.toStage === 'ton618')) ||
      (isGalaxy && camDistOrigin > 185);
    const t6Stage = needsTon618Stage ? ensureTon618Stage() : getTon618Stage();

    const warpOutSolar =
      isWarping && warpState.fromStage === 'solar' && warpState.progress < 0.45;
    const warpInSolar =
      isWarping && warpState.toStage === 'solar' && warpState.progress > 0.55;
    const showSolarInWarp = warpOutSolar || warpInSolar;
    solarGroup.visible = (!isNeighborhood && !isGalaxy && !isDeepSpace && !isWarping) || showSolarInWarp;
    if (warpOutSolar) {
      const shrinkT = Math.min(1, warpState.progress / 0.42);
      const s = THREE.MathUtils.lerp(1.0, 0.03, shrinkT * shrinkT * (3 - 2 * shrinkT));
      solarGroup.scale.setScalar(s);
    } else if (warpInSolar) {
      const growT = Math.max(0, Math.min(1, (warpState.progress - 0.58) / 0.42));
      const s = THREE.MathUtils.lerp(0.03, 1.0, growT * growT * (3 - 2 * growT));
      solarGroup.scale.setScalar(s);
    } else {
      solarGroup.scale.setScalar(1);
    }
    helicalGroup.visible = solarGroup.visible && curHelical;
    if (!solarGroup.visible || curViewMode !== 'solar' || isWarping) {
      solarSkyBridge.root.visible = false;
    }

    if (nbStage) {
      nbStage.root.visible =
        isNeighborhood ||
        (isWarping &&
          ((warpState.fromStage === 'neighborhood' && warpState.progress < 0.75) ||
            (warpState.toStage === 'neighborhood' && warpState.progress > 0.25)));
    }

    // Seamless Zoom / Click-to-Fly Handoff between Solar Ecliptic and Neighborhood ICRS
    const pendingHandoff = seamlessHandoffRef.current;
    if (
      pendingHandoff.active &&
      ((curViewMode === 'neighborhood' && pendingHandoff.toStage === 'neighborhood') ||
        (curViewMode === 'solar' && pendingHandoff.toStage === 'solar'))
    ) {
      pendingHandoff.active = false;
      warpState.active = false;
      nbFlyActive = false;
      nbFlyTargetKey = '';
      trackedId = null;
      handoffCooldownUntil = now + 2200;
      handoffStreakStart = now;
      handoffStreakUntil = now + 850;
      transitionRef.current.protectUntil = now + 600;

      handoffDirScratch.set(
        pendingHandoff.dirVec.x,
        pendingHandoff.dirVec.y,
        pendingHandoff.dirVec.z
      );
      if (handoffDirScratch.lengthSq() < 1e-6) {
        handoffDirScratch.set(0.38, 0.34, 0.86);
      }
      handoffDirScratch.normalize();

      const prevDamping = controls.enableDamping;
      controls.enableDamping = false;
      if (curViewMode === 'neighborhood') {
        camera.position.copy(handoffDirScratch).multiplyScalar(7.2);
        controls.target.set(0, 0, 0);
        if (curCamMode === 'free') {
          camera.lookAt(0, 0, 0);
          inputController.syncLookAnglesFromCamera();
        } else {
          controls.update();
        }
        stellarAudio.playWarpWhoosh();

        if (pendingHandoff.targetStellarId) {
          transitionRef.current.active = true;
          transitionRef.current.targetId = null;
          transitionRef.current.stellarTargetId = pendingHandoff.targetStellarId;
          transitionRef.current.toOverview = false;
          transitionRef.current.customTarget = null;
          transitionRef.current.customPos = null;
        } else {
          handoffTargetZero.set(0, 0, 0);
          handoffCamEndPos.copy(handoffDirScratch).multiplyScalar(16.5);
          transitionRef.current.active = true;
          transitionRef.current.targetId = null;
          transitionRef.current.stellarTargetId = null;
          transitionRef.current.toOverview = false;
          transitionRef.current.customTarget = handoffTargetZero;
          transitionRef.current.customPos = handoffCamEndPos;
        }
      } else {
        camera.position.copy(solarGroup.position).addScaledVector(handoffDirScratch, 320);
        controls.target.copy(solarGroup.position);
        if (curCamMode === 'free') {
          camera.lookAt(solarGroup.position);
          inputController.syncLookAnglesFromCamera();
        } else {
          controls.update();
        }
        stellarAudio.playWarpWhoosh();

        handoffTargetZero.copy(solarGroup.position);
        handoffCamEndPos.copy(solarGroup.position).addScaledVector(handoffDirScratch, 195);
        transitionRef.current.active = true;
        transitionRef.current.targetId = null;
        transitionRef.current.stellarTargetId = null;
        transitionRef.current.toOverview = false;
        transitionRef.current.customTarget = handoffTargetZero;
        transitionRef.current.customPos = handoffCamEndPos;
      }
      controls.enableDamping = prevDamping;
      prevSolarCamDist = camera.position.distanceTo(solarGroup.position);
      prevNbCamDist = camera.position.length();
    }

    // Preserve deep-space starfield & cosmic nebula dome across all views including Stellar Neighborhood
    starfield.points.visible = true;
    nebulaDome.mesh.visible = true;

    if (mwStage) {
      mwStage.milkyWay.root.visible =
        (isGalaxy || isDeepSpace || (isWarping && !isNeighborhood && warpState.toStage !== 'neighborhood' && warpState.fromStage !== 'neighborhood')) &&
        !showSolarInWarp;
      for (const eId of EXOTIC_ORDER) {
        const ex = mwStage.exoticAssemblies[eId];
        ex.heroRoot.visible =
          curViewMode === eId ||
          (isWarping && (warpState.fromStage === eId || warpState.toStage === eId)) ||
          (isGalaxy && camDistOrigin > 235);
        ex.transitBridge.visible =
          curViewMode === eId ||
          (isWarping && (warpState.fromStage === eId || warpState.toStage === eId)) ||
          (isGalaxy && camDistOrigin > 185);
      }
    }

    if (t6Stage) {
      t6Stage.ton618.root.visible =
        isTon618 ||
        (isWarping && (warpState.fromStage === 'ton618' || warpState.toStage === 'ton618')) ||
        (isGalaxy && camDistOrigin > 235);
      t6Stage.ton618.intergalacticBridge.visible =
        isTon618 ||
        (isWarping && (warpState.fromStage === 'ton618' || warpState.toStage === 'ton618')) ||
        (isGalaxy && camDistOrigin > 185);
    }

    const fogObj = scene.fog as THREE.FogExp2 | null;
    if (fogObj) {
      fogObj.density = isNeighborhood
        ? 0.000003
        : isDeepSpace || isGalaxy || isWarping
          ? 0.000012
          : 0.00018;
    }

    constellationsOpacity = THREE.MathUtils.damp(
      constellationsOpacity,
      isGalaxy && !isWarping && constellVis ? 1.0 : 0.0,
      9,
      rawDt
    );
    if (mwStage) {
      mwStage.constellations.updateConstellations(
        constellationsOpacity,
        ambientTime,
        themeIntensity,
        renderer.getPixelRatio()
      );
    }

    if (curHelical !== prevHelical) {
      prevHelical = curHelical;
      if (!curHelical) {
        helicalShiftBack.copy(solarGroup.position);
        solarGroup.position.set(0, 0, 0);
        controls.target.sub(helicalShiftBack);
        camera.position.sub(helicalShiftBack);
        helicalInitialized = false;
      } else {
        helicalInitialized = false;
        pushHelicalSample();
      }
    }

    if (syncLiveRequestedRef.current !== lastSyncHandled) {
      lastSyncHandled = syncLiveRequestedRef.current;
      simJd = dateToJulianDate(new Date());
    }

    const dtSim = playing && !prefersReducedMotion ? rawDt : 0;
    if (dtSim > 0) {
      simJd += speedDays * dtSim;
      elapsedVisual += dtSim;
    }

    if (trackedId && trackedId === curSelected) {
      getBodyWorldPos(trackedId, scratch.prevFocus);
    }

    let curGalState: GalacticState;
    if (isNeighborhood && nbStage) {
      curGalState = computeSolarGalacticPosition(galacticPhaseRad);
      nbStage.update(
        dtSim,
        rawDt,
        ambientTime,
        camera.position,
        nbControls,
        propsRef.current.selectedStellarId,
        hoveredStellarId
      );
      scratch.starAnchorPos.copy(camera.position).multiplyScalar(0.88);
      nebulaDome.mesh.position.copy(camera.position);
    } else if ((isGalaxy || isDeepSpace || isWarping) && mwStage) {
      if (nbStage && nbStage.root.visible) {
        nbStage.update(
          dtSim,
          rawDt,
          ambientTime,
          camera.position,
          nbControls,
          propsRef.current.selectedStellarId,
          hoveredStellarId
        );
      }
      if (dtSim > 0) {
        const galRate = 0.045 + Math.min(0.38, Math.log10(Math.max(1, speedDays * 24 + 1)) * 0.065);
        galacticPhaseRad += galRate * dtSim;
        galacticTimeMyr += (galRate * dtSim * 225) / (Math.PI * 2);
      }
      mwStage.milkyWay.apexArrow.visible = vectorsVis;
      mwStage.milkyWay.updateGalacticMotion(galacticPhaseRad, elapsedVisual);
      curGalState = computeSolarGalacticPosition(galacticPhaseRad);

      for (const eId of EXOTIC_ORDER) {
        latestExoticStates[eId] = mwStage.exoticAssemblies[eId].update(
          simJd,
          galacticTimeMyr,
          dtSim,
          speedDays,
          ambientTime,
          themeIntensity,
          renderer.getPixelRatio(),
          camera.position,
          orbitsVis,
          vectorsVis,
          hoveredId === eId,
          curSelected === eId,
          curViewMode === eId ||
            (isWarping && (warpState.fromStage === eId || warpState.toStage === eId)),
          rawDt
        );
      }

      if (t6Stage && t6Stage.ton618.root.visible) {
        const warpBoost =
          isWarping && (warpState.fromStage === 'ton618' || warpState.toStage === 'ton618')
            ? Math.sin(Math.PI * warpState.progress)
            : 0;
        t6Stage.ton618.updateTon618(
          dtSim,
          ambientTime,
          themeIntensity,
          renderer.getPixelRatio(),
          camera.position,
          warpBoost
        );
      }

      if (isWarping) {
        scratch.starAnchorPos.copy(camera.position);
        nebulaDome.mesh.position.copy(camera.position);
      } else if (isTon618) {
        scratch.starAnchorPos.copy(TON618_WORLD_POS);
        nebulaDome.mesh.position.copy(TON618_WORLD_POS);
      } else if (isExoticHero) {
        const heroPos = getExoticHeroStageSpec(curViewMode).stagePos;
        scratch.starAnchorPos.copy(heroPos);
        nebulaDome.mesh.position.copy(heroPos);
      } else {
        scratch.starAnchorPos.copy(MILKY_WAY_TARGET);
        nebulaDome.mesh.position.copy(camera.position).multiplyScalar(0.15);
      }
    } else {
      curGalState = computeSolarGalacticPosition(galacticPhaseRad);

      if (curHelical && dtSim > 0) {
        const apexStep = 6.5 * dtSim;
        scratch.delta.copy(HELICAL_APEX_DIR).multiplyScalar(apexStep);
        solarGroup.position.add(scratch.delta);
        scratch.starAnchorPos.copy(solarGroup.position);
        nebulaDome.mesh.position.copy(solarGroup.position);
        if (curCamMode === 'orbit' && !curSelected) {
          controls.target.add(scratch.delta);
          camera.position.add(scratch.delta);
        }
        helicalSampleAccum += rawDt;
        if (helicalSampleAccum >= 0.045) {
          helicalSampleAccum = 0;
          pushHelicalSample();
        }
      } else {
        scratch.starAnchorPos.copy(solarGroup.position);
        nebulaDome.mesh.position.copy(solarGroup.position);
      }

      // Solar photosphere, corona pulse, prominence motion & randomized flare ribbons
      sun.photosphereMaterial.uniforms.uTime.value = elapsedVisual;
      sun.coronaMaterial.uniforms.uTime.value = elapsedVisual;
      sun.coronaMaterial.uniforms.uIntensity.value = 0.48 + Math.sin(elapsedVisual * 1.4) * 0.07;
      sun.prominenceMaterial.uniforms.uTime.value = elapsedVisual;
      sun.prominenceGroup.rotation.y = elapsedVisual * 0.045;
      solarFlaresOpacity = THREE.MathUtils.damp(
        solarFlaresOpacity,
        flaresVis ? 1.0 : 0.0,
        9,
        rawDt
      );
      solarFlares.updateSolarFlares(
        dtSim > 0 ? rawDt : 0,
        solarFlaresOpacity,
        themeIntensity,
        renderer.getPixelRatio()
      );
      const sunReticleMat = sun.selectionRing.material as THREE.LineBasicMaterial;
      sunReticleMat.opacity = THREE.MathUtils.damp(
        sunReticleMat.opacity,
        curSelected === 'sun' || hoveredId === 'sun' ? 0.85 : 0.0,
        10,
        rawDt
      );

      // Solar wind particles
      solarWind.points.visible = orbitsVis;
      if (dtSim > 0 && orbitsVis) {
        solarWind.updateSolarWind(dtSim);
      }

      // Belts & Ecliptic
      eclipticGrid.visible = orbitsVis;
      asteroidBelt.visible = beltsVis;
      kuiperBelt.visible = beltsVis;
      if (dtSim > 0 && beltsVis) {
        const beltDrift = Math.min(0.4, speedDays * dtSim * 0.0008);
        for (let i = 0; i < asteroidBelt.children.length; i++) {
          asteroidBelt.children[i].rotation.y -= beltDrift * (1.18 - i * 0.14);
        }
        for (let i = 0; i < kuiperBelt.children.length; i++) {
          kuiperBelt.children[i].rotation.y -= beltDrift * (0.16 - i * 0.025);
        }
      }

      // Planets, Moons, Tactical Gimbal Reticles, Barycenter Wobble & N-Body Physics Vectors
      massInputs.length = 0;
      for (const id of PLANET_ORDER) {
        const st = computePlanetState(id, simJd);
        latestStates[id] = st;
        planets[id].root.position.set(st.sceneX, st.sceneY, st.sceneZ);
        massInputs.push({
          x: st.sceneX,
          z: st.sceneZ,
          massWeight: PLANET_MASS_WEIGHTS[id],
        });
      }

      // Subtle Solar System Barycenter wobble around heliocentric origin
      latestBarycenter = computeSolarBarycenterOffset(latestStates);
      const baryMag = Math.hypot(
        latestBarycenter.sceneX,
        latestBarycenter.sceneY,
        latestBarycenter.sceneZ
      );
      const baryScale = baryMag > 1e-6 ? Math.min(1.0, 1.35 / baryMag) : 0;
      sun.root.position.set(
        -latestBarycenter.sceneX * baryScale,
        -latestBarycenter.sceneY * baryScale,
        -latestBarycenter.sceneZ * baryScale
      );
      solarLight.position.copy(sun.root.position);
      scratch.vec2.copy(solarGroup.position).add(sun.root.position);

      for (const id of PLANET_ORDER) {
        const p = planets[id];
        const data = CELESTIAL_BODIES[id];
        const st = latestStates[id];

        p.orbitLine.visible = orbitsVis;

        if (isSpectral) {
          p.orbitMaterial.color.setHex(
            id === 'earth' ? 0x34d399 : id === 'mars' ? 0xfb7185 : id === 'jupiter' ? 0xfbbf24 : 0x38bdf8
          );
        } else {
          p.orbitMaterial.color.copy(p.baseOrbitColor);
        }

        const isSel = curSelected === id;
        const isHov = hoveredId === id;
        const baseOrbitOp = isVibrant ? 0.42 : 0.28;
        p.orbitMaterial.opacity = THREE.MathUtils.damp(
          p.orbitMaterial.opacity,
          isSel ? 0.92 : isHov ? 0.68 : baseOrbitOp,
          10,
          rawDt
        );

        const reticleOp = isSel ? 0.9 : isHov ? 0.58 : 0.0;
        const reticleMat = p.selectionRing.material as THREE.LineBasicMaterial;
        const ticksMat = p.selectionTicks.material as THREE.LineBasicMaterial;
        reticleMat.opacity = THREE.MathUtils.damp(reticleMat.opacity, reticleOp, 10, rawDt);
        ticksMat.opacity = reticleMat.opacity * 0.85;
        if (reticleMat.opacity > 0.02) {
          p.selectionGroup.rotation.y += rawDt * 0.65;
        }

        const showPlanetVectors = vectorsVis && (isSel || !curSelected);
        p.velocityArrow.visible = showPlanetVectors;
        p.gravityArrow.visible = showPlanetVectors;
        if (showPlanetVectors) {
          const stAhead = computePlanetState(id, simJd + 0.04);
          scratch.vel.set(
            stAhead.sceneX - st.sceneX,
            stAhead.sceneY - st.sceneY,
            stAhead.sceneZ - st.sceneZ
          );
          if (scratch.vel.lengthSq() > 1e-8) {
            scratch.vel.normalize();
            p.velocityArrow.setDirection(scratch.vel);
          }
          scratch.grav
            .set(
              sun.root.position.x - st.sceneX,
              sun.root.position.y - st.sceneY,
              sun.root.position.z - st.sceneZ
            )
            .normalize();
          p.gravityArrow.setDirection(scratch.grav);

          const nBodyPhys = computeBodyAstrophysics(id, st, latestStates);
          scratch.nBody.set(
            nBodyPhys.perturbationDirSceneX,
            nBodyPhys.perturbationDirSceneY,
            nBodyPhys.perturbationDirSceneZ
          );
          if (scratch.nBody.lengthSq() > 1e-8) {
            p.nBodyArrow.visible = true;
            p.nBodyArrow.setDirection(scratch.nBody.normalize());
          } else {
            p.nBodyArrow.visible = false;
          }
        } else {
          p.nBodyArrow.visible = false;
        }

        scratch.vec.copy(solarGroup.position).add(p.root.position);

        if (p.atmosphereUniforms) {
          p.atmosphereUniforms.uSunPos.value.copy(scratch.vec2);
          p.atmosphereUniforms.uPlanetPos.value.copy(scratch.vec);
          p.atmosphereUniforms.uTime.value = ambientTime;
          p.atmosphereUniforms.uIntensity.value = themeIntensity;
        }

        if (p.planetShaderUniforms) {
          p.planetShaderUniforms.uSunPos.value.copy(scratch.vec2);
          p.planetShaderUniforms.uPlanetPos.value.copy(scratch.vec);
          p.planetShaderUniforms.uTime.value = elapsedVisual;
          p.planetShaderUniforms.uCloudRotY.value = p.cloudMesh
            ? p.cloudMesh.rotation.y - p.surfaceMesh.rotation.y
            : 0;
        }

        if (p.ringShadowUniforms) {
          p.ringShadowUniforms.uSunPos.value.copy(scratch.vec2);
          p.ringShadowUniforms.uPlanetPos.value.copy(scratch.vec);
        }

        if (dtSim > 0) {
          const rotSign = data.rotationPeriodHours >= 0 ? 1 : -1;
          const visualSpinSpeed =
            Math.min(1.6, (24 / Math.max(8, Math.abs(data.rotationPeriodHours))) * 0.45) * rotSign;
          p.surfaceMesh.rotation.y += visualSpinSpeed * dtSim;
          if (p.cloudMesh) {
            p.cloudMesh.rotation.y += visualSpinSpeed * 1.18 * dtSim;
          }
        }

        for (const m of p.moons) {
          if (dtSim > 0) {
            const moonSpeed = (Math.PI * 2) / Math.max(0.8, Math.abs(m.orbitalPeriodDays));
            const clampedMoonRate = Math.min(3.5, moonSpeed * Math.max(0.4, Math.min(speedDays, 12)));
            const dir = m.orbitalPeriodDays >= 0 ? 1 : -1;
            m.pivot.rotation.y += clampedMoonRate * dir * dtSim;
          }
          if (m.id === 'io') {
            const ioMat = m.mesh.material as THREE.MeshStandardMaterial;
            ioMat.emissiveIntensity = 0.14 + 0.08 * Math.sin(ambientTime * 1.9 + m.pivot.rotation.y);
          }
          const mMat = m.selectionRing.material as THREE.LineBasicMaterial;
          mMat.opacity = THREE.MathUtils.damp(
            mMat.opacity,
            curSelected === m.id || hoveredId === m.id ? 0.92 : 0.0,
            10,
            rawDt
          );
        }
      }

      // Dynamic Spacetime Gravitational Well Mesh
      gravityWell.root.visible = gravWellVis;
      if (gravWellVis) {
        gravityWell.updateGravityWell(massInputs, themeIntensity);
      }

      // Artificial Satellites & Probes
      const issAngle = elapsedVisual * 0.95;
      const issIncl = 0.52;
      const issR = 1.18;
      spacecraft.iss.root.position.set(
        Math.cos(issAngle) * issR,
        Math.sin(issAngle) * issR * Math.sin(issIncl),
        Math.sin(issAngle) * issR * Math.cos(issIncl)
      );
      const issAheadAngle = issAngle + 0.08;
      issLookScratch.set(
        Math.cos(issAheadAngle) * issR,
        Math.sin(issAheadAngle) * issR * Math.sin(issIncl),
        Math.sin(issAheadAngle) * issR * Math.cos(issIncl)
      );
      planets.earth.root.localToWorld(issLookScratch);
      spacecraft.iss.modelGroup.lookAt(issLookScratch);

      // JWST in L2 Lissajous halo orbit perpendicular to the Sun-Earth axis with sunshield facing Sun
      scratch.vec.copy(planets.earth.root.position).normalize();
      scratch.right.crossVectors(scratch.vec, scratch.up);
      if (scratch.right.lengthSq() < 1e-5) scratch.right.set(1, 0, 0);
      else scratch.right.normalize();
      spacecraft.jwst.root.position
        .copy(planets.earth.root.position)
        .addScaledVector(scratch.vec, 2.25)
        .addScaledVector(scratch.right, Math.cos(elapsedVisual * 0.85) * 0.28)
        .addScaledVector(scratch.up, Math.sin(elapsedVisual * 0.85) * 0.22);
      spacecraft.jwst.modelGroup.lookAt(scratch.vec2);

      // Juno in eccentric elliptical polar orbit around Jupiter (faster sweep at perijove)
      const junoMeanPhase = elapsedVisual * 0.65;
      const junoEcc = 0.35;
      const junoE = junoMeanPhase + junoEcc * Math.sin(junoMeanPhase);
      const junoA = 2.8;
      const junoR = (junoA * (1 - junoEcc * junoEcc)) / (1 + junoEcc * Math.cos(junoE));
      spacecraft.juno.root.position.set(Math.cos(junoE) * junoR, 0, Math.sin(junoE) * junoR);
      planets.jupiter.root.getWorldPosition(junoFocusScratch);
      spacecraft.juno.modelGroup.lookAt(junoFocusScratch);
      spacecraft.juno.modelGroup.rotateZ(elapsedVisual * 0.45);

      // Voyager 1 spin-stabilized roll & interstellar drift
      spacecraft.voyager1.modelGroup.rotation.z = elapsedVisual * 0.14;
      spacecraft.voyager1.root.position.y = 58 + Math.sin(elapsedVisual * 0.35) * 0.22;

      for (const sId of SPACECRAFT_ORDER) {
        const craft = spacecraft[sId];
        if (craft.orbitRing) craft.orbitRing.visible = orbitsVis;
        const sMat = craft.selectionRing.material as THREE.LineBasicMaterial;
        sMat.opacity = THREE.MathUtils.damp(
          sMat.opacity,
          curSelected === sId || hoveredId === sId ? 0.92 : 0.0,
          10,
          rawDt
        );
      }
      voyagerRayLine.visible = orbitsVis;

      // Procedural Comet Borealis
      const cometSt = computeCometState('comet', simJd);
      const cometAhead = computeCometState('comet', simJd + 0.05);
      latestStates.comet = cometSt;
      comet.updateComet(
        cometSt,
        cometAhead,
        dtSim,
        ambientTime,
        themeIntensity,
        renderer.getPixelRatio(),
        orbitsVis,
        curSelected === 'comet' || hoveredId === 'comet',
        rawDt
      );

      if (solarGroup.visible && curViewMode === 'solar' && !isWarping) {
        const camDistToSun = handoffDirScratch
          .subVectors(camera.position, solarGroup.position)
          .length();
        solarSkyBridge.update(camDistToSun, ambientTime, hoveredBridgeId, rawDt, camera.position);
      }
    }

    // =======================================================================
    // 3D SPACETIME METRIC MATRIX VIEWER UPDATE (All Stages + Live Probe)
    // =======================================================================
    spacetimeMatrix.root.visible = matrixVis && !isWarping && !isNeighborhood;
    if (spacetimeMatrix.root.visible) {
      matrixWellsActive.length = 0;
      let matrixScale = 92;
      let probeMassSolar = 1.0;
      let probeKmPerUnit = 149_597_870.7 / 12;
      let probeFloorKm = 696_340;
      let anchorLabel = 'Solar System';

      if (isTon618) {
        matrixCenterScratch.copy(TON618_WORLD_POS);
        matrixScale = 115;
        probeMassSolar = 66_000_000_000;
        probeKmPerUnit = 390_000_000_000 / 4.2;
        probeFloorKm = 195_000_000_000;
        anchorLabel = 'TON 618 (66B M☉)';
        const w0 = matrixWellsPool[0];
        w0.x = TON618_WORLD_POS.x;
        w0.y = TON618_WORLD_POS.y;
        w0.z = TON618_WORLD_POS.z;
        w0.massWeight = 34;
        w0.softening = 14;
        matrixWellsActive.push(w0);
      } else if (isExoticHero) {
        const exSpec = EXOTIC_BODIES_BY_ID[curViewMode];
        const heroSpec = getExoticHeroStageSpec(curViewMode);
        matrixCenterScratch.copy(heroSpec.stagePos);
        matrixScale = 56;
        probeMassSolar = exSpec.massSolar;
        probeFloorKm = exSpec.physicalRadiusKm;
        probeKmPerUnit =
          curViewMode === 'stephenson-218'
            ? exSpec.physicalRadiusKm / 8.4
            : exSpec.physicalRadiusKm * 1.45;
        anchorLabel = exSpec.name;

        const wPrim = matrixWellsPool[0];
        wPrim.x = heroSpec.stagePos.x;
        wPrim.y = heroSpec.stagePos.y;
        wPrim.z = heroSpec.stagePos.z;
        wPrim.massWeight = curViewMode === 'stephenson-218' ? 28 : 30;
        wPrim.softening = curViewMode === 'stephenson-218' ? 8.5 : 5.2;
        matrixWellsActive.push(wPrim);

        if (mwStage) {
          const compPos = mwStage.exoticAssemblies[curViewMode].companionGroup.position;
          const wComp = matrixWellsPool[1];
          wComp.x = heroSpec.stagePos.x + compPos.x;
          wComp.y = heroSpec.stagePos.y + compPos.y;
          wComp.z = heroSpec.stagePos.z + compPos.z;
          wComp.massWeight = curViewMode === 'stephenson-218' ? 5.5 : 9.8;
          wComp.softening = 3.2;
          matrixWellsActive.push(wComp);
        }
      } else if (isGalaxy) {
        matrixCenterScratch.copy(MILKY_WAY_TARGET);
        matrixScale = Math.max(125, Math.min(390, camDistOrigin * 0.62));
        probeMassSolar = 4_300_000;
        probeKmPerUnit = 500 * 9.461e12;
        probeFloorKm = 12_700_000;
        anchorLabel = 'Sagittarius A* / Milky Way';

        const wSgr = matrixWellsPool[0];
        wSgr.x = 0;
        wSgr.y = 0;
        wSgr.z = 0;
        wSgr.massWeight = 32;
        wSgr.softening = 10;
        matrixWellsActive.push(wSgr);

        if (mwStage) {
          const wSol = matrixWellsPool[1];
          wSol.x = mwStage.milkyWay.solarSystemMarker.position.x;
          wSol.y = mwStage.milkyWay.solarSystemMarker.position.y;
          wSol.z = mwStage.milkyWay.solarSystemMarker.position.z;
          wSol.massWeight = 4.2;
          wSol.softening = 5.5;
          matrixWellsActive.push(wSol);

          EXOTIC_ORDER.forEach((eId, idx) => {
            const exPos = mwStage.exoticAssemblies[eId].root.position;
            const w = matrixWellsPool[2 + idx];
            w.x = exPos.x;
            w.y = exPos.y;
            w.z = exPos.z;
            w.massWeight = eId === 'stephenson-218' ? 11.5 : eId === 'neutron-star' ? 8.5 : 6.8;
            w.softening = 5.5;
            matrixWellsActive.push(w);
          });
        }
      } else {
        matrixCenterScratch.copy(solarGroup.position);
        matrixScale = 92;
        probeMassSolar = 1.0;
        probeKmPerUnit = 149_597_870.7 / 12;
        probeFloorKm = 696_340;
        anchorLabel = 'Solar System (Sun)';

        const wSun = matrixWellsPool[0];
        wSun.x = solarGroup.position.x;
        wSun.y = solarGroup.position.y;
        wSun.z = solarGroup.position.z;
        wSun.massWeight = 22;
        wSun.softening = 7.5;
        matrixWellsActive.push(wSun);

        PLANET_ORDER.forEach((pId, idx) => {
          const pPos = planets[pId].root.position;
          const w = matrixWellsPool[1 + idx];
          w.x = solarGroup.position.x + pPos.x;
          w.y = solarGroup.position.y + pPos.y;
          w.z = solarGroup.position.z + pPos.z;
          w.massWeight = PLANET_MASS_WEIGHTS[pId] * 1.45;
          w.softening = 3.6;
          matrixWellsActive.push(w);
        });
      }

      let hasCursorHit = false;
      if (inputController.isPointerInsideCanvas() && !inputController.getIsLookDragging()) {
        inputController.raycaster.setFromCamera(scratch.rayMouse, camera);
        scratch.matrixProbePlane.set(scratch.up, -matrixCenterScratch.y);
        if (inputController.raycaster.ray.intersectPlane(scratch.matrixProbePlane, scratch.matrixProbe)) {
          const dFromCenter = scratch.matrixProbe.distanceTo(matrixCenterScratch);
          if (dFromCenter <= matrixScale * 1.45) {
            hasCursorHit = true;
          }
        }
      }

      spacetimeMatrix.update(
        matrixWellsActive,
        matrixWarp,
        matrixScale,
        ambientTime,
        themeIntensity,
        matrixCenterScratch,
        curMatrixMode,
        hasCursorHit ? scratch.matrixProbe : null
      );

      const distUnits = hasCursorHit
        ? Math.max(0.25, scratch.matrixProbe.distanceTo(matrixCenterScratch))
        : isTon618
          ? 8.4
          : isExoticHero
            ? curViewMode === 'stephenson-218'
              ? 10.5
              : 3.4
            : isGalaxy
              ? 53.34
              : 12.0;

      const physDistKm = distUnits * probeKmPerUnit;
      const metric = computeSpacetimeMetricTelemetry(probeMassSolar, physDistKm, probeFloorKm);
      const physLabel = isGalaxy
        ? `${Math.round(distUnits * 500).toLocaleString('en-US')} ly`
        : isTon618
          ? `${Math.round((distUnits / 4.2) * 2600).toLocaleString('en-US')} AU`
          : curViewMode === 'neutron-star' || curViewMode === 'pulsar'
            ? `${physDistKm.toFixed(1)} km`
            : `${(physDistKm / 149_597_870.7).toFixed(2)} AU`;

      latestMatrixProbe = {
        active: true,
        isCursorHover: hasCursorHit,
        distanceUnits: distUnits,
        physicalDistanceLabel: physLabel,
        curvaturePct: metric.curvaturePct,
        escapeVelKmS: metric.escapeVelocityKmS,
        escapeFractionC: metric.escapeFractionC,
        timeDilationFactor: metric.timeDilationFactor,
        anchorLabel,
      };
    } else {
      latestMatrixProbe = null;
    }

    // =======================================================================
    // CAMERA CONTROLS: SEAMLESS FREE-FLY 6-DOF + ORBIT HANDOFF
    // =======================================================================
    if (curCamMode !== prevCamMode) {
      prevCamMode = curCamMode;
      inputController.freeVelocity.set(0, 0, 0);
      if (curCamMode === 'free') {
        controls.enabled = false;
        inputController.syncLookAnglesFromCamera();
        if (document.activeElement instanceof HTMLElement) {
          document.activeElement.blur();
        }
      } else {
        inputController.setIsLookDragging(false);
        if (curSelected) {
          getBodyWorldPos(curSelected, controls.target);
        } else {
          camera.getWorldDirection(scratch.forward);
          const focusDist = Math.max(8, Math.min(180, camera.position.length() * 0.45));
          controls.target.copy(camera.position).addScaledVector(scratch.forward, focusDist);
        }
        controls.enabled = true;
        controls.update();
      }
    }

    if (warpState.active && transitionRef.current.active && transitionRef.current.customPos) {
      warpState.active = false;
      warpStreaksAssembly.warpStreaks.visible = false;
      propsRef.current.onWarpProgress?.({
        active: false,
        progress: 1,
        fromStage: warpState.fromStage,
        toStage: warpState.toStage,
      });
    }

    controls.enabled = curCamMode === 'orbit' && !warpState.active;

    if (warpState.active) {
      warpState.progress = Math.min(1, warpState.progress + rawDt / warpState.duration);
      const u = warpState.progress;
      const s = u * u * (3 - 2 * u);
      const omt = 1 - s;

      resolveStageAnchorAndCam(warpState.toStage, scratch.warpEndTarget, scratch.warpEndCam);

      const p0 = warpState.startPos;
      const ctrl1 = warpState.ctrl1;
      const ctrl2 = warpState.ctrl2;
      const p3 = scratch.warpEndCam;

      scratch.camPos
        .copy(p0)
        .multiplyScalar(omt * omt * omt)
        .addScaledVector(ctrl1, 3 * omt * omt * s)
        .addScaledVector(ctrl2, 3 * omt * s * s)
        .addScaledVector(p3, s * s * s);

      const tRaw = Math.max(0, Math.min(1, (u - 0.18) / 0.56));
      const tLook = tRaw * tRaw * (3 - 2 * tRaw);
      scratch.target.copy(warpState.startTarget).lerp(scratch.warpEndTarget, tLook);

      camera.position.copy(scratch.camPos);
      camera.lookAt(scratch.target);
      controls.target.copy(scratch.target);
      inputController.syncLookAnglesFromCamera();

      camera.getWorldDirection(scratch.forward);
      const warpStrength = Math.pow(Math.sin(Math.PI * u), 1.35);
      warpStreaksAssembly.updateWarpStreaks(
        camera.position,
        scratch.forward,
        warpStrength,
        ambientTime,
        renderer.getPixelRatio()
      );

      if (now - lastWarpEmit >= 80 || u >= 1) {
        lastWarpEmit = now;
        propsRef.current.onWarpProgress?.({
          active: u < 1,
          progress: u,
          fromStage: warpState.fromStage,
          toStage: warpState.toStage,
        });
      }

      if (u >= 1) {
        warpState.active = false;
        if (!transitionRef.current.stellarTargetId && !transitionRef.current.customPos) {
          transitionRef.current.active = false;
          transitionRef.current.protectUntil = undefined;
        }
        warpStreaksAssembly.warpStreaks.visible = false;
        controls.enabled = curCamMode === 'orbit';
        controls.target.copy(scratch.warpEndTarget);
        controls.update();
      }
    } else {
      if (now < handoffStreakUntil) {
        const pulseU = (now - handoffStreakStart) / Math.max(1, handoffStreakUntil - handoffStreakStart);
        camera.getWorldDirection(scratch.forward);
        warpStreaksAssembly.updateWarpStreaks(
          camera.position,
          scratch.forward,
          Math.sin(Math.PI * Math.min(1, Math.max(0, pulseU))) * 0.65,
          ambientTime,
          renderer.getPixelRatio()
        );
      } else if (!(isNeighborhood && nbFlyActive && nbFlyUseStreaks)) {
        warpStreaksAssembly.warpStreaks.visible = false;
      }

      if (curCamMode === 'free' && !transitionRef.current.active) {
        const lookAlpha = 1 - Math.exp(-24 * rawDt);
        const angles = inputController.getLookAngles();
        const nextYaw = angles.yaw + (angles.targetYaw - angles.yaw) * lookAlpha;
        const nextPitch = angles.pitch + (angles.targetPitch - angles.pitch) * lookAlpha;
        inputController.setLookAngles(nextYaw, nextPitch);
        scratch.euler.set(nextPitch, nextYaw, 0, 'YXZ');
        camera.quaternion.setFromEuler(scratch.euler);
      }

      const keysDown = inputController.keysDown;
      const moveForward =
        (keysDown.has('KeyW') || keysDown.has('ArrowUp') ? 1 : 0) -
        (keysDown.has('KeyS') || keysDown.has('ArrowDown') ? 1 : 0);
      const moveRight =
        (keysDown.has('KeyD') || keysDown.has('ArrowRight') ? 1 : 0) -
        (keysDown.has('KeyA') || keysDown.has('ArrowLeft') ? 1 : 0);
      const moveUp =
        (keysDown.has('KeyE') || keysDown.has('PageUp') ? 1 : 0) -
        (keysDown.has('KeyQ') || keysDown.has('PageDown') ? 1 : 0);

      const hasKeyInput = moveForward !== 0 || moveRight !== 0 || moveUp !== 0;

      if (curCamMode === 'free') {
        if (hasKeyInput) {
          transitionRef.current.active = false;
          const boost =
            keysDown.has('ShiftLeft') || keysDown.has('ShiftRight')
              ? 3.2
              : keysDown.has('AltLeft') || keysDown.has('AltRight')
                ? 0.25
                : 1.0;

          camera.getWorldDirection(scratch.forward);
          scratch.right.crossVectors(scratch.forward, scratch.up);
          if (scratch.right.lengthSq() < 1e-6) {
            scratch.right.set(1, 0, 0);
          } else {
            scratch.right.normalize();
          }

          scratch.delta.set(0, 0, 0);
          if (moveForward !== 0) scratch.delta.addScaledVector(scratch.forward, moveForward);
          if (moveRight !== 0) scratch.delta.addScaledVector(scratch.right, moveRight);
          if (moveUp !== 0) scratch.delta.addScaledVector(scratch.up, moveUp);
          if (scratch.delta.lengthSq() > 0) {
            scratch.delta.normalize().multiplyScalar(inputController.getFreeFlySpeed() * boost);
          }

          const accelAlpha = 1 - Math.exp(-9.5 * rawDt);
          inputController.freeVelocity.lerp(scratch.delta, accelAlpha);
        } else {
          const coastAlpha = 1 - Math.exp(-7.5 * rawDt);
          inputController.freeVelocity.multiplyScalar(1 - coastAlpha);
          if (inputController.freeVelocity.lengthSq() < 1e-5) {
            inputController.freeVelocity.set(0, 0, 0);
          }
        }

        if (inputController.freeVelocity.lengthSq() > 0) {
          camera.position.addScaledVector(inputController.freeVelocity, rawDt);
        }
      } else if (hasKeyInput) {
        transitionRef.current.active = false;
        const boost = keysDown.has('ShiftLeft') || keysDown.has('ShiftRight') ? 3.0 : 1.0;
        const step = Math.max(8, camera.position.distanceTo(controls.target) * 0.65) * boost * rawDt;

        camera.getWorldDirection(scratch.forward);
        scratch.right.crossVectors(scratch.forward, scratch.up);
        if (scratch.right.lengthSq() < 1e-6) {
          scratch.right.set(1, 0, 0);
        } else {
          scratch.right.normalize();
        }

        scratch.delta.set(0, 0, 0);
        if (moveForward !== 0) scratch.delta.addScaledVector(scratch.forward, moveForward * step);
        if (moveRight !== 0) scratch.delta.addScaledVector(scratch.right, moveRight * step);
        if (moveUp !== 0) scratch.delta.addScaledVector(scratch.up, moveUp * step);

        camera.position.add(scratch.delta);
        controls.target.add(scratch.delta);
      }

      if (isNeighborhood && nbStage) {
        if (waypointRequestRef.current && waypointRequestRef.current.nonce !== lastWaypointHandled) {
          lastWaypointHandled = waypointRequestRef.current.nonce;
          const wp = waypointRequestRef.current;
          const wpPos = nbStage.setWaypoint(wp.raHours, wp.decDeg, wp.distanceLy);
          const camOffset = wpPos.clone();
          if (camOffset.lengthSq() < 0.01) camOffset.set(2.2, 1.4, 3.2);
          else camOffset.normalize().multiplyScalar(4.2);
          camOffset.y += 1.2;
          transitionRef.current = {
            active: true,
            targetId: null,
            stellarTargetId: null,
            toOverview: false,
            customTarget: wpPos,
            customPos: wpPos.clone().add(camOffset),
          };
          nbFlyActive = false;
        }

        if (transitionRef.current.active) {
          const nextKey = transitionRef.current.customPos
            ? `wp:${lastWaypointHandled}`
            : transitionRef.current.stellarTargetId
              ? `st:${transitionRef.current.stellarTargetId}`
              : 'overview';
          if (!nbFlyActive || nextKey !== nbFlyTargetKey) {
            nbFlyActive = true;
            nbFlyElapsed = 0;
            nbFlyTargetKey = nextKey;
            nbFlyStartPos.copy(camera.position);
            nbFlyStartTarget.copy(controls.target);

            if (transitionRef.current.customPos) {
              if (transitionRef.current.customTarget) {
                nbFlyEndTarget.copy(transitionRef.current.customTarget);
              } else {
                nbFlyEndTarget.set(0, 0, 0);
              }
              nbFlyEndPos.copy(transitionRef.current.customPos);
              nbFlyShouldChime = true;
            } else if (transitionRef.current.stellarTargetId) {
              const asm = nbStage.byId[transitionRef.current.stellarTargetId];
              if (asm) {
                nbFlyEndTarget.copy(asm.root.position);
                const focusDist = nbStage.getRecommendedFocusDistance(asm.entry.id);
                scratch.vec.copy(camera.position).sub(asm.root.position);
                if (scratch.vec.lengthSq() < 0.01) scratch.vec.set(0.55, 0.35, 0.75);
                scratch.vec.normalize();
                nbFlyEndPos.copy(asm.root.position).addScaledVector(scratch.vec, focusDist);
                nbFlyShouldChime = true;
              } else {
                nbFlyActive = false;
                transitionRef.current.active = false;
              }
            } else {
              nbFlyEndTarget.copy(NEIGHBORHOOD_OVERVIEW_TARGET);
              nbFlyEndPos.copy(NEIGHBORHOOD_OVERVIEW_CAM_POS);
              nbFlyShouldChime = false;
            }

            if (nbFlyActive) {
              nbFlyDelta.subVectors(nbFlyEndPos, nbFlyStartPos);
              const chord = nbFlyDelta.length();
              nbFlyDuration = THREE.MathUtils.clamp(1.6 + chord / 180, 1.8, 3.2);
              nbFlyUseStreaks = chord > 35;

              nbFlyCtrlPos.copy(nbFlyStartPos).addScaledVector(nbFlyDelta, 0.5);
              if (chord > 0.5) {
                nbFlySide.crossVectors(nbFlyDelta, scratch.up);
                if (nbFlySide.lengthSq() < 1e-4) nbFlySide.set(1, 0, 0);
                else nbFlySide.normalize();
                nbFlyCtrlPos.addScaledVector(scratch.up, Math.min(42, chord * 0.14));
                nbFlyCtrlPos.addScaledVector(nbFlySide, Math.min(28, chord * 0.09));
              }
            }
          }

          if (nbFlyActive) {
            nbFlyElapsed += rawDt;
            const u = Math.min(1, nbFlyElapsed / nbFlyDuration);
            const eased = u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
            const ome = 1 - eased;
            controls.target.lerpVectors(nbFlyStartTarget, nbFlyEndTarget, eased);
            camera.position
              .copy(nbFlyStartPos)
              .multiplyScalar(ome * ome)
              .addScaledVector(nbFlyCtrlPos, 2 * ome * eased)
              .addScaledVector(nbFlyEndPos, eased * eased);

            if (nbFlyUseStreaks && now >= handoffStreakUntil) {
              camera.getWorldDirection(scratch.forward);
              warpStreaksAssembly.updateWarpStreaks(
                camera.position,
                scratch.forward,
                Math.sin(Math.PI * u) * 0.42,
                ambientTime,
                renderer.getPixelRatio()
              );
            }

            if (curCamMode === 'free') {
              camera.lookAt(controls.target);
              inputController.syncLookAnglesFromCamera();
            }
            if (u >= 1) {
              nbFlyActive = false;
              nbFlyUseStreaks = false;
              nbFlyTargetKey = '';
              transitionRef.current.active = false;
              transitionRef.current.stellarTargetId = null;
              transitionRef.current.customPos = null;
              transitionRef.current.customTarget = null;
              transitionRef.current.protectUntil = undefined;
              if (nbFlyShouldChime) {
                stellarAudio.playFlyToChime();
              }
            }
          }
        } else {
          nbFlyActive = false;
          nbFlyTargetKey = '';
          if (curCamMode === 'orbit' && nbControls.cameraDrift > 0.001 && !hasKeyInput) {
            scratch.delta.subVectors(camera.position, controls.target);
            const angle = rawDt * nbControls.cameraDrift * 0.25;
            const cosA = Math.cos(angle);
            const sinA = Math.sin(angle);
            const nx = scratch.delta.x * cosA - scratch.delta.z * sinA;
            const nz = scratch.delta.x * sinA + scratch.delta.z * cosA;
            scratch.delta.x = nx;
            scratch.delta.z = nz;
            camera.position.copy(controls.target).add(scratch.delta);
          }
        }
      } else if (transitionRef.current.active && transitionRef.current.customPos) {
        nbFlyActive = false;
        const anchor = isTon618
          ? TON618_WORLD_POS
          : isExoticHero
            ? getExoticHeroStageSpec(curViewMode).stagePos
            : isGalaxy
              ? MILKY_WAY_TARGET
              : solarGroup.position;
        scratch.warpA.copy(anchor);
        if (transitionRef.current.customTarget) {
          scratch.warpA.add(transitionRef.current.customTarget);
        }
        scratch.camPos.copy(transitionRef.current.customPos).add(anchor);
        const dampAlpha = 1 - Math.exp(-5.0 * rawDt);
        if (curCamMode === 'orbit') {
          controls.target.lerp(scratch.warpA, dampAlpha);
          camera.position.lerp(scratch.camPos, dampAlpha);
          if (camera.position.distanceTo(scratch.camPos) < 0.25) {
            transitionRef.current.active = false;
          }
        } else {
          camera.position.lerp(scratch.camPos, dampAlpha);
          camera.lookAt(scratch.warpA);
          inputController.syncLookAnglesFromCamera();
          if (camera.position.distanceTo(scratch.camPos) < 0.35) {
            transitionRef.current.active = false;
          }
        }
      } else if (curSelected) {
        getBodyWorldPos(curSelected, scratch.target);

        if (trackedId === curSelected && !transitionRef.current.active) {
          scratch.delta.subVectors(scratch.target, scratch.prevFocus);
          if (curCamMode === 'orbit') {
            controls.target.add(scratch.delta);
            camera.position.add(scratch.delta);
          } else if (
            camera.position.distanceTo(scratch.target) <
            Math.max(12, getRecommendedFocusDistance(curSelected) * 2.5)
          ) {
            camera.position.add(scratch.delta);
          }
        }
        trackedId = curSelected;

        if (transitionRef.current.active && transitionRef.current.targetId === curSelected) {
          const camDist = getRecommendedFocusDistance(curSelected);
          if (curSelected === 'ton618') {
            scratch.camPos.copy(TON618_HERO_CAM_POS);
          } else if (isExoticHero && curSelected === curViewMode) {
            const hSpec = getExoticHeroStageSpec(curViewMode);
            scratch.camPos.copy(hSpec.stagePos).add(hSpec.heroCamOffset);
          } else {
            if (curSelected === 'sun' || curSelected === 'sagittarius-a') {
              scratch.vec.set(0.6, 0.38, 0.85).normalize();
            } else if (curSelected === 'asteroid-belt' || curSelected === 'kuiper-belt') {
              scratch.vec.set(0.25, 0.28, 0.92).normalize();
            } else {
              scratch.vec
                .copy(scratch.target)
                .sub(isGalaxy ? MILKY_WAY_TARGET : solarGroup.position)
                .normalize();
              if (scratch.vec.lengthSq() < 0.01) scratch.vec.set(0, 0, 1);
              scratch.vec2
                .set(
                  scratch.vec.x * 0.72 - scratch.vec.z * 0.69,
                  0.36,
                  scratch.vec.x * 0.69 + scratch.vec.z * 0.72
                )
                .normalize();
              scratch.vec.copy(scratch.vec2);
            }
            scratch.camPos.copy(scratch.target).addScaledVector(scratch.vec, camDist);
          }

          const dampAlpha = 1 - Math.exp(-5.4 * rawDt);

          if (curCamMode === 'orbit') {
            controls.target.lerp(scratch.target, dampAlpha);
            camera.position.lerp(scratch.camPos, dampAlpha);
            if (
              controls.target.distanceTo(scratch.target) < 0.03 &&
              camera.position.distanceTo(scratch.camPos) < 0.06
            ) {
              transitionRef.current.active = false;
            }
          } else {
            camera.position.lerp(scratch.camPos, dampAlpha);
            camera.lookAt(scratch.target);
            inputController.syncLookAnglesFromCamera();
            if (camera.position.distanceTo(scratch.camPos) < 0.15) {
              transitionRef.current.active = false;
            }
          }
        }
      } else {
        trackedId = null;
        if (transitionRef.current.active && transitionRef.current.toOverview) {
          const targetCenter = isTon618
            ? TON618_WORLD_POS
            : isExoticHero
              ? getExoticHeroStageSpec(curViewMode).stagePos
              : isGalaxy
                ? MILKY_WAY_TARGET
                : solarGroup.position;
          if (isTon618) {
            scratch.camPos.copy(TON618_HERO_CAM_POS);
          } else if (isExoticHero) {
            const hSpec = getExoticHeroStageSpec(curViewMode);
            scratch.camPos.copy(hSpec.stagePos).add(hSpec.heroCamOffset);
          } else {
            scratch.camPos.copy(isGalaxy ? MILKY_WAY_CAM_POS : OVERVIEW_CAM_POS);
            if (!isGalaxy) scratch.camPos.add(solarGroup.position);
          }

          const dampAlpha = 1 - Math.exp(-4.5 * rawDt);
          if (curCamMode === 'orbit') {
            controls.target.lerp(targetCenter, dampAlpha);
            camera.position.lerp(scratch.camPos, dampAlpha);
            if (
              controls.target.distanceTo(targetCenter) < 0.1 &&
              camera.position.distanceTo(scratch.camPos) < 0.25
            ) {
              transitionRef.current.active = false;
            }
          } else {
            camera.position.lerp(scratch.camPos, dampAlpha);
            camera.lookAt(targetCenter);
            inputController.syncLookAnglesFromCamera();
            if (camera.position.distanceTo(scratch.camPos) < 0.35) {
              transitionRef.current.active = false;
            }
          }
        }
      }

      if (curCamMode === 'orbit') {
        controls.update();
      }
    }

    // Automatic boundary crossing detection between outer Solar System & Tier 2 Neighborhood (with radial velocity guard)
    if (
      now > handoffCooldownUntil &&
      !warpState.active &&
      !transitionRef.current.active &&
      !nbFlyActive
    ) {
      if (curViewMode === 'solar') {
        const camDistToSun = handoffDirScratch
          .subVectors(camera.position, solarGroup.position)
          .length();
        const movingOutward = prevSolarCamDist > 0 && camDistToSun > prevSolarCamDist + 0.05;
        prevSolarCamDist = camDistToSun;
        prevNbCamDist = 0;

        if (movingOutward && camDistToSun >= SOLAR_TO_NEIGHBORHOOD_ZOOM_THRESHOLD) {
          if (handoffDirScratch.lengthSq() < 1e-4) handoffDirScratch.set(0.4, 0.35, 0.85);
          handoffDirScratch.normalize();
          const eq = eclipticToIcrsVec3(
            handoffDirScratch.x,
            handoffDirScratch.y,
            handoffDirScratch.z
          );
          const dirVec = { x: eq.x, y: eq.y, z: eq.z };
          seamlessHandoffRef.current = {
            active: true,
            toStage: 'neighborhood',
            dirVec,
            targetStellarId: null,
          };
          handoffCooldownUntil = now + 2200;
          propsRef.current.onSolarBridgeHandoff?.('neighborhood', dirVec, null);
        }
      } else if (curViewMode === 'neighborhood') {
        const curStellar = propsRef.current.selectedStellarId;
        const camDistSol = camera.position.length();
        const movingInward = prevNbCamDist > 0 && camDistSol < prevNbCamDist - 0.002;
        prevNbCamDist = camDistSol;
        prevSolarCamDist = 0;

        const nearSolAnchor = curCamMode === 'free' || controls.target.length() < 1.1;
        if (
          movingInward &&
          (!curStellar || curStellar === 'sol') &&
          nearSolAnchor &&
          camDistSol < NEIGHBORHOOD_TO_SOLAR_ZOOM_THRESHOLD
        ) {
          handoffDirScratch.copy(camera.position);
          if (handoffDirScratch.lengthSq() < 1e-4) handoffDirScratch.set(0.4, 0.35, 0.85);
          handoffDirScratch.normalize();
          const ec = icrsToEclipticVec3(
            handoffDirScratch.x,
            handoffDirScratch.y,
            handoffDirScratch.z
          );
          const dirVec = { x: ec.x, y: ec.y, z: ec.z };
          seamlessHandoffRef.current = {
            active: true,
            toStage: 'solar',
            dirVec,
            targetStellarId: null,
          };
          handoffCooldownUntil = now + 2200;
          propsRef.current.onSolarBridgeHandoff?.('solar', dirVec, null);
        }
      } else {
        prevSolarCamDist = 0;
        prevNbCamDist = 0;
      }
    } else {
      prevSolarCamDist = 0;
      prevNbCamDist = 0;
    }

    if (starfield.points.visible) {
      starfield.update(
        camera.position,
        scratch.starAnchorPos,
        ambientTime,
        themeIntensity,
        renderer.getPixelRatio()
      );
    }
    renderFrame();

    if (exportPngNonceRef.current !== lastExportPngHandled) {
      lastExportPngHandled = exportPngNonceRef.current;
      try {
        const dataUrl = renderer.domElement.toDataURL('image/png');
        const link = document.createElement('a');
        link.download = `helios-${curViewMode}-${Date.now()}.png`;
        link.href = dataUrl;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
      } catch {
        // Safe fallback if canvas tainted
      }
    }

    projectAllLabels(
      curSelected,
      hoveredId,
      labelsVis,
      curViewMode,
      constellationsOpacity,
      warpState,
      hoveredStellarId,
      hoveredBridgeId
    );

    if (now - lastHudEmit >= 125) {
      lastHudEmit = now;
      for (const pId of PLANET_ORDER) {
        if (latestStates[pId]) {
          latestPhysics[pId] = computeBodyAstrophysics(pId, latestStates[pId], latestStates);
        }
      }
      if (latestStates.comet) {
        latestPhysics.comet = computeBodyAstrophysics('comet', latestStates.comet, latestStates);
      }
      latestBarycenter = computeSolarBarycenterOffset(latestStates);
      camera.getWorldDirection(scratch.forward);
      const azDeg = (Math.atan2(scratch.forward.x, -scratch.forward.z) * 180) / Math.PI;
      const elDeg = (Math.asin(Math.max(-1, Math.min(1, scratch.forward.y))) * 180) / Math.PI;
      emitTick({
        julianDate: simJd,
        utcDate: julianDateToDate(simJd),
        planetStates: { ...latestStates },
        planetaryPhysics: { ...latestPhysics },
        barycenterOffset: latestBarycenter,
        galacticState: curGalState,
        exoticStates: { ...latestExoticStates },
        matrixProbe: latestMatrixProbe,
        cameraAzimuthDeg: azDeg,
        cameraElevationDeg: elDeg,
        cameraDistanceUnits: camera.position.length(),
      });
    }

    if (isSoftwareGl) {
      afterDraw(tick);
    } else {
      frameId = requestAnimationFrame(tick);
    }
  }

  if (isSoftwareGl) {
    renderFrame();
    projectAllLabels(
      propsRef.current.selectedId,
      null,
      propsRef.current.showLabels,
      propsRef.current.viewMode,
      constellationsOpacity,
      warpState
    );
    afterDraw(tick);
  } else {
    frameId = requestAnimationFrame(tick);
  }

  return () => {
    disposed = true;
    cancelAnimationFrame(frameId);
    clearTimeout(frameId);
  };
}
