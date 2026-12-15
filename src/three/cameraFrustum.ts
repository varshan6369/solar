import type { ViewMode } from './solarTypes';
import { SOLAR_TO_NEIGHBORHOOD_ZOOM_THRESHOLD } from './solarSkyBridge';

export interface DynamicFrustumInput {
  viewMode: ViewMode;
  isWarping: boolean;
  showNbInSolar: boolean;
  /** Distance from camera to active origin (0,0,0). */
  camDistOrigin: number;
  /** Distance from camera to solarGroup origin (Sun). */
  solarCamDistSun: number;
  /** Distance from camera to current OrbitControls target (or look focus in free cam). */
  focusDist: number;
  /** Safe distance from camera to the closest solid mesh that must not be near-clipped. */
  nearestSolidDist: number;
  /** Whether a specific Solar System body (planet/moon/spacecraft/comet) is locked/selected. */
  hasCloseSelection: boolean;
}

export interface DynamicFrustumResult {
  near: number;
  far: number;
}

const STARFIELD_MIN_FAR = 3600;
const SOLAR_OUTER_SOLID_BOUND = 185; // Covers Neptune (~125), Kuiper belt (~155), and Voyager 1 (~181)
const MAX_SAFE_DEPTH_RATIO = 36_000;

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function smoothstep(x: number, edge0: number, edge1: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/**
 * Computes continuous dynamic near/far frustum planes to preserve 24-bit WebGL depth-buffer
 * precision across 5+ orders of magnitude of zoom without breaking custom ShaderMaterials
 * (which logarithmicDepthBuffer would mismatch unless every shader writes log gl_FragDepth).
 */
export function computeDynamicCameraFrustum(
  input: DynamicFrustumInput
): DynamicFrustumResult {
  const {
    viewMode,
    isWarping,
    showNbInSolar,
    camDistOrigin,
    solarCamDistSun,
    focusDist,
    nearestSolidDist,
    hasCloseSelection,
  } = input;

  const safeNearCeiling =
    Number.isFinite(nearestSolidDist) && nearestSolidDist > 0
      ? Math.max(0.015, nearestSolidDist * 0.35)
      : 64;

  // 1. Stellar Neighborhood (1 scene unit = 1 ly)
  if (viewMode === 'neighborhood') {
    const desiredFar = Math.max(4600, camDistOrigin + 2800);
    const refDist = Math.max(0.008, Math.min(focusDist, nearestSolidDist));
    // Continuous ramp from close-up star inspection (0.002..0.06) to deep overview (0.06..6.5)
    const closeNear = clamp(refDist * 0.038, 0.002, 0.065);
    const farNear = clamp(refDist * 0.0085, 0.055, 6.5);
    const blend = smoothstep(refDist, 1.2, 6.5);
    const starSafeCeiling =
      Number.isFinite(nearestSolidDist) && nearestSolidDist > 0
        ? Math.max(0.002, nearestSolidDist * 0.28)
        : 64;
    const near = Math.min(closeNear + (farNear - closeNear) * blend, starSafeCeiling);
    // Hard depth-ratio cap keeps 24-bit Z-buffer crisp during star close-ups (eliminates shell Z-fighting).
    const maxSafeFar = Math.max(520, near * MAX_SAFE_DEPTH_RATIO);
    const far = Math.min(desiredFar, maxSafeFar);
    return { near, far };
  }

  // 2. Solar System with scaled Neighborhood preview (outer Heliosphere zoom-out: 252..SOLAR_TO_NEIGHBORHOOD_ZOOM_THRESHOLD)
  if (viewMode === 'solar' && !isWarping && showNbInSolar) {
    // Smoothly expand far from inner Solar range (<=12,000) to 46,000 over 252..520 to prevent depth-precision jumps
    const baseInnerFar = clamp(solarCamDistSun * 6 + STARFIELD_MIN_FAR, 4800, 12_000);
    const farRamp = smoothstep(solarCamDistSun, 252, 520);
    const far = baseInnerFar + farRamp * (46_000 - baseInnerFar);

    // Continuous near ramp meeting inner solar smoothly at dist=252..285
    const outerRamp = smoothstep(solarCamDistSun, 252, SOLAR_TO_NEIGHBORHOOD_ZOOM_THRESHOLD);
    const baseNear = 4.2 + outerRamp * 16.5;
    const precisionFloor = far / MAX_SAFE_DEPTH_RATIO;
    const near = clamp(Math.max(baseNear, precisionFloor), 2.0, Math.min(28.0, safeNearCeiling));
    return { near, far };
  }

  // 3. Solar System inner/mid view (and Solar warp frames)
  if (viewMode === 'solar') {
    const far = clamp(solarCamDistSun * 6 + STARFIELD_MIN_FAR, 4800, 12_000);
    if (hasCloseSelection) {
      const near = clamp(focusDist * 0.022, 0.008, Math.min(2.2, safeNearCeiling));
      return { near, far };
    }
    // Smooth ramp as camera pulls back toward the Heliopause (meeting showNbInSolar cleanly at 4.2)
    const outerBlend = smoothstep(solarCamDistSun, 120, 260);
    const desiredNear = 0.08 + outerBlend * 4.12;
    const near = clamp(desiredNear, 0.03, safeNearCeiling);
    return { near, far };
  }

  // 4. Extragalactic floating-origin tiers (localgroup, virgo, supercluster, cosmicweb, universe)
  if (
    viewMode === 'localgroup' ||
    viewMode === 'virgo' ||
    viewMode === 'supercluster' ||
    viewMode === 'cosmicweb' ||
    viewMode === 'universe'
  ) {
    const far = Math.max(4800, camDistOrigin + 3600);
    const baseNear = clamp(focusDist * 0.008, 0.25, 6.0);
    const precisionFloor = far / MAX_SAFE_DEPTH_RATIO;
    const near = clamp(Math.max(baseNear, precisionFloor), 0.15, safeNearCeiling);
    return { near, far };
  }

  // 5. Milky Way, TON 618, and exotic deep-space hero stages
  const far = Math.max(12_000, camDistOrigin + 6000);
  const desiredNear = clamp(focusDist * 0.006, 0.08, 4.0);
  const precisionFloor = far / MAX_SAFE_DEPTH_RATIO;
  const near = clamp(Math.max(desiredNear, precisionFloor), 0.04, safeNearCeiling);
  return { near, far };
}

/**
 * Returns true when near or far has changed by more than the relative deadband threshold,
 * preventing unnecessary per-frame projection matrix recomputation.
 */
export function shouldUpdateCameraFrustum(
  currentNear: number,
  currentFar: number,
  next: DynamicFrustumResult,
  relDeadband = 0.08
): boolean {
  const nearDelta = Math.abs(next.near - currentNear) / Math.max(0.015, currentNear);
  const farDelta = Math.abs(next.far - currentFar) / Math.max(100, currentFar);
  return nearDelta > relDeadband || farDelta > relDeadband;
}
