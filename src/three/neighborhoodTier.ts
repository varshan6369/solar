import * as THREE from 'three';
import { radecToVec3 } from '../astronomy/coords';
import { STELLAR_CATALOG_BY_ID } from '../astronomy/stellarCatalog';
import { createSoftGlowSpriteTexture } from './proceduralTextures';
import { checkRepoAssetExists } from './repoAssets';
import { stellarAudio } from './stellarAudio';
import {
  buildStellarNeighborhoodAssemblies,
  NeighborhoodControlsState,
  StellarBodyAssembly,
} from './stellarModels';

export const NEIGHBORHOOD_SCALE_RINGS_LY = [10, 25, 50, 100, 250, 500, 1000] as const;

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
  interstellarDustPoints: THREE.Points;
  waypointGroup: THREE.Group;
  sharedSphereGeometry: THREE.SphereGeometry;
  assemblies: StellarBodyAssembly[];
  byId: Record<string, StellarBodyAssembly>;
  interactables: THREE.Object3D[];
  setWaypoint: (raHours: number, decDeg: number, distanceLy: number) => THREE.Vector3;
  clearWaypoint: () => void;
  getRecommendedFocusDistance: (id: string) => number;
  update: (
    dtSim: number,
    rawDt: number,
    ambientTime: number,
    cameraPos: THREE.Vector3,
    controls: NeighborhoodControlsState,
    selectedStellarId: string | null,
    hoveredStellarId: string | null
  ) => void;
  dispose: () => void;
}

export function createNeighborhoodStage(): NeighborhoodStageHandles {
  const root = new THREE.Group();
  root.name = 'stellar-neighborhood-stage';
  root.visible = false;

  // Calibrated subtle scene lights scoped exclusively to Tier 2
  const keyLight = new THREE.DirectionalLight(0xfff4ea, 0.9);
  keyLight.position.set(120, 180, 90);
  const rimLight = new THREE.DirectionalLight(0x60a5fa, 0.45);
  rimLight.position.set(-140, -60, -120);
  const fillLight = new THREE.AmbientLight(0x1e293b, 0.35);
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

  // Volumetric Local Interstellar Cloud & Deep-Space Dust Motes (adds 3D cosmic parallax & depth)
  const softDustTex = createSoftGlowSpriteTexture(64, 1.8);
  ringDisposables.push(softDustTex);

  const ismCount = 920;
  const ismPos = new Float32Array(ismCount * 3);
  const ismCol = new Float32Array(ismCount * 3);
  let ismSeed = 19387;
  const ismRand = () => {
    ismSeed = (ismSeed * 1664525 + 1013904223) >>> 0;
    return ismSeed / 4294967296;
  };
  const tmpColor = new THREE.Color();
  for (let i = 0; i < ismCount; i++) {
    const isLocal = i < 340;
    const r = isLocal
      ? 3.5 + Math.pow(ismRand(), 0.72) * 52
      : 48 + Math.pow(ismRand(), 0.65) * 620;
    const az = ismRand() * Math.PI * 2;
    const el = Math.asin(2 * ismRand() - 1) * (isLocal ? 0.72 : 0.85);
    ismPos[i * 3] = Math.cos(az) * Math.cos(el) * r;
    ismPos[i * 3 + 1] = Math.sin(el) * r * 0.75;
    ismPos[i * 3 + 2] = Math.sin(az) * Math.cos(el) * r;

    const paletteRoll = ismRand();
    if (paletteRoll < 0.36) {
      // Deep space sapphire/indigo nebula dust
      tmpColor.setRGB(0.24, 0.48, 0.82);
    } else if (paletteRoll < 0.68) {
      // Faint H-II rose/magenta Local Arm wisp
      tmpColor.setRGB(0.68, 0.34, 0.56);
    } else {
      // Warm zodiacal/supergiant amber dust
      tmpColor.setRGB(0.84, 0.62, 0.38);
    }
    const dim = isLocal ? 0.45 + ismRand() * 0.35 : 0.32 + ismRand() * 0.45;
    ismCol[i * 3] = tmpColor.r * dim;
    ismCol[i * 3 + 1] = tmpColor.g * dim;
    ismCol[i * 3 + 2] = tmpColor.b * dim;
  }

  const ismGeo = new THREE.BufferGeometry();
  ismGeo.setAttribute('position', new THREE.BufferAttribute(ismPos, 3));
  ismGeo.setAttribute('color', new THREE.BufferAttribute(ismCol, 3));
  const ismMat = new THREE.PointsMaterial({
    size: 1.65,
    map: softDustTex,
    vertexColors: true,
    transparent: true,
    opacity: 0.24,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    sizeAttenuation: true,
  });
  const interstellarDustPoints = new THREE.Points(ismGeo, ismMat);
  interstellarDustPoints.name = 'interstellar-medium-dust';
  interstellarDustPoints.frustumCulled = false;
  root.add(interstellarDustPoints);
  ringDisposables.push(ismGeo, ismMat);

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
  for (const asm of assemblies) {
    root.add(asm.root);
    interactables.push(asm.hitProxy);
  }

  const getRecommendedFocusDistance = (id: string): number => {
    const entry = STELLAR_CATALOG_BY_ID[id];
    if (!entry) return 4.5;
    if (id === 'sol') return 3.6;
    if (id === 'betelgeuse') return 4.6;
    if (id === 'trappist-1' || id === 'sirius' || id === 'luhman-16') return 4.4;
    if (id === 'vela-pulsar' || id === 'geminga') return 4.2;
    if (id === 'barnards-star') return 4.6;
    return 3.4;
  };

  return {
    root,
    scaleRingsGroup,
    decorativeBackdropPoints,
    interstellarDustPoints,
    waypointGroup,
    sharedSphereGeometry,
    assemblies,
    byId,
    interactables,
    setWaypoint: (raHours: number, decDeg: number, distanceLy: number) => {
      const coords = radecToVec3(raHours, decDeg, distanceLy);
      waypointGroup.position.set(coords.x, coords.y, coords.z);
      waypointGroup.visible = true;
      return waypointGroup.position.clone();
    },
    clearWaypoint: () => {
      waypointGroup.visible = false;
    },
    getRecommendedFocusDistance,
    update: (
      dtSim,
      rawDt,
      ambientTime,
      cameraPos,
      controls,
      selectedStellarId,
      hoveredStellarId
    ) => {
      scaleRingsGroup.visible = controls.showScaleRings;
      decorativeBackdropPoints.visible = controls.decorativeBackdrop;
      interstellarDustPoints.rotation.y = ambientTime * 0.004;
      if (waypointGroup.visible) {
        waypointGroup.rotation.y += rawDt * 0.9;
      }

      for (const asm of assemblies) {
        asm.update(
          dtSim,
          rawDt,
          ambientTime,
          cameraPos,
          controls,
          selectedStellarId === asm.entry.id,
          hoveredStellarId === asm.entry.id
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
      for (const d of ringDisposables) d.dispose();
      for (const asm of assemblies) asm.dispose();
    },
  };
}
