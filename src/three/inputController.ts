import * as THREE from 'three';
import {
  CelestialBodyId,
  PLANET_ORDER,
  SPACECRAFT_ORDER,
} from '../astronomy/planetsData';
import { NAKED_EYE_MAG_LIMIT, STELLAR_CATALOG_BY_ID } from '../astronomy/stellarCatalog';
import { stellarAudio } from './stellarAudio';
import {
  CanvasRuntimeProps,
  isExoticView,
  SeamlessHandoffState,
  SharedScratch,
  SolarSceneHandles,
  TransitionState,
} from './solarTypes';

export interface InputControllerContext {
  sceneHandles: SolarSceneHandles;
  propsRef: { current: CanvasRuntimeProps };
  transitionRef: { current: TransitionState };
  seamlessHandoffRef: { current: SeamlessHandoffState };
  hoveredLabelRef: { current: CelestialBodyId | null };
  hoveredStellarLabelRef: { current: string | null };
  hoveredBridgeLabelRef: { current: string | null };
  hoveredCloudLabelRef: { current: string | null };
  suppressLabelClickRef: { current: boolean };
  onHoveredBodyChange: (id: CelestialBodyId | null) => void;
  onHoveredStellarChange: (id: string | null) => void;
  onHoveredBridgeChange: (id: string | null) => void;
  onHoveredGasCloudChange: (id: string | null) => void;
  onHoveredLocalBodyChange?: (
    info: { id: string; name: string; sub: string; accent: string } | null
  ) => void;
  scratch: SharedScratch;
}

export interface InputController {
  keysDown: Set<string>;
  freeVelocity: THREE.Vector3;
  raycaster: THREE.Raycaster;
  getFreeFlySpeed: () => number;
  setFreeFlySpeed: (speed: number) => void;
  getIsLookDragging: () => boolean;
  setIsLookDragging: (dragging: boolean) => void;
  getLookAngles: () => { yaw: number; pitch: number; targetYaw: number; targetPitch: number };
  setLookAngles: (yaw: number, pitch: number) => void;
  syncLookAnglesFromCamera: () => void;
  isPointerInsideCanvas: () => boolean;
  pollHover: (now: number) => CelestialBodyId | null;
  getHoveredStellarId: () => string | null;
  getHoveredBridgeId: () => string | null;
  getHoveredGasCloudId: () => string | null;
  getHoveredLocalBodyId: () => string | null;
  dispose: () => void;
}

export function createInputController(ctx: InputControllerContext): InputController {
  const {
    sceneHandles,
    propsRef,
    transitionRef,
    seamlessHandoffRef,
    hoveredLabelRef,
    hoveredStellarLabelRef,
    hoveredBridgeLabelRef,
    hoveredCloudLabelRef,
    suppressLabelClickRef,
    onHoveredBodyChange,
    onHoveredStellarChange,
    onHoveredBridgeChange,
    onHoveredGasCloudChange,
    onHoveredLocalBodyChange,
    scratch,
  } = ctx;

  const {
    container,
    viewportEl,
    canvas,
    camera,
    solarGroup,
    planets,
    planetInteractables,
    spacecraft,
    getMilkyWayStage,
    getTon618Stage,
    getNeighborhoodStage,
  } = sceneHandles;

  const keysDown = new Set<string>();
  let freeFlySpeed = 28;
  const freeVelocity = new THREE.Vector3();
  let isLookDragging = false;
  let lookYaw = 0;
  let lookPitch = -0.35;
  let targetLookYaw = 0;
  let targetLookPitch = -0.35;
  let prevPointerX = 0;
  let prevPointerY = 0;
  let pointerDownX = 0;
  let pointerDownY = 0;

  const syncLookAnglesFromCamera = () => {
    scratch.euler.setFromQuaternion(camera.quaternion, 'YXZ');
    lookYaw = scratch.euler.y;
    lookPitch = Math.max(-Math.PI * 0.48, Math.min(Math.PI * 0.48, scratch.euler.x));
    targetLookYaw = lookYaw;
    targetLookPitch = lookPitch;
  };
  syncLookAnglesFromCamera();

  const onKeyDown = (e: KeyboardEvent) => {
    stellarAudio.unlock();
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
    keysDown.add(e.code);
  };
  const onKeyUp = (e: KeyboardEvent) => {
    keysDown.delete(e.code);
  };
  const onWindowBlur = () => {
    keysDown.clear();
    isLookDragging = false;
  };
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', onWindowBlur);

  const raycaster = new THREE.Raycaster();
  let rayHoveredId: CelestialBodyId | null = null;
  let rayHoveredStellarId: string | null = null;
  let rayHoveredBridgeId: string | null = null;
  let rayHoveredCloudId: string | null = null;
  let rayHoveredLocalBody: { id: string; name: string; sub: string; accent: string } | null = null;
  let lastEmittedHover: CelestialBodyId | null = null;
  let lastEmittedStellarHover: string | null = null;
  let lastEmittedBridgeHover: string | null = null;
  let lastEmittedCloudHover: string | null = null;
  let lastEmittedLocalBodyId: string | null = null;
  let pointerInsideCanvas = false;
  let hoverDirty = false;
  let lastHoverCheck = 0;
  let pointerButtons = 0;

  const updateRayMouse = (e: PointerEvent) => {
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    scratch.rayMouse.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    scratch.rayMouse.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
  };

  function getActiveInteractables(): THREE.Object3D[] {
    const m = propsRef.current.viewMode;
    if (m === 'neighborhood') {
      const nb = getNeighborhoodStage();
      if (!nb) return [];
      const list: THREE.Object3D[] = [];
      for (const obj of nb.localInteractables) {
        if (obj.visible) list.push(obj);
      }
      for (const obj of nb.interactables) list.push(obj);
      if (propsRef.current.neighborhoodControls.showGasClouds) {
        for (const obj of nb.gasCloudInteractables) list.push(obj);
      }
      return list;
    }
    if (m === 'milkyway') {
      const mw = getMilkyWayStage();
      return mw ? mw.milkyWayInteractables : [];
    }
    if (m === 'ton618') {
      const t6 = getTon618Stage();
      return t6 ? t6.ton618Interactables : [];
    }
    if (isExoticView(m)) {
      const mw = getMilkyWayStage();
      return mw ? [mw.exoticAssemblies[m].heroHitProxy] : [];
    }
    const list: THREE.Object3D[] = [];
    for (const id of PLANET_ORDER) {
      const pPos = planets[id].root.getWorldPosition(scratch.vec);
      const camDist = camera.position.distanceTo(pPos);
      if (camDist < 42 || propsRef.current.selectedId === id) {
        for (const moon of planets[id].moons) {
          list.push(moon.hitProxy);
        }
      }
    }
    for (const sId of SPACECRAFT_ORDER) {
      const sPos = spacecraft[sId].root.getWorldPosition(scratch.vec);
      if (camera.position.distanceTo(sPos) < 48 || propsRef.current.selectedId === sId) {
        list.push(spacecraft[sId].hitProxy);
      }
    }
    for (const obj of planetInteractables) {
      list.push(obj);
    }
    const nb = getNeighborhoodStage();
    const solarDist = camera.position.distanceTo(solarGroup.position);
    if (nb && nb.root.visible && solarDist >= 310) {
      for (const obj of nb.interactables) {
        const sid = obj.userData.stellarId as string | undefined;
        if (!sid || sid === 'sol') continue;
        const entry = STELLAR_CATALOG_BY_ID[sid];
        if (solarDist < 430 && (!entry || entry.apparentMagFromSol > NAKED_EYE_MAG_LIMIT)) continue;
        list.push(obj);
      }
    }
    return list;
  }

  const onPointerDown = (e: PointerEvent) => {
    stellarAudio.unlock();
    pointerDownX = e.clientX;
    pointerDownY = e.clientY;
    prevPointerX = e.clientX;
    prevPointerY = e.clientY;
    pointerButtons = e.buttons;
    suppressLabelClickRef.current = false;
    canvas.focus({ preventScroll: true });

    if (propsRef.current.cameraMode === 'free' && (e.button === 0 || e.button === 2)) {
      isLookDragging = true;
      transitionRef.current.active = false;
      syncLookAnglesFromCamera();
      canvas.style.cursor = 'crosshair';
    }
  };

  const onPointerMove = (e: PointerEvent) => {
    pointerButtons = e.buttons;
    if (isLookDragging && propsRef.current.cameraMode === 'free') {
      const dx = e.clientX - prevPointerX;
      const dy = e.clientY - prevPointerY;
      prevPointerX = e.clientX;
      prevPointerY = e.clientY;
      if (Math.hypot(e.clientX - pointerDownX, e.clientY - pointerDownY) > 4) {
        suppressLabelClickRef.current = true;
      }
      targetLookYaw -= dx * 0.0038;
      targetLookPitch = Math.max(
        -Math.PI * 0.48,
        Math.min(Math.PI * 0.48, targetLookPitch - dy * 0.0038)
      );
      return;
    }

    if (e.target !== canvas) {
      pointerInsideCanvas = false;
      hoverDirty = false;
      rayHoveredId = null;
      return;
    }

    pointerInsideCanvas = true;
    updateRayMouse(e);
    hoverDirty = true;
  };

  const onPointerLeave = () => {
    pointerInsideCanvas = false;
    hoverDirty = false;
    rayHoveredId = null;
    rayHoveredStellarId = null;
    rayHoveredBridgeId = null;
    rayHoveredCloudId = null;
    rayHoveredLocalBody = null;
  };

  const onPointerUp = (e: PointerEvent) => {
    pointerButtons = e.buttons;
    const wasDragging = isLookDragging;
    if (isLookDragging) {
      isLookDragging = false;
      canvas.style.cursor = propsRef.current.cameraMode === 'free' ? 'crosshair' : 'grab';
    }
    if (e.target !== canvas) return;
    if (wasDragging && e.button === 2) return;

    const dist = Math.hypot(e.clientX - pointerDownX, e.clientY - pointerDownY);
    if (dist > 6) return;

    updateRayMouse(e);
    raycaster.setFromCamera(scratch.rayMouse, camera);
    const hits = raycaster.intersectObjects(getActiveInteractables(), false);
    if (hits.length > 0) {
      if (propsRef.current.viewMode === 'neighborhood') {
        const localHit = hits.find((h) => typeof h.object.userData.localBodyId === 'string');
        if (localHit) {
          const localId = localHit.object.userData.localBodyId as string;
          const parentId = localHit.object.userData.stellarId as string;
          propsRef.current.onSelectLocalBody(localId, parentId);
          return;
        }
        const stellarHit = hits.find((h) => typeof h.object.userData.stellarId === 'string');
        if (stellarHit) {
          propsRef.current.onSelectStellarId(stellarHit.object.userData.stellarId as string);
        }
      } else {
        const stellarHit = hits.find((h) => typeof h.object.userData.stellarId === 'string');
        const stellarId = stellarHit?.object.userData.stellarId as string | undefined;
        if (stellarId && stellarId !== 'sol' && propsRef.current.viewMode === 'solar') {
          scratch.delta.subVectors(camera.position, solarGroup.position);
          if (scratch.delta.lengthSq() < 1e-4) scratch.delta.set(0.4, 0.35, 0.85);
          scratch.delta.normalize();
          const dirVec = { x: scratch.delta.x, y: scratch.delta.y, z: scratch.delta.z };
          seamlessHandoffRef.current = {
            active: true,
            toStage: 'neighborhood',
            dirVec,
            targetStellarId: stellarId,
            preserveView: false,
          };
          propsRef.current.onSolarBridgeHandoff?.('neighborhood', dirVec, stellarId, false);
          return;
        }
        const hitId = hits[0].object.userData.bodyId as CelestialBodyId;
        if (hitId) {
          propsRef.current.onSelectBody(hitId);
        }
      }
    }
  };

  const onWheel = (e: WheelEvent) => {
    if (propsRef.current.cameraMode === 'free') {
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.18 : 1 / 1.18;
      freeFlySpeed = Math.max(0.5, Math.min(240, freeFlySpeed * factor));
      propsRef.current.onFlySpeedChange?.(freeFlySpeed);
    }
  };

  const onContextMenu = (e: MouseEvent) => {
    e.preventDefault();
  };

  canvas.style.cursor = 'grab';
  viewportEl.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointerleave', onPointerLeave);
  viewportEl.addEventListener('contextmenu', onContextMenu);
  window.addEventListener('pointermove', onPointerMove);
  window.addEventListener('pointerup', onPointerUp);
  viewportEl.addEventListener('wheel', onWheel, { passive: false });

  const handleResize = () => {
    const w = container.clientWidth || window.innerWidth;
    const h = container.clientHeight || window.innerHeight;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    sceneHandles.renderer.setSize(w, h);
    if (sceneHandles.composer) sceneHandles.composer.setSize(w, h);
    if (sceneHandles.bloomPass) sceneHandles.bloomPass.resolution.set(w, h);
  };
  const resizeObs = new ResizeObserver(handleResize);
  resizeObs.observe(container);

  const pollHover = (now: number): CelestialBodyId | null => {
    const isNeighborhood = propsRef.current.viewMode === 'neighborhood';
    const isSolar = propsRef.current.viewMode === 'solar';
    if (pointerInsideCanvas && !isLookDragging && pointerButtons === 0 && (hoverDirty || now - lastHoverCheck >= 95)) {
      hoverDirty = false;
      lastHoverCheck = now;
      raycaster.setFromCamera(scratch.rayMouse, camera);
      const hits = raycaster.intersectObjects(getActiveInteractables(), false);
      if (isNeighborhood) {
        rayHoveredId = null;
        rayHoveredBridgeId = null;
        const localHit = hits.find((h) => typeof h.object.userData.localBodyId === 'string');
        const stellarHit = hits.find((h) => typeof h.object.userData.stellarId === 'string');
        const cloudHit = hits.find((h) => typeof h.object.userData.gasCloudId === 'string');
        if (localHit) {
          const ud = localHit.object.userData;
          rayHoveredLocalBody = {
            id: ud.localBodyId as string,
            name: (ud.localBodyName as string) || (ud.localBodyId as string),
            sub: (ud.localBodyClass as string) || 'Cluster Member',
            accent: (ud.localBodyAccent as string) || '#2DD4BF',
          };
          rayHoveredStellarId = null;
          rayHoveredCloudId = null;
        } else {
          rayHoveredLocalBody = null;
          rayHoveredStellarId = stellarHit ? (stellarHit.object.userData.stellarId as string) : null;
          rayHoveredCloudId = !stellarHit && cloudHit ? (cloudHit.object.userData.gasCloudId as string) : null;
        }
      } else {
        rayHoveredStellarId = null;
        rayHoveredCloudId = null;
        rayHoveredLocalBody = null;
        const firstHit = hits[0]?.object;
        const bridgeId = firstHit?.userData.stellarId as string | undefined;
        if (isSolar && bridgeId && bridgeId !== 'sol') {
          rayHoveredBridgeId = bridgeId;
          rayHoveredId = null;
        } else {
          rayHoveredBridgeId = null;
          rayHoveredId = (firstHit?.userData.bodyId as CelestialBodyId) ?? null;
        }
      }
    } else if (!pointerInsideCanvas) {
      rayHoveredId = null;
      rayHoveredStellarId = null;
      rayHoveredBridgeId = null;
      rayHoveredCloudId = null;
      rayHoveredLocalBody = null;
    }

    const hoveredId = isNeighborhood ? null : (hoveredLabelRef.current ?? rayHoveredId);
    if (hoveredId !== lastEmittedHover) {
      lastEmittedHover = hoveredId;
      onHoveredBodyChange(hoveredId);
    }

    const hoveredStellarId = isNeighborhood ? (hoveredStellarLabelRef.current ?? rayHoveredStellarId) : null;
    if (hoveredStellarId !== lastEmittedStellarHover) {
      lastEmittedStellarHover = hoveredStellarId;
      onHoveredStellarChange(hoveredStellarId);
    }

    const hoveredBridgeId = isSolar ? (hoveredBridgeLabelRef.current ?? rayHoveredBridgeId) : null;
    if (hoveredBridgeId !== lastEmittedBridgeHover) {
      lastEmittedBridgeHover = hoveredBridgeId;
      onHoveredBridgeChange(hoveredBridgeId);
    }

    const hoveredCloudId = isNeighborhood ? (hoveredCloudLabelRef.current ?? rayHoveredCloudId) : null;
    if (hoveredCloudId !== lastEmittedCloudHover) {
      lastEmittedCloudHover = hoveredCloudId;
      onHoveredGasCloudChange(hoveredCloudId);
    }

    const curLocalId = isNeighborhood ? (rayHoveredLocalBody?.id ?? null) : null;
    if (curLocalId !== lastEmittedLocalBodyId) {
      lastEmittedLocalBodyId = curLocalId;
      onHoveredLocalBodyChange?.(isNeighborhood ? rayHoveredLocalBody : null);
    }

    if (!isLookDragging) {
      canvas.style.cursor = (hoveredId || hoveredStellarId || hoveredBridgeId || hoveredCloudId || curLocalId)
        ? 'pointer'
        : propsRef.current.cameraMode === 'free'
          ? 'crosshair'
          : 'grab';
    }
    return hoveredId;
  };

  const dispose = () => {
    resizeObs.disconnect();
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('keyup', onKeyUp);
    window.removeEventListener('blur', onWindowBlur);
    viewportEl.removeEventListener('pointerdown', onPointerDown);
    canvas.removeEventListener('pointerleave', onPointerLeave);
    viewportEl.removeEventListener('contextmenu', onContextMenu);
    window.removeEventListener('pointermove', onPointerMove);
    window.removeEventListener('pointerup', onPointerUp);
    viewportEl.removeEventListener('wheel', onWheel);
  };

  return {
    keysDown,
    freeVelocity,
    raycaster,
    getFreeFlySpeed: () => freeFlySpeed,
    setFreeFlySpeed: (speed: number) => {
      freeFlySpeed = speed;
    },
    getIsLookDragging: () => isLookDragging,
    setIsLookDragging: (dragging: boolean) => {
      isLookDragging = dragging;
    },
    getLookAngles: () => ({
      yaw: lookYaw,
      pitch: lookPitch,
      targetYaw: targetLookYaw,
      targetPitch: targetLookPitch,
    }),
    setLookAngles: (yaw: number, pitch: number) => {
      lookYaw = yaw;
      lookPitch = pitch;
    },
    syncLookAnglesFromCamera,
    isPointerInsideCanvas: () => pointerInsideCanvas,
    pollHover,
    getHoveredStellarId: () =>
      propsRef.current.viewMode === 'neighborhood'
        ? (hoveredStellarLabelRef.current ?? rayHoveredStellarId)
        : null,
    getHoveredBridgeId: () =>
      propsRef.current.viewMode === 'solar'
        ? (hoveredBridgeLabelRef.current ?? rayHoveredBridgeId)
        : null,
    getHoveredGasCloudId: () =>
      propsRef.current.viewMode === 'neighborhood'
        ? (hoveredCloudLabelRef.current ?? rayHoveredCloudId)
        : null,
    getHoveredLocalBodyId: () =>
      propsRef.current.viewMode === 'neighborhood' ? (rayHoveredLocalBody?.id ?? null) : null,
    dispose,
  };
}
