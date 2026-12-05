import * as THREE from 'three';
import { MAJOR_CONSTELLATIONS } from '../astronomy/constellations';
import { checkRepoAssetExists } from './repoAssets';

const J2000_OBLIQUITY_RAD = THREE.MathUtils.degToRad(23.4392911);
const COS_OBL = Math.cos(J2000_OBLIQUITY_RAD);
const SIN_OBL = Math.sin(J2000_OBLIQUITY_RAD);

// IAU 1958 / J2000 Galactic pole & ascending node constants for accurate Milky Way band orientation
const NGP_RA_RAD = THREE.MathUtils.degToRad(192.85948);
const NGP_DEC_RAD = THREE.MathUtils.degToRad(27.12825);
const SIN_NGP_DEC = Math.sin(NGP_DEC_RAD);
const COS_NGP_DEC = Math.cos(NGP_DEC_RAD);
const NCP_LON_RAD = THREE.MathUtils.degToRad(122.93192);

/**
 * Bright J2000 Hipparcos / Yale anchor catalog ([raHours, decDeg, vMag, bvColorIndex]).
 * Covers all first- to third-magnitude naked-eye stars visible accurately from the Solar System,
 * supplemented by deduplicated stars from `MAJOR_CONSTELLATIONS` (and up to 5,000 stars if
 * `/data/hyg_bright.json` is supplied).
 */
const J2000_ANCHOR_STARS: ReadonlyArray<readonly [number, number, number, number]> = [
  [6.7525, -16.7161, -1.46, 0.0],    // Sirius (alpha CMa)
  [6.3992, -52.6957, -0.74, 0.15],   // Canopus (alpha Car)
  [14.6601, -60.8351, -0.01, 0.71],  // Rigil Kentaurus (alpha Cen)
  [14.2610, 19.1824, -0.05, 1.23],   // Arcturus (alpha Boo)
  [18.6156, 38.7837, 0.03, 0.0],     // Vega (alpha Lyr)
  [5.2782, 45.9980, 0.08, 0.80],     // Capella (alpha Aur)
  [5.2423, -8.2016, 0.13, -0.03],    // Rigel (beta Ori)
  [7.6550, 5.2250, 0.34, 0.42],      // Procyon (alpha CMi)
  [5.9195, 7.4071, 0.42, 1.85],      // Betelgeuse (alpha Ori)
  [1.6286, -57.2368, 0.46, -0.16],   // Achernar (alpha Eri)
  [14.0637, -60.3730, 0.61, -0.23],  // Hadar (beta Cen)
  [19.8464, 8.8683, 0.76, 0.22],     // Altair (alpha Aql)
  [12.4433, -63.0991, 0.77, -0.24],  // Acrux (alpha Cru)
  [4.5987, 16.5093, 0.86, 1.54],     // Aldebaran (alpha Tau)
  [16.4901, -26.4320, 0.96, 1.83],   // Antares (alpha Sco)
  [13.4199, -11.1613, 0.97, -0.23],  // Spica (alpha Vir)
  [7.7553, 28.0262, 1.14, 1.00],     // Pollux (beta Gem)
  [22.9608, -29.6222, 1.16, 0.09],   // Fomalhaut (alpha PsA)
  [20.6905, 45.2803, 1.25, 0.09],    // Deneb (alpha Cyg)
  [12.7953, -59.6888, 1.25, -0.23],  // Mimosa (beta Cru)
  [10.1395, 11.9672, 1.35, -0.11],   // Regulus (alpha Leo)
  [6.9771, -28.9721, 1.50, -0.21],   // Adhara (epsilon CMa)
  [7.5767, 31.8883, 1.58, 0.03],     // Castor (alpha Gem)
  [17.5601, -37.1038, 1.62, -0.22],  // Shaula (lambda Sco)
  [12.5194, -57.1133, 1.63, 1.59],   // Gacrux (gamma Cru)
  [5.4189, 6.3497, 1.64, -0.22],     // Bellatrix (gamma Ori)
  [5.4382, 28.6074, 1.65, -0.13],    // Elnath (beta Tau)
  [9.2200, -69.7172, 1.68, 0.0],     // Miaplacidus (beta Car)
  [5.6036, -1.2019, 1.69, -0.18],    // Alnilam (epsilon Ori)
  [22.1372, -46.9610, 1.74, -0.13],  // Alnair (alpha Gru)
  [5.6793, -1.9426, 1.77, -0.21],    // Alnitak (zeta Ori)
  [12.9005, 55.9598, 1.77, -0.02],   // Alioth (epsilon UMa)
  [11.0621, 61.7510, 1.79, 1.07],    // Dubhe (alpha UMa)
  [3.4054, 49.8612, 1.79, 0.48],     // Mirfak (alpha Per)
  [7.1399, -26.3932, 1.83, 0.67],    // Wezen (delta CMa)
  [18.4029, -34.3846, 1.85, -0.03],  // Kaus Australis (epsilon Sgr)
  [8.3752, -59.5095, 1.86, 1.28],    // Avior (epsilon Car)
  [13.7923, 49.3133, 1.86, -0.19],   // Alkaid (eta UMa)
  [17.6220, -42.9978, 1.86, 0.40],   // Sargas (theta Sco)
  [5.9921, 44.9474, 1.90, 0.03],     // Menkalinan (beta Aur)
  [16.8111, -69.0277, 1.91, 1.44],   // Atria (alpha TrA)
  [6.6285, 16.3993, 1.93, 0.00],     // Alhena (gamma Gem)
  [20.4275, -56.7351, 1.94, -0.20],  // Peacock (alpha Pav)
  [8.7450, -54.7088, 1.96, 0.04],    // Alsephina (delta Vel)
  [6.3783, -17.9559, 1.98, -0.24],   // Mirzam (beta CMa)
  [9.4598, -8.6586, 1.98, 1.44],     // Alphard (alpha Hya)
  [2.5303, 89.2641, 1.98, 0.60],     // Polaris (alpha UMi)
  [2.0663, 23.4624, 2.00, 1.15],     // Hamal (alpha Ari)
  [10.3329, 19.8415, 2.01, 1.15],    // Algieba (gamma Leo)
  [0.7265, -17.9866, 2.04, 1.02],    // Diphda (beta Cet)
  [1.1622, 35.6206, 2.05, 1.58],     // Mirach (beta And)
  [18.9211, -26.2967, 2.05, -0.20],  // Nunki (sigma Sgr)
  [14.1114, -36.3699, 2.06, 1.01],   // Menkent (theta Cen)
  [0.1398, 29.0904, 2.06, -0.11],    // Alpheratz (alpha And)
  [5.7959, -9.6696, 2.09, -0.17],    // Saiph (kappa Ori)
  [14.8451, 74.1555, 2.08, 1.47],    // Kochab (beta UMi)
  [17.5822, 12.5600, 2.08, 0.15],    // Rasalhague (alpha Oph)
  [2.0650, 42.3297, 2.10, 1.20],     // Almach (gamma And)
  [3.1361, 40.9556, 2.12, -0.05],    // Algol (beta Per)
  [11.8177, 14.5721, 2.14, 0.09],    // Denebola (beta Leo)
  [9.1333, -43.4326, 2.21, 1.66],    // Suhail (lambda Vel)
  [20.3705, 40.2567, 2.23, 0.67],    // Sadr (gamma Cyg)
  [0.6751, 56.5373, 2.23, 1.17],     // Schedar (alpha Cas)
  [5.5334, -0.2991, 2.23, -0.22],    // Mintaka (delta Ori)
  [15.5781, 26.7147, 2.23, -0.02],   // Alphecca (alpha CrB)
  [9.2848, -59.2752, 2.25, 0.18],    // Aspidiske (iota Car)
  [17.9434, 51.4889, 2.23, 1.52],    // Etamin (gamma Dra)
  [13.3987, 54.9254, 2.27, 0.02],    // Mizar (zeta UMa)
  [0.1529, 59.1498, 2.27, 0.34],     // Caph (beta Cas)
  [16.8361, -34.2933, 2.29, 1.15],   // Larawag (epsilon Sco)
  [16.0056, -22.6217, 2.32, -0.12],  // Dschubba (delta Sco)
  [11.0307, 56.3824, 2.37, -0.01],   // Merak (beta UMa)
  [21.7364, 9.8750, 2.39, 1.52],     // Enif (epsilon Peg)
  [23.0629, 28.0828, 2.42, 1.67],    // Scheat (beta Peg)
  [11.8972, 53.6948, 2.44, 0.00],    // Phecda (gamma UMa)
  [7.4016, -29.3031, 2.45, -0.08],   // Aludra (eta CMa)
  [20.7702, 33.9703, 2.46, 1.03],    // Gienah (epsilon Cyg)
  [0.9451, 60.7167, 2.47, -0.15],    // Gamma Cas
  [23.0793, 15.2053, 2.48, -0.04],   // Markab (alpha Peg)
  [16.6194, -10.5671, 2.54, 0.02],   // Sabik (eta Oph)
  [11.2351, 20.5237, 2.56, 0.12],    // Zosma (delta Leo)
  [19.0435, -29.8800, 2.60, 0.08],   // Ascella (zeta Sgr)
  [16.0906, -19.8055, 2.62, -0.07],  // Graffias (beta Sco)
  [1.4303, 60.2353, 2.68, 0.13],     // Ruchbah (delta Cas)
  [18.3499, -29.8281, 2.70, 1.38],   // Kaus Media (delta Sgr)
  [19.7710, 10.6132, 2.72, 1.52],    // Tarazed (gamma Aql)
  [14.7498, 27.0742, 2.37, 0.97],    // Izar (epsilon Boo)
  [13.9114, 18.3977, 2.68, 0.58],    // Muphrid (eta Boo)
  [15.7378, 6.4256, 2.65, 1.17],     // Unukalhai (alpha Ser)
  [17.5072, 52.3014, 2.79, 0.98],    // Rastaban (beta Dra)
  [12.2524, -58.7489, 2.80, -0.19],  // Imai (delta Cru)
  [18.4660, -25.4217, 2.81, 1.04],   // Kaus Borealis (lambda Sgr)
  [0.2206, 15.1836, 2.84, -0.23],    // Algenib (gamma Peg)
  [3.9020, 31.8836, 2.85, 0.12],     // Atik (zeta Per)
  [3.7914, 24.1051, 2.87, -0.09],    // Alcyone (eta Tau)
  [19.7496, 45.1308, 2.87, -0.03],   // Fawaris (delta Cyg)
  [21.7843, -16.1272, 2.87, 0.29],   // Deneb Algedi (delta Cap)
  [15.9810, -26.1142, 2.89, -0.19],  // Fang (pi Sco)
  [3.9642, 40.0102, 2.89, -0.18],    // Epsilon Per
  [3.0793, 53.5060, 2.93, 0.70],     // Gamma Per
  [22.7171, 30.2212, 2.94, 0.86],    // Matar (eta Peg)
  [18.0968, -30.4240, 2.99, 1.00],   // Alnasl (gamma Sgr)
  [19.0902, 13.8635, 2.99, 0.01],    // Okab (zeta Aql)
  [5.6274, 21.1425, 3.00, -0.19],    // Tianguan (zeta Tau)
  [3.7153, 47.7875, 3.01, -0.13],    // Delta Per
  [19.5123, 27.9597, 3.08, 1.13],    // Albireo (beta Cyg)
  [20.3501, -14.7815, 3.08, 0.79],   // Dabih (beta Cap)
  [18.7609, -26.9908, 3.17, -0.22],  // Nunki neighbor (phi Sgr)
  [20.1880, -0.8215, 3.23, -0.07],   // Theta Aql
  [18.9824, 32.6896, 3.24, -0.09],   // Sulafat (gamma Lyr)
  [0.6554, 30.8610, 3.27, 1.28],     // Delta And
  [12.2571, 57.0326, 3.31, 0.08],    // Megrez (delta UMa)
  [5.5855, 9.9342, 3.33, -0.18],     // Meissa (lambda Ori)
  [11.2373, 15.4296, 3.33, 0.06],    // Chertan (theta Leo)
  [1.9065, 63.6701, 3.37, -0.13],    // Segin (epsilon Cas)
  [4.4770, 15.8709, 3.40, 0.95],     // Chamukuy (theta Tau)
  [22.6911, 10.8314, 3.41, -0.09],   // Homam (zeta Peg)
  [10.2782, 23.4173, 3.44, 0.25],    // Adhafera (zeta Leo)
  [19.1042, -4.8825, 3.44, -0.09],   // Lambda Aql
  [10.1223, 16.7627, 3.52, -0.03],   // Eta Leo
  [18.8347, 33.3627, 3.52, -0.00],   // Sheliak (beta Lyr)
  [4.4769, 19.1804, 3.53, 1.01],     // Ain (epsilon Tau)
  [20.3007, -12.5449, 3.57, 1.07],   // Algedi (alpha2 Cap)
  [16.9096, -42.3620, 3.62, 1.36],   // Zeta2 Sco
  [4.3299, 15.6276, 3.65, 0.99],     // Prima Hyadum (gamma Tau)
  [21.6678, -16.6623, 3.68, 0.29],   // Nashira (gamma Cap)
  [19.9219, 6.4068, 3.71, 0.86],     // Alshain (beta Aql)
  [21.4452, -22.4113, 3.74, 1.00],   // Zeta Cap
  [0.9463, 38.4993, 3.87, 0.13],     // Mu And
  [9.8789, 26.0070, 3.88, 1.22],     // Rasalas (mu Leo)
  [7.0628, -15.6333, 4.12, -0.11],   // Muliphein (gamma CMa)
  [20.8644, -26.9193, 4.12, 1.20],   // Omega Cap
  [18.7463, 37.6051, 4.36, 0.19],    // Zeta1 Lyr
  [18.7389, 39.6699, 4.60, 0.16],    // Epsilon Lyr
];

type HygCatalogObject = {
  ra?: number;
  raHours?: number;
  dec?: number;
  decDeg?: number;
  mag: number;
  ci?: number;
  bv?: number;
};

type HygCatalogRow = readonly [number, number, number, number] | HygCatalogObject;

function equatorialToEclipticScene(
  raHours: number,
  decDeg: number,
  radius: number,
  out: THREE.Vector3
): THREE.Vector3 {
  const ra = (raHours / 24) * Math.PI * 2;
  const dec = THREE.MathUtils.degToRad(decDeg);
  const cosDec = Math.cos(dec);
  const xEq = cosDec * Math.cos(ra);
  const yEq = cosDec * Math.sin(ra);
  const zEq = Math.sin(dec);

  // Rotate J2000 equatorial -> J2000 ecliptic (around vernal equinox X axis)
  const yEcl = yEq * COS_OBL + zEq * SIN_OBL;
  const zEcl = -yEq * SIN_OBL + zEq * COS_OBL;

  // Map ecliptic (x, y, z) to Three.js scene axes (X = vernal equinox, Y = ecliptic north, Z = -yEcl)
  return out.set(xEq * radius, zEcl * radius, -yEcl * radius);
}

/**
 * Exact IAU 1958 Galactic (l, b) -> Equatorial J2000 -> Solar Ecliptic J2000 scene vector.
 * Ensures the unresolved Milky Way stellar band aligns astrometrically with real constellations.
 */
function galacticToEclipticScene(
  lRad: number,
  bRad: number,
  radius: number,
  out: THREE.Vector3
): THREE.Vector3 {
  const sinB = Math.sin(bRad);
  const cosB = Math.cos(bRad);
  const dl = NCP_LON_RAD - lRad;
  const cosDl = Math.cos(dl);
  const sinDl = Math.sin(dl);

  const sinDec = SIN_NGP_DEC * sinB + COS_NGP_DEC * cosB * cosDl;
  const dec = Math.asin(Math.max(-1, Math.min(1, sinDec)));
  const y = cosB * sinDl;
  const x = COS_NGP_DEC * sinB - SIN_NGP_DEC * cosB * cosDl;
  const ra = NGP_RA_RAD + Math.atan2(y, x);

  const cosDec = Math.cos(dec);
  const xEq = cosDec * Math.cos(ra);
  const yEq = cosDec * Math.sin(ra);
  const zEq = Math.sin(dec);

  const yEcl = yEq * COS_OBL + zEq * SIN_OBL;
  const zEcl = -yEq * SIN_OBL + zEq * COS_OBL;
  return out.set(xEq * radius, zEcl * radius, -yEcl * radius);
}

/**
 * Converts an astronomical B-V color index (range -0.35 O/B hot blue .. +1.85 M cool red-orange)
 * into a physically calibrated linear-sRGB star chromaticity using Ballesteros' Planckian formula.
 */
function bvIndexToLinearRgb(bv: number, out: THREE.Color): THREE.Color {
  const clampedBv = Math.max(-0.35, Math.min(1.9, bv));
  const tEff =
    4600 * (1 / (0.92 * clampedBv + 1.7) + 1 / (0.92 * clampedBv + 0.62));

  const t = Math.max(2600, Math.min(32000, tEff)) / 100;
  let r = 1.0;
  let g = 1.0;
  let b = 1.0;

  if (t <= 66) {
    r = 1.0;
    g = Math.max(0, Math.min(1, (99.4708025861 * Math.log(t) - 161.1195681661) / 255));
    if (t <= 19) {
      b = 0.0;
    } else {
      b = Math.max(0, Math.min(1, (138.5177312231 * Math.log(t - 10) - 305.0447927307) / 255));
    }
  } else {
    r = Math.max(0, Math.min(1, (329.698727446 * Math.pow(t - 60, -0.1332047592)) / 255));
    g = Math.max(0, Math.min(1, (288.1221695283 * Math.pow(t - 60, -0.0755148492)) / 255));
    b = 1.0;
  }

  out.setRGB(
    0.16 + 0.84 * r,
    0.18 + 0.82 * g,
    0.18 + 0.82 * b
  );
  return out;
}

/**
 * High-performance astronomical star-field rendering real J2000 bright stars at optical infinity
 * plus an IAU-aligned faint unresolved Milky Way & deep-field telescopic stellar layer.
 * Zero fake bright foreground stars appear inside the Solar System; 3D parallax is gated off inside
 * the Heliosphere (`parallaxGain = 0`) and engages smoothly upon entering interstellar space.
 */
export class DistantStarField {
  public readonly starCount: number;
  public readonly geometry: THREE.BufferGeometry;
  public readonly material: THREE.ShaderMaterial;
  public readonly points: THREE.Points;

  private readonly _parallaxDelta = new THREE.Vector3();
  private disposed = false;

  constructor(starCount = 56_000, minRadius = 1150, maxRadius = 2850) {
    this.starCount = starCount;

    const positions = new Float32Array(starCount * 3);
    const colors = new Float32Array(starCount * 3);
    const sizes = new Float32Array(starCount);
    const depths = new Float32Array(starCount);
    const magnitudes = new Float32Array(starCount);
    const phases = new Float32Array(starCount);
    const twinkleSpeeds = new Float32Array(starCount);
    const seeds = new Float32Array(starCount);
    const scintAmps = new Float32Array(starCount);

    const tempPos = new THREE.Vector3();
    const tempCol = new THREE.Color();

    let seed = 42197;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    const writeCatalogStar = (
      slot: number,
      raHours: number,
      decDeg: number,
      vMag: number,
      bvIndex: number
    ) => {
      const catalogRadius = maxRadius * 0.985;
      equatorialToEclipticScene(raHours, decDeg, catalogRadius, tempPos);
      positions[slot * 3] = tempPos.x;
      positions[slot * 3 + 1] = tempPos.y;
      positions[slot * 3 + 2] = tempPos.z;
      depths[slot] = 1.0;

      const clampedMag = Math.max(-1.5, Math.min(7.5, vMag));
      const starSize = THREE.MathUtils.clamp(14.5 - clampedMag * 2.0, 2.2, 16.2);
      sizes[slot] = starSize;
      magnitudes[slot] = Math.max(0.24, Math.min(1.6, Math.pow(10, -0.18 * (clampedMag - 3.4))));

      bvIndexToLinearRgb(bvIndex, tempCol);
      const lumScale = 0.58 + 0.42 * Math.min(1.25, magnitudes[slot]);
      colors[slot * 3] = tempCol.r * lumScale;
      colors[slot * 3 + 1] = tempCol.g * lumScale;
      colors[slot * 3 + 2] = tempCol.b * lumScale;
      scintAmps[slot] = clampedMag < 2.0 ? 0.12 : 0.07;
    };

    // Build deduplicated combined J2000 bright sky catalog (anchor table + all constellation stars)
    const brightCatalog: Array<readonly [number, number, number, number]> = [...J2000_ANCHOR_STARS];
    for (const con of MAJOR_CONSTELLATIONS) {
      for (const cs of con.stars) {
        const raRadA = (cs.raHours / 24) * Math.PI * 2;
        const decRadA = THREE.MathUtils.degToRad(cs.decDeg);
        const dup = brightCatalog.some(([raB, decB]) => {
          const raRadB = (raB / 24) * Math.PI * 2;
          const decRadB = THREE.MathUtils.degToRad(decB);
          const dCos =
            Math.sin(decRadA) * Math.sin(decRadB) +
            Math.cos(decRadA) * Math.cos(decRadB) * Math.cos(raRadA - raRadB);
          return dCos > 0.99998; // ~0.36 deg angular duplicate check
        });
        if (!dup) {
          brightCatalog.push([cs.raHours, cs.decDeg, cs.mag, 0.15]);
        }
      }
    }

    // Background unresolved faint telescopic stars (V = 5.6..9.2 ONLY; zero fake bright foreground stars)
    for (let i = 0; i < starCount; i++) {
      const depth = 0.35 + Math.pow(rand(), 0.72) * 0.65;
      depths[i] = depth;

      const dist = minRadius + depth * (maxRadius - minRadius);
      const lRad = rand() * Math.PI * 2;
      const uBand = rand();
      let bRad: number;
      if (uBand < 0.48) {
        // Real IAU Galactic plane unresolved Milky Way star density enhancement toward b = 0
        bRad = (rand() + rand() - 1) * 0.24;
      } else {
        bRad = Math.asin(2 * rand() - 1);
      }

      galacticToEclipticScene(lRad, bRad, dist, tempPos);
      positions[i * 3] = tempPos.x;
      positions[i * 3 + 1] = tempPos.y;
      positions[i * 3 + 2] = tempPos.z;

      const magRoll = rand();
      let appMag: number;
      let starSize: number;
      if (magRoll > 0.88) {
        appMag = 5.6 + rand() * 1.1;
        starSize = 1.75 + rand() * 0.55;
      } else {
        appMag = 6.7 + Math.pow(rand(), 0.85) * 2.6;
        starSize = 1.0 + Math.pow(rand(), 1.45) * 0.95;
      }

      sizes[i] = starSize;
      magnitudes[i] = Math.max(0.09, Math.min(0.32, Math.pow(10, -0.17 * (appMag - 4.0))));

      const popRoll = rand();
      let bvIndex: number;
      if (popRoll < 0.24) {
        bvIndex = -0.25 + rand() * 0.45;
      } else if (popRoll < 0.65) {
        bvIndex = 0.25 + rand() * 0.52;
      } else {
        bvIndex = 0.78 + Math.pow(rand(), 1.15) * 0.78;
      }

      bvIndexToLinearRgb(bvIndex, tempCol);
      const lumScale = (0.42 + 0.36 * magnitudes[i]) * (0.82 + (1.0 - depth) * 0.14);
      colors[i * 3] = tempCol.r * lumScale;
      colors[i * 3 + 1] = tempCol.g * lumScale;
      colors[i * 3 + 2] = tempCol.b * lumScale;

      phases[i] = rand() * Math.PI * 2;
      twinkleSpeeds[i] = 0.65 + rand() * 2.1;
      seeds[i] = rand() * 997.3;
      scintAmps[i] = 0.04 + rand() * 0.07;
    }

    // Seed exact J2000 bright navigation & constellation stars into the leading catalog slots
    for (let k = 0; k < brightCatalog.length && k < starCount; k++) {
      const [ra, dec, mag, bv] = brightCatalog[k];
      writeCatalogStar(k, ra, dec, mag, bv);
    }

    this.geometry = new THREE.BufferGeometry();
    const posAttr = new THREE.BufferAttribute(positions, 3);
    const colAttr = new THREE.BufferAttribute(colors, 3);
    const sizeAttr = new THREE.BufferAttribute(sizes, 1);
    const depthAttr = new THREE.BufferAttribute(depths, 1);
    const magAttr = new THREE.BufferAttribute(magnitudes, 1);
    const scintAttr = new THREE.BufferAttribute(scintAmps, 1);

    this.geometry.setAttribute('position', posAttr);
    this.geometry.setAttribute('aColor', colAttr);
    this.geometry.setAttribute('aSize', sizeAttr);
    this.geometry.setAttribute('aDepth', depthAttr);
    this.geometry.setAttribute('aMag', magAttr);
    this.geometry.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
    this.geometry.setAttribute('aTwinkleSpeed', new THREE.BufferAttribute(twinkleSpeeds, 1));
    this.geometry.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1));
    this.geometry.setAttribute('aScintAmp', scintAttr);

    // Optional HYG bright-star catalog layer (~5,000 real stars if `/public/data/hyg_bright.json` is supplied)
    void (async () => {
      if (!(await checkRepoAssetExists('/data/hyg_bright.json'))) return;
      try {
        const res = await fetch('/data/hyg_bright.json');
        if (!res.ok || this.disposed) return;
        const ct = (res.headers.get('content-type') || '').toLowerCase();
        if (ct.includes('text/html')) return;
        const rows = (await res.json()) as HygCatalogRow[];
        if (!Array.isArray(rows) || this.disposed) return;

        const maxCatalog = Math.min(5000, rows.length, starCount);
        for (let i = 0; i < maxCatalog; i++) {
          const row = rows[i];
          if (Array.isArray(row)) {
            writeCatalogStar(i, row[0] ?? 0, row[1] ?? 0, row[2] ?? 5.5, row[3] ?? 0.35);
          } else if (row && typeof row === 'object') {
            const obj = row as HygCatalogObject;
            writeCatalogStar(
              i,
              obj.raHours ?? obj.ra ?? 0,
              obj.decDeg ?? obj.dec ?? 0,
              obj.mag ?? 5.5,
              obj.ci ?? obj.bv ?? 0.35
            );
          }
        }
        posAttr.needsUpdate = true;
        colAttr.needsUpdate = true;
        sizeAttr.needsUpdate = true;
        depthAttr.needsUpdate = true;
        magAttr.needsUpdate = true;
        scintAttr.needsUpdate = true;
      } catch {
        // Keep built-in J2000 anchor stars + galactic background cleanly
      }
    })();

    this.material = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uThemeIntensity: { value: 1.0 },
        uPixelRatio: { value: 1.0 },
        uParallaxDelta: { value: new THREE.Vector3() },
        uParallaxScale: { value: 0.0 },
      },
      vertexShader: /* glsl */ `
        attribute vec3 aColor;
        attribute float aSize;
        attribute float aDepth;
        attribute float aMag;
        attribute float aPhase;
        attribute float aTwinkleSpeed;
        attribute float aSeed;
        attribute float aScintAmp;

        uniform float uTime;
        uniform float uPixelRatio;
        uniform vec3 uParallaxDelta;
        uniform float uParallaxScale;

        varying vec3 vColor;
        varying float vFlare;
        varying float vTwinkle;
        varying float vMag;
        varying float vChromaShift;

        float hash11(float p) {
          p = fract(p * 0.1031);
          p *= p + 33.33;
          p *= p + p;
          return fract(p);
        }

        float valueNoise1D(float x) {
          float i = floor(x);
          float f = fract(x);
          float u = f * f * (3.0 - 2.0 * f);
          return mix(hash11(i), hash11(i + 1.0), u);
        }

        void main() {
          vColor = aColor;
          vMag = aMag;

          float t = uTime * aTwinkleSpeed;
          float irrWave = 0.58 * sin(t + aPhase) + 0.42 * sin(t * 1.61803 + aPhase * 2.71828);
          float stochastic = irrWave;
          if (aSize >= 2.2) {
            float nSlow = valueNoise1D(t * 0.52 + aSeed) * 2.0 - 1.0;
            float nFast = valueNoise1D(t * 1.43 + aSeed * 2.17) * 2.0 - 1.0;
            stochastic = 0.6 * (0.65 * nSlow + 0.35 * nFast) + 0.4 * irrWave;
          }

          float shimmer = 1.0 + stochastic * aScintAmp;
          vTwinkle = clamp(shimmer, 0.78, 1.32);
          vChromaShift = stochastic * 0.09;
          vFlare = clamp(smoothstep(7.8, 13.5, aSize), 0.0, 1.1);

          float rawShiftMag = length(uParallaxDelta);
          vec3 boundedDelta = rawShiftMag > 1e-4
            ? uParallaxDelta * (260.0 / (rawShiftMag + 260.0))
            : vec3(0.0);
          vec3 shiftedPos = position - boundedDelta * (1.0 - aDepth) * uParallaxScale;

          vec4 mvPosition = modelViewMatrix * vec4(shiftedPos, 1.0);
          float viewDist = max(140.0, -mvPosition.z);
          float sizePulse = 0.94 + 0.06 * shimmer;
          float depthSizeBoost = 1.18 - aDepth * 0.32;
          gl_PointSize = clamp(
            aSize * depthSizeBoost * uPixelRatio * (1180.0 / viewDist) * sizePulse,
            1.1,
            16.5
          );
          vec4 clipPos = projectionMatrix * mvPosition;
          if (mvPosition.z < 0.0) {
            // Skybox infinity depth: stays occluded behind opaque planets/stars but never far-plane clipped
            clipPos.z = clipPos.w * 0.9998;
          }
          gl_Position = clipPos;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uThemeIntensity;
        varying vec3 vColor;
        varying float vFlare;
        varying float vTwinkle;
        varying float vMag;
        varying float vChromaShift;

        void main() {
          vec2 uv = gl_PointCoord - vec2(0.5);
          float d = length(uv) * 2.0;
          if (d > 1.0) discard;

          float edgeFade = smoothstep(1.0, 0.65, d);
          float core = exp(-d * d * 24.0);
          float halo = exp(-d * 4.8) * 0.46 * edgeFade;

          float spikes = 0.0;
          if (vFlare > 0.001) {
            float ax = abs(uv.x);
            float ay = abs(uv.y);
            float spikeX = exp(-ay * 34.0) * exp(-ax * 6.2);
            float spikeY = exp(-ax * 34.0) * exp(-ay * 6.2);
            spikes = (spikeX + spikeY) * 0.52 * vFlare * edgeFade;
          }

          vec3 scintTint = vColor * vec3(1.0 + vChromaShift * 0.35, 1.0, 1.0 - vChromaShift * 0.35);
          float lum = (core + halo + spikes) * vTwinkle * vMag;
          vec3 col = mix(scintTint, vec3(1.0), clamp(core * 0.5 + spikes * 0.42, 0.0, 0.85)) * uThemeIntensity;
          gl_FragColor = vec4(col * lum, clamp(lum, 0.0, 1.0));
        }
      `,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.AdditiveBlending,
    });

    this.points = new THREE.Points(this.geometry, this.material);
    this.points.name = 'distant-star-field';
    this.points.frustumCulled = false;
    this.points.renderOrder = -5;
  }

  /**
   * Updates parallax relative to the camera's anchoring infinity boundary and advances subtle scintillation.
   * Zero per-frame heap allocations.
   */
  public update(
    cameraWorldPos: THREE.Vector3,
    anchorInfinityPos: THREE.Vector3,
    elapsedTime: number,
    themeIntensity: number,
    pixelRatio: number,
    parallaxGain = 1.0
  ): void {
    this.points.position.copy(cameraWorldPos);
    this._parallaxDelta.subVectors(cameraWorldPos, anchorInfinityPos);

    this.material.uniforms.uParallaxDelta.value.copy(this._parallaxDelta);
    this.material.uniforms.uParallaxScale.value = 0.24 * parallaxGain;
    this.material.uniforms.uTime.value = elapsedTime;
    this.material.uniforms.uThemeIntensity.value = 0.88 + (themeIntensity - 1.0) * 0.45;
    this.material.uniforms.uPixelRatio.value = pixelRatio;
  }

  public dispose(): void {
    this.disposed = true;
    this.geometry.dispose();
    this.material.dispose();
  }
}
