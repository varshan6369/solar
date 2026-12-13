/**
 * Pure HEALPix (nested scheme) & HiPS survey tile addressing helpers.
 * Compatible with CDS Alasky (DSS2 Color) and IRSA (2MASS Color) HiPS directory layout:
 * `{base}/Norder{depth}/Dir{floor(ipix/10000)*10000}/Npix{ipix}.jpg`
 */

import type { Vec3d } from './floatingOrigin';

export type SkySurveyId = 'dss2-color' | '2mass-color' | 'minimal-stars';

export interface HipsSurveySpec {
  id: SkySurveyId;
  label: string;
  baseUrl: string;
  maxOrder: number;
  ext: 'jpg' | 'png';
  attribution: string;
}

export const HIPS_SURVEYS: Record<Exclude<SkySurveyId, 'minimal-stars'>, HipsSurveySpec> = {
  'dss2-color': {
    id: 'dss2-color',
    label: 'DSS2 Color',
    baseUrl: 'https://alasky.cds.unistra.fr/DSS/DSSColor',
    maxOrder: 4,
    ext: 'jpg',
    attribution: 'CDS / STScI Digitized Sky Survey 2',
  },
  '2mass-color': {
    id: '2mass-color',
    label: '2MASS IR',
    baseUrl: 'https://irsa.ipac.caltech.edu/data/hips/CDS/2MASS/Color',
    maxOrder: 4,
    ext: 'jpg',
    attribution: 'IPAC / CDS 2MASS All-Sky Survey',
  },
};

export interface HipsTileCoord {
  order: number;
  npix: number;
  dirBucket: number;
  centerIcrs: Vec3d;
}

/** Returns exact CDS/IVOA HiPS directory bucket (`floor(ipix / 10000) * 10000`). */
export function hipsDirBucket(npix: number): number {
  return Math.floor(Math.max(0, npix) / 10_000) * 10_000;
}

/** Total number of HEALPix tiles across the full sky at nested order `k`. */
export function hipsTileCount(order: number): number {
  const nside = 1 << order;
  return 12 * nside * nside;
}

/** Constructs upstream HiPS URL matching the IVOA HiPS 1.0 specification. */
export function buildUpstreamHipsUrl(
  survey: Exclude<SkySurveyId, 'minimal-stars'>,
  order: number,
  npix: number
): string {
  const spec = HIPS_SURVEYS[survey];
  const dir = hipsDirBucket(npix);
  return `${spec.baseUrl}/Norder${order}/Dir${dir}/Npix${npix}.${spec.ext}`;
}

/** Constructs local cached proxy URL served by Express `/api/hips/:survey/:order/:npix`. */
export function buildLocalHipsProxyUrl(
  survey: Exclude<SkySurveyId, 'minimal-stars'>,
  order: number,
  npix: number
): string {
  return `/api/hips/${survey}/${order}/${npix}`;
}

/** De-interleaves even bits of a Morton/Z-order index into `(x, y)` face coordinates. */
function mortonUnpack(p: number): [number, number] {
  let x = 0;
  let y = 0;
  for (let bit = 0; bit < 12; bit++) {
    x |= ((p >> (2 * bit)) & 1) << bit;
    y |= ((p >> (2 * bit + 1)) & 1) << bit;
  }
  return [x, y];
}

// HEALPix base-pixel grid offsets (Górski et al. 2005, ApJ 622, 759)
const JRLL = [2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4];
const JPLL = [1, 3, 5, 7, 0, 2, 4, 6, 1, 3, 5, 7];

/**
 * Computes unit ICRS direction vector `(x, y, z)` for the center of a nested HEALPix pixel
 * at order `k` (`nside = 2^k`) and pixel index `ipix`.
 */
export function pix2vecNest(order: number, ipix: number): Vec3d {
  const nside = 1 << order;
  const npface = nside * nside;
  const face = Math.floor(ipix / npface);
  const inner = ipix - face * npface;
  const [ix, iy] = mortonUnpack(inner);

  const jr = JRLL[face] * nside - ix - iy - 1;
  const ncap = 4 * nside;
  let z: number;
  let nr: number;
  let kshift: number;

  if (jr < nside) {
    // North polar cap
    nr = jr;
    z = 1 - (nr * nr) / (3 * npface);
    kshift = 0;
  } else if (jr > 3 * nside) {
    // South polar cap
    nr = ncap - jr;
    z = -1 + (nr * nr) / (3 * npface);
    kshift = 0;
  } else {
    // Equatorial belt
    nr = nside;
    z = ((2 * nside - jr) * 2) / (3 * nside);
    kshift = (jr - nside) & 1;
  }

  const ringPix = 4 * nr;
  let jp = (JPLL[face] * nr + ix - iy + 1 + kshift) >> 1;
  if (jp > ringPix) jp -= ringPix;
  if (jp < 1) jp += ringPix;

  const phi = ((jp - (kshift + 1) * 0.5) * (Math.PI * 0.5)) / Math.max(1, nr);
  const sinTheta = Math.sqrt(Math.max(0, 1 - z * z));
  return {
    x: sinTheta * Math.cos(phi),
    y: sinTheta * Math.sin(phi),
    z,
  };
}

/**
 * Selects visible HEALPix tiles centered around `lookDirIcrs`, sorted front-to-back
 * by dot product with the camera look direction and bounded by `maxTiles`.
 */
export function selectVisibleHipsTiles(
  order: number,
  lookDirIcrs: Vec3d,
  minCosAngle = -0.25,
  maxTiles = 48
): HipsTileCoord[] {
  const total = hipsTileCount(order);
  const candidates: Array<{ tile: HipsTileCoord; score: number }> = [];
  const invLen = 1 / Math.max(1e-12, Math.hypot(lookDirIcrs.x, lookDirIcrs.y, lookDirIcrs.z));
  const lx = lookDirIcrs.x * invLen;
  const ly = lookDirIcrs.y * invLen;
  const lz = lookDirIcrs.z * invLen;

  for (let npix = 0; npix < total; npix++) {
    const c = pix2vecNest(order, npix);
    const dot = c.x * lx + c.y * ly + c.z * lz;
    if (dot >= minCosAngle) {
      candidates.push({
        tile: { order, npix, dirBucket: hipsDirBucket(npix), centerIcrs: c },
        score: dot,
      });
    }
  }

  candidates.sort((a, b) => b.score - a.score);
  return candidates.slice(0, maxTiles).map((c) => c.tile);
}

/**
 * Evaluates an exact continuous unit ICRS vector on the nested HEALPix spherical diamond
 * corresponding to pixel `(order, ipix)` at local face coordinates `(u, v) in [0, 1]^2`
 * (Górski et al. 2005, ApJ 622, 759). At `(0.5, 0.5)` this matches `pix2vecNest` exactly;
 * shared edges between neighboring pixels coincide identically with zero overlap or gap.
 */
export function pix2vecNestContinuous(order: number, ipix: number, u: number, v: number): Vec3d {
  const nside = 1 << order;
  const npface = nside * nside;
  const face = Math.floor(ipix / npface);
  const inner = ipix - face * npface;
  const [ix, iy] = mortonUnpack(inner);

  const fx = ix + u;
  const fy = iy + v;
  const jr = JRLL[face] * nside - fx - fy;
  const ncap = 4 * nside;

  let z: number;
  let nr: number;

  if (jr < nside) {
    nr = jr;
    z = 1 - (nr * nr) / (3 * npface);
  } else if (jr > 3 * nside) {
    nr = ncap - jr;
    z = -1 + (nr * nr) / (3 * npface);
  } else {
    nr = nside;
    z = ((2 * nside - jr) * 2) / (3 * nside);
  }

  z = Math.max(-1, Math.min(1, z));
  const sinTheta = Math.sqrt(Math.max(0, 1 - z * z));
  if (nr < 1e-12 || sinTheta < 1e-12) {
    return { x: 0, y: 0, z: z >= 0 ? 1 : -1 };
  }

  const phi = ((JPLL[face] * nr + fx - fy) * (Math.PI * 0.25)) / nr;
  return {
    x: sinTheta * Math.cos(phi),
    y: sinTheta * Math.sin(phi),
    z,
  };
}

/**
 * Returns the 4 exact spherical corner unit vectors of a nested HEALPix diamond pixel
 * in CCW order: `(0,0), (1,0), (1,1), (0,1)`.
 */
export function pix2cornersNest(order: number, ipix: number): [Vec3d, Vec3d, Vec3d, Vec3d] {
  return [
    pix2vecNestContinuous(order, ipix, 0, 0),
    pix2vecNestContinuous(order, ipix, 1, 0),
    pix2vecNestContinuous(order, ipix, 1, 1),
    pix2vecNestContinuous(order, ipix, 0, 1),
  ];
}
