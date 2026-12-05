import type { ViewMode } from './solarTypes';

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
    const refDist = Math.max(0.03, Math.min(focusDist, nearestSolidDist));
    // Continuous ramp from close-up star inspection (0.015..0.08) to deep overview (0.08..8.0)
    const closeNear = clamp(refDist * 0.032, 0.015, 0.085);
    const farNear = clamp(refDist * 0.009, 0.065, 8.0);
    const blend = smoothstep(refDist, 1.4, 7.0);
    const near = Math.min(closeNear + (farNear - closeNear) * blend, safeNearCeiling);
    // Hard depth-ratio cap keeps 24-bit Z-buffer crisp during star close-ups (eliminates shell Z-fighting).
    // DistantStarField & nebulaDome render at skybox depth so background stars never clip when far tightens.
    const maxSafeFar = Math.max(600, near * MAX_SAFE_DEPTH_RATIO);
    const far = Math.min(desiredFar, maxSafeFar);
    return { near, far };
  }

  // 2. Solar System with scaled Neighborhood preview (outer Heliosphere zoom-out: 252..760 units)
  if (viewMode === 'solar' && !isWarping && showNbInSolar) {
    // Nearby catalog stars (<= 90 ly * 500 = 45,000 units) are shown in preview;
    // deeper stars (> 90 ly) are already anchored in DistantStarField and gas clouds fade in inside 1:1 Neighborhood.
    const far = 54_000;

    // Smooth, tight near ramp preserving an ultra-clean far/near ratio (~3,000..12,000)
    const radialClearance = Math.max(0, solarCamDistSun - SOLAR_OUTER_SOLID_BOUND);
    const baseNear = Math.max(4.5, radialClearance * 0.075);
    const precisionFloor = far / MAX_SAFE_DEPTH_RATIO;
    const near = clamp(Math.max(baseNear, precisionFloor), 2.5, Math.min(36.0, safeNearCeiling));
    return { near, far };
  }

  // 3. Solar System inner/mid view (and Solar warp frames)
  if (viewMode === 'solar') {
    const far = clamp(solarCamDistSun * 6 + STARFIELD_MIN_FAR, 4800, 12_000);
    if (hasCloseSelection) {
      const near = clamp(focusDist * 0.025, 0.02, Math.min(2.5, safeNearCeiling));
      return { near, far };
    }
    // Smooth ramp as camera pulls back toward the Heliopause (avoids a sharp jump at dist = 285)
    const outerBlend = smoothstep(solarCamDistSun, 140, 285);
    const desiredNear = 0.12 + outerBlend * 5.88; // 0.12 -> 6.0 seamlessly meeting showNbInSolar
    const near = clamp(desiredNear, 0.04, safeNearCeiling);
    return { near, far };
  }

  // 4. Milky Way, TON 618, and exotic deep-space hero stages
  const far = Math.max(12_000, camDistOrigin + 6000);
  const desiredNear = clamp(focusDist * 0.006, 0.08, 4.0);
  const near = clamp(desiredNear, 0.04, safeNearCeiling);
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
