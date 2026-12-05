import * as THREE from 'three';
import { OBLIQUITY_J2000_RAD, radecToVec3 } from '../astronomy/coords';
import { NAKED_EYE_MAG_LIMIT, STELLAR_CATALOG_BY_ID } from '../astronomy/stellarCatalog';
import { buildRealGasCloudAssemblies, GasCloudsBuildResult } from './gasCloudModels';
import { checkRepoAssetExists } from './repoAssets';
import { stellarAudio } from './stellarAudio';
import {
  buildStellarNeighborhoodAssemblies,
  NeighborhoodControlsState,
  StellarBodyAssembly,
} from './stellarModels';

export const NEIGHBORHOOD_SCALE_RINGS_LY = [10, 25, 50, 100, 250, 500, 1000] as const;
export const CLUSTER_CAPTURE_RADIUS_LY = 1.65;
export const CLUSTER_ESCAPE_RADIUS_LY = 2.45;

export const NEIGHBORHOOD_OVERVIEW_CAM_POS = new THREE.Vector3(16, 18, 28);
export const NEIGHBORHOOD_OVERVIEW_TARGET = new THREE.Vector3(0, 0, 0);

// Bright J2000 stars strictly for the optional decorative backdrop toggle
const HYG_BRIGHT_ANCHORS: ReadonlyArray<readonly [number, number, number, number]> = [
  [6.7525, -16.7161, -1.46, 0.0],
  [6.3992, -52.6957, -0.74, 0.15],
  [14.6601, -60.8351, -0.01, 0.71],
  [14.2610, 19.1824, -0.05, 1.23],
  [18.6156, 38.7837, 0.03, 0.0],
  [5.2782, 45.998, 0.08, 0.8],
  [5.2423, -8.2016, 0.13, -0.03],
  [7.6550, 5.225, 0.34, 0.42],
  [5.9195, 7.4071, 0.42, 1.85],
  [1.6286, -57.2368, 0.46, -0.16],
  [14.0637, -60.373, 0.61, -0.23],
  [19.8464, 8.8683, 0.76, 0.22],
  [12.4433, -63.0991, 0.77, -0.24],
  [4.5987, 16.5093, 0.86, 1.54],
  [16.4901, -26.432, 0.96, 1.83],
  [13.4199, -11.1613, 0.97, -0.23],
  [7.7553, 28.0262, 1.14, 1.0],
  [22.9608, -29.6222, 1.16, 0.09],
  [20.6905, 45.2803, 1.25, 0.09],
  [12.7953, -59.6888, 1.25, -0.23],
  [10.1395, 11.9672, 1.35, -0.11],
  [6.9771, -28.9721, 1.5, -0.21],
  [7.5767, 31.8883, 1.58, 0.03],
  [17.5601, -37.1038, 1.62, -0.22],
  [5.4189, 6.3497, 1.64, -0.22],
  [5.4382, 28.6074, 1.65, -0.13],
  [5.6036, -1.2019, 1.69, -0.18],
  [22.1372, -46.961, 1.74, -0.13],
  [12.9005, 55.9598, 1.77, -0.02],
  [11.0621, 61.751, 1.79, 1.07],
  [2.5303, 89.2641, 1.98, 0.6],
];

export interface NeighborhoodStageHandles {
  root: THREE.Group;
  scaleRingsGroup: THREE.Group;
  decorativeBackdropPoints: THREE.Points;
  gasClouds: GasCloudsBuildResult;
  waypointGroup: THREE.Group;
  sharedSphereGeometry: THREE.SphereGeometry;
  assemblies: StellarBodyAssembly[];
  byId: Record<string, StellarBodyAssembly>;
  interactables: THREE.Object3D[];
  localInteractables: THREE.Object3D[];
  gasCloudInteractables: THREE.Object3D[];
  setWaypoint: (raHours: number, decDeg: number, distanceLy: number) => THREE.Vector3;
  clearWaypoint: () => void;
  setLightsEnabled: (enabled: boolean) => void;
  getRecommendedFocusDistance: (id: string) => number;
  getLocalMemberWorldPos: (stellarId: string, localBodyId: string, out: THREE.Vector3) => boolean;
  getLocalMemberFocusDistance: (stellarId: string, localBodyId: string) => number;
  update: (
    dtSim: number,
    rawDt: number,
    ambientTime: number,
    localCameraPos: THREE.Vector3,
    controls: NeighborhoodControlsState,
    selectedStellarId: string | null,
    hoveredStellarId: string | null,
    visibilityGain?: number,
    hoveredCloudId?: string | null,
    selectedLocalBodyId?: string | null,
    hoveredLocalBodyId?: string | null,
    solarCamDistSun?: number
  ) => void;
  dispose: () => void;
}

export function createNeighborhoodStage(): NeighborhoodStageHandles {
  const root = new THREE.Group();
  root.name = 'stellar-neighborhood-stage';
  // Align ICRS Equatorial coordinates into Solar Ecliptic scene axes (zero rotation snap across zoom handoff)
  root.rotation.x = -OBLIQUITY_J2000_RAD;
  root.visible = false;

  // Calibrated subtle scene lights scoped exclusively to full Tier 2 mode.
  // Kept hidden while previewed inside Solar mode so Three.js never recompiles all Solar PBR shaders on zoom-out.
  const keyLight = new THREE.DirectionalLight(0xfff4ea, 0.9);
  keyLight.position.set(120, 180, 90);
  keyLight.visible = false;
  const rimLight = new THREE.DirectionalLight(0x60a5fa, 0.45);
  rimLight.position.set(-140, -60, -120);
  rimLight.visible = false;
  const fillLight = new THREE.AmbientLight(0x1e293b, 0.35);
  fillLight.visible = false;
  root.add(keyLight, rimLight, fillLight);

  // Subtle Equatorial Distance Scale Rings (OFF by default — whisper-faint astrometry guides when enabled)
  const scaleRingsGroup = new THREE.Group();
  scaleRingsGroup.name = 'neighborhood-scale-rings';
  scaleRingsGroup.visible = false;
  root.add(scaleRingsGroup);

  const ringDisposables: Array<{ dispose: () => void }> = [];

  for (const radius of NEIGHBORHOOD_SCALE_RINGS_LY) {
    const segs = radius >= 250 ? 160 : 96;
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i < segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      pts.push(new THREE.Vector3(Math.cos(a) * radius, 0, Math.sin(a) * radius));
    }
    const geo = new THREE.BufferGeometry().setFromPoints(pts);
    const isMajor = radius === 10 || radius === 100 || radius === 1000;
    const mat = new THREE.LineBasicMaterial({
      color: isMajor ? 0x38bdf8 : 0x334155,
      transparent: true,
      opacity: isMajor ? 0.14 : 0.08,
      depthWrite: false,
    });
    const loop = new THREE.LineLoop(geo, mat);
    scaleRingsGroup.add(loop);
    ringDisposables.push(geo, mat);
  }

  // Sol Origin Equatorial Crosshairs (±1000 ly axes along ICRS +X Vernal Equinox and -Z RA=6h)
  const crossGeo = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(-1000, 0, 0),
    new THREE.Vector3(1000, 0, 0),
    new THREE.Vector3(0, 0, -1000),
    new THREE.Vector3(0, 0, 1000),
    new THREE.Vector3(0, -180, 0),
    new THREE.Vector3(0, 180, 0),
  ]);
  const crossMat = new THREE.LineBasicMaterial({
    color: 0x334155,
    transparent: true,
    opacity: 0.14,
    depthWrite: false,
  });
  const crossLines = new THREE.LineSegments(crossGeo, crossMat);
  scaleRingsGroup.add(crossLines);
  ringDisposables.push(crossGeo, crossMat);

  // Real, scientifically mapped interstellar molecular & ionized gas clouds (ICRS J2000)
  const gasClouds = buildRealGasCloudAssemblies();
  root.add(gasClouds.root);

  // Optional Faint Decorative HYG Bright-Star Backdrop
  let disposed = false;
  const maxBackdropStars = 5000;
  const bgPos = new Float32Array(maxBackdropStars * 3);
  const bgCol = new Float32Array(maxBackdropStars * 3);
  const activeCount = HYG_BRIGHT_ANCHORS.length;

  const writeStar = (slot: number, raH: number, decD: number, mag: number) => {
    const v = radecToVec3(raH, decD, 2400);
    bgPos[slot * 3] = v.x;
    bgPos[slot * 3 + 1] = v.y;
    bgPos[slot * 3 + 2] = v.z;
    const lum = Math.max(0.12, Math.min(0.65, 0.52 - mag * 0.07));
    bgCol[slot * 3] = lum * 0.85;
    bgCol[slot * 3 + 1] = lum * 0.92;
    bgCol[slot * 3 + 2] = lum;
  };

  for (let i = 0; i < HYG_BRIGHT_ANCHORS.length; i++) {
    const [ra, dec, mag] = HYG_BRIGHT_ANCHORS[i];
    writeStar(i, ra, dec, mag);
  }

  const bgGeo = new THREE.BufferGeometry();
  const bgPosAttr = new THREE.BufferAttribute(bgPos, 3);
  const bgColAttr = new THREE.BufferAttribute(bgCol, 3);
  bgGeo.setAttribute('position', bgPosAttr);
  bgGeo.setAttribute('color', bgColAttr);
  bgGeo.setDrawRange(0, activeCount);

  const bgMat = new THREE.PointsMaterial({
    size: 2.2,
    sizeAttenuation: false,
    vertexColors: true,
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
  });
  const decorativeBackdropPoints = new THREE.Points(bgGeo, bgMat);
  decorativeBackdropPoints.name = 'hyg-decorative-backdrop';
  decorativeBackdropPoints.visible = false;
  decorativeBackdropPoints.frustumCulled = false;
  root.add(decorativeBackdropPoints);

  void (async () => {
    if (!(await checkRepoAssetExists('/data/hyg_bright.json'))) return;
    try {
      const res = await fetch('/data/hyg_bright.json');
      if (!res.ok || disposed) return;
      type HygObjectRow = {
        ra?: number;
        raHours?: number;
        dec?: number;
        decDeg?: number;
        mag?: number;
      };
      const rows = (await res.json()) as Array<
        readonly [number, number, number, number] | HygObjectRow
      >;
      if (!Array.isArray(rows) || disposed) return;
      const count = Math.min(maxBackdropStars, rows.length);
      for (let i = 0; i < count; i++) {
        const r = rows[i];
        if (Array.isArray(r)) {
          writeStar(i, r[0] ?? 0, r[1] ?? 0, r[2] ?? 5.5);
        } else if (r && typeof r === 'object') {
          const obj = r as HygObjectRow;
          writeStar(i, obj.raHours ?? obj.ra ?? 0, obj.decDeg ?? obj.dec ?? 0, obj.mag ?? 5.5);
        }
      }
      bgPosAttr.needsUpdate = true;
      bgColAttr.needsUpdate = true;
      bgGeo.setDrawRange(0, count);
    } catch {
      // Keep built-in HYG anchors cleanly
    }
  })();

  // Coordinate-Jump Custom Waypoint Marker
  const waypointGroup = new THREE.Group();
  waypointGroup.visible = false;
  root.add(waypointGroup);

  const wpPts: THREE.Vector3[] = [];
  for (let i = 0; i < 48; i++) {
    const a = (i / 48) * Math.PI * 2;
    wpPts.push(new THREE.Vector3(Math.cos(a) * 0.9, 0, Math.sin(a) * 0.9));
  }
  const wpRingGeo = new THREE.BufferGeometry().setFromPoints(wpPts);
  const wpRingMat = new THREE.LineBasicMaterial({
    color: 0x2dd4bf,
    transparent: true,
    opacity: 0.82,
    depthWrite: false,
  });
  const wpRing = new THREE.LineLoop(wpRingGeo, wpRingMat);
  const wpRing2 = new THREE.LineLoop(wpRingGeo, wpRingMat);
  wpRing2.rotation.x = Math.PI * 0.5;
  waypointGroup.add(wpRing, wpRing2);

  // Build all 13 catalog entries / 15 bodies sharing ONE unit SphereGeometry
  const { sharedSphereGeometry, assemblies, byId } = buildStellarNeighborhoodAssemblies({
    onFlareBurst: (_id, intensity) => {
      stellarAudio.playFlareCrackle(intensity);
    },
    onPulsarSweep: (kind, strength) => {
      stellarAudio.playPulsarTick(kind, strength);
    },
  });

  const interactables: THREE.Object3D[] = [];
  const localInteractables: THREE.Object3D[] = [];
  for (const asm of assemblies) {
    root.add(asm.root);
    interactables.push(asm.hitProxy);
    for (const obj of asm.localInteractables) {
      localInteractables.push(obj);
    }
  }

  const getRecommendedFocusDistance = (id: string): number => {
    const entry = STELLAR_CATALOG_BY_ID[id];
    if (!entry) return 1.85;
    if (id === 'sol') return 1.55;
    if (id === 'betelgeuse') return 1.95;
    if (id === 'proxima-centauri' || id === 'trappist-1' || id === 'sirius' || id === 'luhman-16') return 1.65;
    if (id === 'vela-pulsar' || id === 'geminga') return 1.85;
    if (id === 'barnards-star') return 1.85;
    return 1.55;
  };

  const getLocalMemberWorldPos = (
    stellarId: string,
    localBodyId: string,
    out: THREE.Vector3
  ): boolean => {
    const asm = byId[stellarId];
    const lm = asm?.localMembers[localBodyId];
    if (!lm) return false;
    lm.mesh.getWorldPosition(out);
    return true;
  };

  const getLocalMemberFocusDistance = (stellarId: string, localBodyId: string): number => {
    const asm = byId[stellarId];
    const lm = asm?.localMembers[localBodyId];
    return lm ? lm.focusDistance : 0.45;
  };

  const waypointWorldPos = new THREE.Vector3();

  return {
    root,
    scaleRingsGroup,
    decorativeBackdropPoints,
    gasClouds,
    waypointGroup,
    sharedSphereGeometry,
    assemblies,
    byId,
    interactables,
    localInteractables,
    gasCloudInteractables: gasClouds.interactables,
    setWaypoint: (raHours: number, decDeg: number, distanceLy: number) => {
      const coords = radecToVec3(raHours, decDeg, distanceLy);
      waypointGroup.position.set(coords.x, coords.y, coords.z);
      waypointGroup.visible = true;
      root.updateMatrixWorld(true);
      return waypointGroup.getWorldPosition(waypointWorldPos).clone();
    },
    clearWaypoint: () => {
      waypointGroup.visible = false;
    },
    setLightsEnabled: (enabled: boolean) => {
      if (keyLight.visible !== enabled) {
        keyLight.visible = enabled;
        rimLight.visible = enabled;
        fillLight.visible = enabled;
      }
    },
    getRecommendedFocusDistance,
    getLocalMemberWorldPos,
    getLocalMemberFocusDistance,
    update: (
      dtSim,
      rawDt,
      ambientTime,
      localCameraPos,
      controls,
      selectedStellarId,
      hoveredStellarId,
      visibilityGain = 1.0,
      hoveredCloudId = null,
      selectedLocalBodyId = null,
      hoveredLocalBodyId = null,
      solarCamDistSun = undefined
    ) => {
      scaleRingsGroup.visible =
        solarCamDistSun === undefined && controls.showScaleRings && visibilityGain > 0.15;
      decorativeBackdropPoints.visible =
        solarCamDistSun === undefined && controls.decorativeBackdrop && visibilityGain > 0.25;
      // Keep volumetric interstellar gas clouds exclusively in 1:1 Neighborhood space (they are gated past 14 ly anyway)
      const cloudGain = solarCamDistSun === undefined ? visibilityGain : 0;
      gasClouds.root.visible = controls.showGasClouds && cloudGain > 0.005;
      if (gasClouds.root.visible) {
        gasClouds.update(ambientTime, localCameraPos, controls, cloudGain, hoveredCloudId);
      }
      if (waypointGroup.visible) {
        waypointGroup.rotation.y += rawDt * 0.9;
      }

      for (const asm of assemblies) {
        // In 500x-scaled outer Solar preview, keep assemblies <= 90 ly (<= 45,000 units) for sharp depth precision;
        // bright distant anchors like Betelgeuse are already rendered at exact J2000 RA/Dec by DistantStarField.
        if (solarCamDistSun !== undefined && asm.entry.distanceLy > 90) {
          asm.root.visible = false;
          continue;
        }
        const entryGain =
          solarCamDistSun === undefined || asm.entry.id === 'sol'
            ? 1.0
            : asm.entry.apparentMagFromSol <= NAKED_EYE_MAG_LIMIT
              ? THREE.MathUtils.smoothstep(solarCamDistSun, 285, 580)
              : THREE.MathUtils.smoothstep(solarCamDistSun, 340, 660);
        asm.update(
          dtSim,
          rawDt,
          ambientTime,
          localCameraPos,
          controls,
          selectedStellarId === asm.entry.id,
          hoveredStellarId === asm.entry.id,
          selectedStellarId === asm.entry.id ? selectedLocalBodyId : null,
          hoveredLocalBodyId,
          entryGain
        );
      }
    },
    dispose: () => {
      disposed = true;
      sharedSphereGeometry.dispose();
      bgGeo.dispose();
      bgMat.dispose();
      wpRingGeo.dispose();
      wpRingMat.dispose();
      gasClouds.dispose();
      for (const d of ringDisposables) d.dispose();
      for (const asm of assemblies) asm.dispose();
    },
  };
}
