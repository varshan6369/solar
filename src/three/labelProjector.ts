import * as THREE from 'three';
import {
  BODY_ORDER,
  CELESTIAL_BODIES,
  CelestialBodyId,
  COMET_ORDER,
  EXOTIC_ORDER,
  isCometId,
  isExoticBodyId,
  isMoonId,
  isSpacecraftId,
  MOONS_BY_ID,
  PLANET_ORDER,
  SPACECRAFT_ORDER,
} from '../astronomy/planetsData';
import { auToSceneRadius } from '../astronomy/ephemeris';
import { getExoticHeroStageSpec } from '../astronomy/galactic';
import { STELLAR_CATALOG } from '../astronomy/stellarCatalog';
import {
  CanvasRuntimeProps,
  isDeepSpaceView,
  SharedScratch,
  SolarSceneHandles,
  TON618_WORLD_POS,
  ViewMode,
  WarpState,
} from './solarTypes';

export interface LabelProjectorContext {
  sceneHandles: SolarSceneHandles;
  propsRef: { current: CanvasRuntimeProps };
  labelRefs: { current: Record<string, HTMLButtonElement | null> };
  stellarLabelRefs: { current: Record<string, HTMLButtonElement | null> };
  stellarBridgeLabelRefs: { current: Record<string, HTMLButtonElement | null> };
  waypointLabelRef: { current: HTMLSpanElement | null };
  constellationLabelRefs: { current: Record<string, HTMLSpanElement | null> };
  scratch: SharedScratch;
}

export function createLabelProjector(ctx: LabelProjectorContext) {
  const {
    sceneHandles,
    propsRef,
    labelRefs,
    stellarLabelRefs,
    stellarBridgeLabelRefs,
    waypointLabelRef,
    constellationLabelRefs,
    scratch,
  } = ctx;
  const {
    container,
    camera,
    solarGroup,
    solarSkyBridge,
    sun,
    planets,
    moonMap,
    comet,
    spacecraft,
    getMilkyWayStage,
    getNeighborhoodStage,
  } = sceneHandles;

  function getBodyWorldPos(id: CelestialBodyId, out: THREE.Vector3): THREE.Vector3 {
    if (id === 'sagittarius-a') {
      return out.set(0, 0, 0);
    }
    if (id === 'ton618') {
      return out.copy(TON618_WORLD_POS);
    }
    if (id === 'solar-galactic') {
      const mw = getMilkyWayStage();
      return mw ? mw.milkyWay.solarSystemMarker.getWorldPosition(out) : out.set(0, 0, 0);
    }
    if (isExoticBodyId(id)) {
      if (propsRef.current.viewMode === id) {
        return out.copy(getExoticHeroStageSpec(id).stagePos);
      }
      const mw = getMilkyWayStage();
      return mw
        ? mw.exoticAssemblies[id].root.getWorldPosition(out)
        : out.copy(getExoticHeroStageSpec(id).stagePos);
    }
    if (id === 'sun') {
      return sun.root.getWorldPosition(out);
    }
    if (id === 'asteroid-belt') {
      return out.set(auToSceneRadius(2.7), 0, 0).add(solarGroup.position);
    }
    if (id === 'kuiper-belt') {
      return out.set(auToSceneRadius(37.5), 0, 0).add(solarGroup.position);
    }
    if (isMoonId(id)) {
      const m = moonMap.get(id);
      if (m) return m.mesh.getWorldPosition(out);
    }
    if (isSpacecraftId(id)) {
      return spacecraft[id].root.getWorldPosition(out);
    }
    if (isCometId(id)) {
      return comet.root.getWorldPosition(out);
    }
    if (id in planets) {
      return planets[id as keyof typeof planets].root.getWorldPosition(out);
    }
    return out.set(0, 0, 0);
  }

  function getRecommendedFocusDistance(id: CelestialBodyId): number {
    if (id === 'sagittarius-a') return 36;
    if (id === 'ton618') return 72;
    if (id === 'solar-galactic') return 22;
    if (isExoticBodyId(id)) {
      if (propsRef.current.viewMode === id) {
        return id === 'stephenson-218' ? 54 : 42;
      }
      return id === 'stephenson-218' ? 14 : 11.5;
    }
    if (id === 'asteroid-belt') return 14;
    if (id === 'kuiper-belt') return 26;
    if (isCometId(id)) return 6.4;
    if (isSpacecraftId(id)) return id === 'voyager1' ? 3.2 : 1.05;
    if (isMoonId(id)) {
      const m = moonMap.get(id);
      return Math.max(0.85, (m?.sceneRadius ?? 0.2) * 5.2);
    }
    const r = CELESTIAL_BODIES[id as keyof typeof CELESTIAL_BODIES]?.sceneRadius ?? 1.0;
    const ringBoost = id === 'saturn' ? 1.85 : id === 'uranus' ? 1.35 : 1.0;
    return Math.max(2.8, r * 4.3 * ringBoost);
  }

  function projectLabel(
    key: string,
    worldPos: THREE.Vector3,
    yOffset: number,
    visible: boolean,
    emphasized: boolean,
    vw: number,
    vh: number
  ) {
    const el = labelRefs.current[key];
    if (!el) return;
    if (!visible) {
      el.style.opacity = '0';
      el.style.pointerEvents = 'none';
      return;
    }
    scratch.vec.copy(worldPos);
    scratch.vec.y += yOffset;
    scratch.vec.project(camera);

    const inFront = scratch.vec.z >= -1 && scratch.vec.z <= 1;
    const px = (scratch.vec.x * 0.5 + 0.5) * vw;
    const py = (-scratch.vec.y * 0.5 + 0.5) * vh;
    const inBounds = px > 24 && px < vw - 24 && py > 52 && py < vh - 96;

    if (inFront && inBounds) {
      el.style.transform = `translate3d(${px.toFixed(1)}px, ${py.toFixed(1)}px, 0) translate(-50%, -100%)`;
      el.style.opacity = emphasized ? '1' : '0.86';
      el.style.pointerEvents = 'auto';
    } else {
      el.style.opacity = '0';
      el.style.pointerEvents = 'none';
    }
  }

  function hideAllStellarBridgeLabels() {
    for (const b of solarSkyBridge.beacons) {
      const el = stellarBridgeLabelRefs.current[b.entry.id];
      if (el) {
        el.style.opacity = '0';
        el.style.pointerEvents = 'none';
      }
    }
  }

  function hideAllStellarLabels() {
    for (const entry of STELLAR_CATALOG) {
      const el = stellarLabelRefs.current[entry.id];
      if (el) {
        el.style.opacity = '0';
        el.style.pointerEvents = 'none';
      }
    }
    if (waypointLabelRef.current) {
      waypointLabelRef.current.style.opacity = '0';
    }
  }

  function projectAllLabels(
    curSelected: CelestialBodyId | null,
    hoveredId: CelestialBodyId | null,
    labelsVis: boolean,
    mode: ViewMode,
    constellOpacity: number,
    warpState: WarpState,
    hoveredStellarId: string | null = null,
    hoveredBridgeId: string | null = null
  ) {
    const vw = container.clientWidth || window.innerWidth;
    const vh = container.clientHeight || window.innerHeight;

    const mwStage = getMilkyWayStage();
    const showConstellationLabels = mode === 'milkyway' && labelsVis && constellOpacity > 0.12 && mwStage !== null;
    if (mwStage) {
      for (const anchor of mwStage.constellations.labelAnchors) {
        const el = constellationLabelRefs.current[anchor.id];
        if (!el) continue;
        if (!showConstellationLabels) {
          el.style.opacity = '0';
          continue;
        }
        scratch.vec.copy(anchor.position).project(camera);
        const inFront = scratch.vec.z >= -1 && scratch.vec.z <= 1;
        const px = (scratch.vec.x * 0.5 + 0.5) * vw;
        const py = (-scratch.vec.y * 0.5 + 0.5) * vh;
        const inBounds = px > 48 && px < vw - 48 && py > 58 && py < vh - 98;
        if (inFront && inBounds) {
          el.style.transform = `translate3d(${px.toFixed(1)}px, ${py.toFixed(1)}px, 0) translate(-50%, -50%)`;
          el.style.opacity = (constellOpacity * 0.78).toFixed(2);
        } else {
          el.style.opacity = '0';
        }
      }
    }

    if (mode !== 'solar' || warpState.active) {
      hideAllStellarBridgeLabels();
    }

    if (mode === 'neighborhood') {
      for (const id of BODY_ORDER) projectLabel(id, scratch.vec, 0, false, false, vw, vh);
      for (const mId of Object.keys(MOONS_BY_ID)) projectLabel(mId, scratch.vec, 0, false, false, vw, vh);
      for (const sId of SPACECRAFT_ORDER) projectLabel(sId, scratch.vec, 0, false, false, vw, vh);
      for (const cId of COMET_ORDER) projectLabel(cId, scratch.vec, 0, false, false, vw, vh);
      projectLabel('sagittarius-a', scratch.vec, 0, false, false, vw, vh);
      projectLabel('solar-galactic', scratch.vec, 0, false, false, vw, vh);
      for (const eId of EXOTIC_ORDER) projectLabel(eId, scratch.vec, 0, false, false, vw, vh);
      projectLabel('ton618', scratch.vec, 0, false, false, vw, vh);

      const nb = getNeighborhoodStage();
      const nbControls = propsRef.current.neighborhoodControls;
      const curStellar = propsRef.current.selectedStellarId;
      const showTier2 = nbControls.showLabels && (!warpState.active || warpState.progress > 0.72);

      for (const entry of STELLAR_CATALOG) {
        const el = stellarLabelRefs.current[entry.id];
        if (!el) continue;
        const isSel = curStellar === entry.id;
        const isHov = hoveredStellarId === entry.id;
        const inRange = entry.distanceLy <= nbControls.labelRangeLy || isSel || isHov;
        if (!showTier2 || !inRange) {
          el.style.opacity = '0';
          el.style.pointerEvents = 'none';
          continue;
        }
        const asm = nb?.byId[entry.id];
        const yOff = (asm ? asm.baseVisualRadius : 0.4) * nbControls.starSize + 0.55;
        scratch.vec.set(entry.positionLy.x, entry.positionLy.y + yOff, entry.positionLy.z);
        scratch.vec.project(camera);
        const inFront = scratch.vec.z >= -1 && scratch.vec.z <= 1;
        const px = (scratch.vec.x * 0.5 + 0.5) * vw;
        const py = (-scratch.vec.y * 0.5 + 0.5) * vh;
        const inBounds = px > 24 && px < vw - 24 && py > 52 && py < vh - 96;
        if (inFront && inBounds) {
          el.style.transform = `translate3d(${px.toFixed(1)}px, ${py.toFixed(1)}px, 0) translate(-50%, -100%)`;
          el.style.opacity = isSel || isHov ? '1' : '0.88';
          el.style.pointerEvents = 'auto';
        } else {
          el.style.opacity = '0';
          el.style.pointerEvents = 'none';
        }
      }

      if (waypointLabelRef.current) {
        if (nb && nb.waypointGroup.visible && showTier2) {
          scratch.vec.copy(nb.waypointGroup.position);
          scratch.vec.y += 1.05;
          scratch.vec.project(camera);
          const inFront = scratch.vec.z >= -1 && scratch.vec.z <= 1;
          const px = (scratch.vec.x * 0.5 + 0.5) * vw;
          const py = (-scratch.vec.y * 0.5 + 0.5) * vh;
          const inBounds = px > 24 && px < vw - 24 && py > 52 && py < vh - 96;
          if (inFront && inBounds) {
            waypointLabelRef.current.style.transform = `translate3d(${px.toFixed(1)}px, ${py.toFixed(1)}px, 0) translate(-50%, -100%)`;
            waypointLabelRef.current.style.opacity = '0.95';
          } else {
            waypointLabelRef.current.style.opacity = '0';
          }
        } else {
          waypointLabelRef.current.style.opacity = '0';
        }
      }
      return;
    }

    hideAllStellarLabels();

    if (isDeepSpaceView(mode)) {
      for (const id of BODY_ORDER) projectLabel(id, scratch.vec, 0, false, false, vw, vh);
      for (const mId of Object.keys(MOONS_BY_ID)) projectLabel(mId, scratch.vec, 0, false, false, vw, vh);
      for (const sId of SPACECRAFT_ORDER) projectLabel(sId, scratch.vec, 0, false, false, vw, vh);
      for (const cId of COMET_ORDER) projectLabel(cId, scratch.vec, 0, false, false, vw, vh);
      projectLabel('sagittarius-a', scratch.vec, 0, false, false, vw, vh);
      projectLabel('solar-galactic', scratch.vec, 0, false, false, vw, vh);
      for (const eId of EXOTIC_ORDER) {
        if (eId !== mode) projectLabel(eId, scratch.vec, 0, false, false, vw, vh);
      }
      if (mode !== 'ton618') projectLabel('ton618', scratch.vec, 0, false, false, vw, vh);

      const activeTargetId: CelestialBodyId = mode;
      getBodyWorldPos(activeTargetId, scratch.vec2);
      const yOff = mode === 'ton618' ? 11 : mode === 'stephenson-218' ? 12 : 9;
      projectLabel(
        activeTargetId,
        scratch.vec2,
        yOff,
        labelsVis && (!warpState.active || warpState.progress > 0.72),
        curSelected === activeTargetId,
        vw,
        vh
      );
      return;
    }

    if (mode === 'milkyway') {
      for (const id of BODY_ORDER) projectLabel(id, scratch.vec, 0, false, false, vw, vh);
      for (const mId of Object.keys(MOONS_BY_ID)) projectLabel(mId, scratch.vec, 0, false, false, vw, vh);
      for (const sId of SPACECRAFT_ORDER) projectLabel(sId, scratch.vec, 0, false, false, vw, vh);
      for (const cId of COMET_ORDER) projectLabel(cId, scratch.vec, 0, false, false, vw, vh);
      projectLabel('ton618', scratch.vec, 0, false, false, vw, vh);

      getBodyWorldPos('sagittarius-a', scratch.vec2);
      projectLabel('sagittarius-a', scratch.vec2, 3.2, labelsVis, curSelected === 'sagittarius-a', vw, vh);

      getBodyWorldPos('solar-galactic', scratch.vec2);
      projectLabel('solar-galactic', scratch.vec2, 4.4, labelsVis, curSelected === 'solar-galactic', vw, vh);

      for (const eId of EXOTIC_ORDER) {
        getBodyWorldPos(eId, scratch.vec2);
        projectLabel(
          eId,
          scratch.vec2,
          eId === 'stephenson-218' ? 3.5 : 3.0,
          labelsVis,
          curSelected === eId || hoveredId === eId,
          vw,
          vh
        );
      }
      return;
    }

    projectLabel('sagittarius-a', scratch.vec, 0, false, false, vw, vh);
    projectLabel('solar-galactic', scratch.vec, 0, false, false, vw, vh);
    projectLabel('ton618', scratch.vec, 0, false, false, vw, vh);
    for (const eId of EXOTIC_ORDER) projectLabel(eId, scratch.vec, 0, false, false, vw, vh);

    for (const id of BODY_ORDER) {
      getBodyWorldPos(id, scratch.vec2);
      const radius = CELESTIAL_BODIES[id].sceneRadius;
      projectLabel(
        id,
        scratch.vec2,
        radius + (id === 'sun' ? 2.4 : 0.85),
        labelsVis,
        curSelected === id || hoveredId === id,
        vw,
        vh
      );
    }

    for (const cId of COMET_ORDER) {
      getBodyWorldPos(cId, scratch.vec2);
      projectLabel(
        cId,
        scratch.vec2,
        1.15,
        labelsVis,
        curSelected === cId || hoveredId === cId,
        vw,
        vh
      );
    }

    for (const id of PLANET_ORDER) {
      const pPos = planets[id].root.getWorldPosition(scratch.vec2);
      const distToPlanet = camera.position.distanceTo(pPos);
      const showParentMoons =
        labelsVis &&
        (distToPlanet < 32 ||
          curSelected === id ||
          (curSelected !== null && isMoonId(curSelected) && MOONS_BY_ID[curSelected].parentId === id));
      for (const m of planets[id].moons) {
        m.mesh.getWorldPosition(scratch.target);
        projectLabel(
          m.id,
          scratch.target,
          m.sceneRadius + 0.35,
          showParentMoons,
          curSelected === m.id || hoveredId === m.id,
          vw,
          vh
        );
      }
    }

    for (const sId of SPACECRAFT_ORDER) {
      const sPos = spacecraft[sId].root.getWorldPosition(scratch.target);
      const distToCraft = camera.position.distanceTo(sPos);
      const showCraft =
        labelsVis && (distToCraft < 36 || curSelected === sId || (sId === 'voyager1' && distToCraft < 160));
      projectLabel(
        sId,
        sPos,
        sId === 'voyager1' ? 2.4 : 0.45,
        showCraft,
        curSelected === sId || hoveredId === sId,
        vw,
        vh
      );
    }

    const bridgeVis = solarSkyBridge.getVisibility();
    if (!labelsVis || bridgeVis <= 0.12 || warpState.active) {
      hideAllStellarBridgeLabels();
    } else {
      for (const b of solarSkyBridge.beacons) {
        const el = stellarBridgeLabelRefs.current[b.entry.id];
        if (!el) continue;
        scratch.vec.copy(solarGroup.position).add(b.localPos);
        scratch.vec.y += b.baseScale * 1.9 + 5.5;
        scratch.vec.project(camera);
        const inFront = scratch.vec.z >= -1 && scratch.vec.z <= 1;
        const px = (scratch.vec.x * 0.5 + 0.5) * vw;
        const py = (-scratch.vec.y * 0.5 + 0.5) * vh;
        const inBounds = px > 24 && px < vw - 24 && py > 52 && py < vh - 96;
        if (inFront && inBounds) {
          el.style.transform = `translate3d(${px.toFixed(1)}px, ${py.toFixed(1)}px, 0) translate(-50%, -100%)`;
          el.style.opacity =
            hoveredBridgeId === b.entry.id ? '1' : (bridgeVis * 0.9).toFixed(2);
          el.style.pointerEvents = 'auto';
        } else {
          el.style.opacity = '0';
          el.style.pointerEvents = 'none';
        }
      }
    }
  }

  return {
    getBodyWorldPos,
    getRecommendedFocusDistance,
    projectAllLabels,
  };
}
