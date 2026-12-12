/**
 * DEM Relief LOD, Frequency Split & VRAM Accounting (PR 4).
 *
 * Safari & Mobile safe height upload:
 *   - Preferred universal format: RG8 packed 16-bit (hi/lo byte split, shader decode)
 *   - Optional probed float format: R16F only when OES_texture_float_linear is verified
 *
 * Complete VRAM accounting (counts albedo + source height + cached Sobel normal map):
 *   - Base albedo 2K RGBA8 w/ mips: ~11.18 MB
 *   - Source height 2K RG8/R16F unmipped (allocated < 13R only): ~4.19 MB
 *   - Cached high-pass Sobel normal map (2K RG8 w/ mips ~5.59 MB or RGBA8 w/ mips ~11.18 MB)
 *   - Total NEW relief VRAM per active body: ~9.79–15.38 MB
 *   - Hard ceiling for new relief VRAM (Mars + Moon simultaneous caches): <= 40 MB
 */

export const DEM_WIDTH = 2048;
export const DEM_HEIGHT = 1024;
export const FREQUENCY_SPLIT_TEXELS = 18;
export const LOWPASS_MESH_SEGS_W = 224;
export const LOWPASS_MESH_SEGS_H = 112;

export const RELIEF_LOD_ENTER_MULT = 11; // 11 × sceneRadius
export const RELIEF_LOD_EXIT_MULT = 13;  // 13 × sceneRadius

export const MAX_NEW_RELIEF_VRAM_BYTES = 40 * 1024 * 1024; // 40 MB hard ceiling

// Physical elevation ranges & scale ratios (height span / mean radius)
export const PLANETARY_DEM_SPECS = {
  mars: {
    body: 'mars' as const,
    textureUrl: '/textures/mars_mola_2k_rg8.png',
    minElevKm: -8.2,   // Hellas Planitia
    maxElevKm: 21.2,   // Olympus Mons
    meanRadiusKm: 3389.5,
    approxTexelKm: (2 * Math.PI * 3389.5) / DEM_WIDTH, // ~10.4 km/texel
    get reliefRatio(): number {
      return (this.maxElevKm - this.minElevKm) / this.meanRadiusKm; // ~0.00867 (~0.9%)
    },
  },
  moon: {
    body: 'moon' as const,
    textureUrl: '/textures/moon_lola_2k_rg8.png',
    minElevKm: -9.12,  // South Pole–Aitken Basin
    maxElevKm: 10.78,  // Selenean Summit
    meanRadiusKm: 1737.4,
    approxTexelKm: (2 * Math.PI * 1737.4) / DEM_WIDTH, // ~5.3 km/texel
    get reliefRatio(): number {
      return (this.maxElevKm - this.minElevKm) / this.meanRadiusKm; // ~0.01145 (~1.1%)
    },
  },
} as const;

export const SURFACE_MICRODETAIL_DISCLOSURE =
  'Macro 2K global DEM (~10.4 km/px Mars, ~5.3 km/px Moon) blended with procedural centimeter-to-meter regolith detail normal & roughness.';

export type HeightUploadFormat = 'RG8_PACKED' | 'R16F';

export function selectSafeHeightUploadFormat(hasFloatLinear: boolean, preferPacked = true): HeightUploadFormat {
  if (preferPacked || !hasFloatLinear) return 'RG8_PACKED';
  return 'R16F';
}

export function decodePackedRg8Height(hiByte: number, loByte: number): number {
  const hi = Math.max(0, Math.min(255, Math.round(hiByte)));
  const lo = Math.max(0, Math.min(255, Math.round(loByte)));
  return (hi * 256 + lo) / 65535;
}

export function encodePackedRg8Height(norm01: number): [number, number] {
  const q = Math.round(Math.max(0, Math.min(1, norm01)) * 65535);
  return [(q >> 8) & 0xff, q & 0xff];
}

export interface ReliefVramBreakdown {
  albedoBytes: number;
  heightBytes: number;
  sobelNormalBytes: number;
  newReliefBytes: number;
  totalWithAlbedoBytes: number;
}

const MIP_FACTOR = 4 / 3; // exact geometric sum 1 + 1/4 + 1/16 + ...

export function estimateBodyReliefVram(
  width = DEM_WIDTH,
  height = DEM_HEIGHT,
  sobelFormat: 'RG8' | 'RGBA8' = 'RGBA8'
): ReliefVramBreakdown {
  const px = width * height;
  const albedoBytes = Math.round(px * 4 * MIP_FACTOR);
  const heightBytes = px * 2; // RG8 or R16F unmipped (2 bytes/px)
  const sobelBytesPerPx = sobelFormat === 'RG8' ? 2 : 4;
  const sobelNormalBytes = Math.round(px * sobelBytesPerPx * MIP_FACTOR);
  const newReliefBytes = heightBytes + sobelNormalBytes;
  return {
    albedoBytes,
    heightBytes,
    sobelNormalBytes,
    newReliefBytes,
    totalWithAlbedoBytes: albedoBytes + newReliefBytes,
  };
}

export function isWithinNewReliefVramCap(
  activeBodies: number,
  sobelFormat: 'RG8' | 'RGBA8' = 'RGBA8'
): boolean {
  const perBody = estimateBodyReliefVram(DEM_WIDTH, DEM_HEIGHT, sobelFormat).newReliefBytes;
  return activeBodies * perBody <= MAX_NEW_RELIEF_VRAM_BYTES;
}

/**
 * World-space LOD hysteresis:
 *   - Enters high-detail relief when distance < 11 × sceneRadius
 *   - Exits high-detail relief when distance >= 13 × sceneRadius
 *   - Keeps current state inside [11R, 13R) to prevent popping
 */
export function evaluateReliefLodHysteresis(
  distanceWorld: number,
  sceneRadius: number,
  currentlyActive: boolean,
  allowDisplacement = true
): boolean {
  if (!allowDisplacement || sceneRadius <= 0 || !Number.isFinite(distanceWorld)) {
    return false;
  }
  const enterDist = RELIEF_LOD_ENTER_MULT * sceneRadius;
  const exitDist = RELIEF_LOD_EXIT_MULT * sceneRadius;
  if (!currentlyActive && distanceWorld < enterDist) {
    return true;
  }
  if (currentlyActive && distanceWorld >= exitDist) {
    return false;
  }
  return currentlyActive;
}

/**
 * Computes normalized frequency split between low-pass vertex displacement
 * (wavelength >= 18 texels, matching 224×112 sphere Nyquist limit) and
 * high-pass cached Sobel normal detail.
 */
export function computeFrequencySplit(demWidth = DEM_WIDTH): {
  splitTexels: number;
  maxVertexCyclesPerEquator: number;
  meshSegsW: number;
  meshSegsH: number;
  cutoffFraction: number;
} {
  const maxVertexCyclesPerEquator = Math.floor(demWidth / FREQUENCY_SPLIT_TEXELS);
  return {
    splitTexels: FREQUENCY_SPLIT_TEXELS,
    maxVertexCyclesPerEquator,
    meshSegsW: LOWPASS_MESH_SEGS_W,
    meshSegsH: LOWPASS_MESH_SEGS_H,
    cutoffFraction: FREQUENCY_SPLIT_TEXELS / demWidth,
  };
}
