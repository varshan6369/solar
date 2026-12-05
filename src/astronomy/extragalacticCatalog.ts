export type ExtragalacticTier = 'localgroup' | 'supercluster' | 'universe';

export interface ExtragalacticEntry {
  id: string;
  name: string;
  shortLabel: string;
  tier: ExtragalacticTier;
  classification: string;
  distanceLabel: string;
  lightTimeLabel: string;
  diameterLabel: string;
  massOrRedshift: string;
  accentHex: string;
  /** Scene coordinates within the object's local floating-origin tier. */
  pos: { x: number; y: number; z: number };
  /** Visual radius in local tier scene units. */
  visualRadius: number;
  /** Optional spiral disk inclination [rx, ry, rz] in radians for Local Group galaxies. */
  tilt?: [number, number, number];
  kind: 'spiral' | 'dwarf' | 'cluster' | 'attractor' | 'filament' | 'void' | 'horizon';
  summary: string;
  highlights: string[];
}

/**
 * Curated scientifically grounded catalog spanning Local Group (Mly),
 * Virgo / Laniakea Supercluster (10–700 Mly), and the Observable Universe (Gly).
 *
 * Local tier scales:
 *  - localgroup:   1 unit = 0.05 Mly (50 kly)
 *  - supercluster: 1 unit = 2.0 Mly
 *  - universe:     1 unit = 0.12 Gly  (46.5 Gly comoving horizon = 387.5 units)
 */
export const EXTRAGALACTIC_CATALOG: ExtragalacticEntry[] = [
  // ================= TIER 5: LOCAL GROUP (1 unit = 0.05 Mly) =================
  {
    id: 'lg-milky-way',
    name: 'Milky Way Galaxy',
    shortLabel: 'Milky Way · You Are Here',
    tier: 'localgroup',
    classification: 'Barred Spiral (SBbc)',
    distanceLabel: '0 Mly (Home Galaxy)',
    lightTimeLabel: '0 yr',
    diameterLabel: '105,700 ly',
    massOrRedshift: '~1.15 × 10¹² M☉',
    accentHex: '#38bdf8',
    pos: { x: 0, y: 0, z: 0 },
    visualRadius: 3.4,
    tilt: [0.18, 0.0, 0.08],
    kind: 'spiral',
    summary:
      'Our home barred spiral galaxy, hosting 100–400 billion stars and anchored by Sagittarius A* at its core. Second largest member of the Local Group.',
    highlights: [
      'Zoom inward below 0.55 Mly to smoothly re-enter the Milky Way spiral arms',
      'Surrounded by over 50 known dwarf satellite galaxies',
      'Approaching Andromeda (M31) at ~110 km/s',
    ],
  },
  {
    id: 'lg-lmc',
    name: 'Large Magellanic Cloud',
    shortLabel: 'LMC',
    tier: 'localgroup',
    classification: 'Magellanic Spiral Dwarf (SBm)',
    distanceLabel: '0.163 Mly (163,000 ly)',
    lightTimeLabel: '163,000 yr',
    diameterLabel: '32,200 ly',
    massOrRedshift: '~1.4 × 10¹¹ M☉',
    accentHex: '#93c5fd',
    pos: { x: -4.8, y: -2.1, z: 3.2 },
    visualRadius: 1.45,
    kind: 'dwarf',
    summary:
      'The largest and brightest satellite galaxy orbiting the Milky Way, home to the giant Tarantula Nebula starburst region and Supernova 1987A.',
    highlights: [
      'Fourth most massive galaxy in the Local Group',
      'Connected to the SMC by a tidal hydrogen bridge',
    ],
  },
  {
    id: 'lg-smc',
    name: 'Small Magellanic Cloud',
    shortLabel: 'SMC',
    tier: 'localgroup',
    classification: 'Dwarf Irregular (dIrr)',
    distanceLabel: '0.200 Mly (200,000 ly)',
    lightTimeLabel: '200,000 yr',
    diameterLabel: '18,900 ly',
    massOrRedshift: '~7 × 10⁹ M☉',
    accentHex: '#a5b4fc',
    pos: { x: -6.2, y: -3.2, z: 5.0 },
    visualRadius: 1.0,
    kind: 'dwarf',
    summary:
      'A metal-poor dwarf irregular galaxy containing hundreds of millions of stars, tidally stretched by gravitational encounters with the LMC and Milky Way.',
    highlights: ['Visible to the naked eye from the Southern Hemisphere'],
  },
  {
    id: 'lg-ngc6822',
    name: "Barnard's Galaxy (NGC 6822)",
    shortLabel: 'NGC 6822',
    tier: 'localgroup',
    classification: 'Barred Dwarf Irregular (IBm)',
    distanceLabel: '1.63 Mly',
    lightTimeLabel: '1.63 Myr',
    diameterLabel: '7,000 ly',
    massOrRedshift: '~1 × 10⁹ M☉',
    accentHex: '#c4b5fd',
    pos: { x: 24, y: -11, z: -20 },
    visualRadius: 1.15,
    kind: 'dwarf',
    summary:
      'An isolated dwarf irregular galaxy in Sagittarius filled with glowing H-II star-forming nebulae, historically used by Edwin Hubble to prove galaxies lie outside the Milky Way.',
    highlights: ['Key historical milestone in extragalactic distance measurement'],
  },
  {
    id: 'lg-andromeda',
    name: 'Andromeda Galaxy (M31)',
    shortLabel: 'Andromeda (M31)',
    tier: 'localgroup',
    classification: 'Grand Spiral (SA(s)b)',
    distanceLabel: '2.54 Mly',
    lightTimeLabel: '2.54 Myr',
    diameterLabel: '152,000 ly',
    massOrRedshift: '~1.5 × 10¹² M☉',
    accentHex: '#fcd34d',
    pos: { x: 38, y: 14, z: 31 },
    visualRadius: 5.2,
    tilt: [0.95, 0.42, -0.35],
    kind: 'spiral',
    summary:
      'The largest spiral galaxy in the Local Group, holding roughly one trillion stars. It is the most distant object routinely visible to the unaided human eye.',
    highlights: [
      'Contains roughly 2–3× as many stars as the Milky Way',
      'Projected to merge with the Milky Way in ~4.5 billion years',
    ],
  },
  {
    id: 'lg-triangulum',
    name: 'Triangulum Galaxy (M33)',
    shortLabel: 'Triangulum (M33)',
    tier: 'localgroup',
    classification: 'Unbarred Spiral (SA(s)cd)',
    distanceLabel: '2.73 Mly',
    lightTimeLabel: '2.73 Myr',
    diameterLabel: '61,100 ly',
    massOrRedshift: '~5 × 10¹⁰ M☉',
    accentHex: '#67e8f9',
    pos: { x: 46, y: 8, z: 18 },
    visualRadius: 2.4,
    tilt: [-0.55, 0.25, 0.48],
    kind: 'spiral',
    summary:
      'The third-largest member of the Local Group—a pristine, loosely wound face-on spiral galaxy hosting NGC 604, one of the largest known star-forming nebulae.',
    highlights: ['Gravitationally linked to the Andromeda subgroup'],
  },
  {
    id: 'lg-m110',
    name: 'Messier 110 (M110)',
    shortLabel: 'M110',
    tier: 'localgroup',
    classification: 'Dwarf Elliptical (dE5)',
    distanceLabel: '2.69 Mly',
    lightTimeLabel: '2.69 Myr',
    diameterLabel: '17,000 ly',
    massOrRedshift: '~1 × 10¹⁰ M☉',
    accentHex: '#fde68a',
    pos: { x: 34, y: 19, z: 36 },
    visualRadius: 1.05,
    kind: 'dwarf',
    summary:
      'A bright dwarf elliptical satellite orbiting Andromeda, unusually rich in dust lanes and young blue stars near its center.',
    highlights: ['Surrounded by a halo of 8 globular clusters'],
  },
  {
    id: 'lg-ic1613',
    name: 'IC 1613',
    shortLabel: 'IC 1613',
    tier: 'localgroup',
    classification: 'Dwarf Irregular (IBm)',
    distanceLabel: '2.38 Mly',
    lightTimeLabel: '2.38 Myr',
    diameterLabel: '10,000 ly',
    massOrRedshift: '~1 × 10⁸ M☉',
    accentHex: '#bae6fd',
    pos: { x: -30, y: 18, z: 32 },
    visualRadius: 1.0,
    kind: 'dwarf',
    summary:
      'An exceptionally dust-free dwarf galaxy that serves as a pristine cosmic yardstick for calibrating Cepheid variable stars.',
    highlights: ['Ultra-low internal dust extinction'],
  },

  // ========== TIER 6: VIRGO & LANIAKEA SUPERCLUSTER (1 unit = 2.0 Mly) ==========
  {
    id: 'sc-local-group',
    name: 'Local Group',
    shortLabel: 'Local Group · Home',
    tier: 'supercluster',
    classification: 'Galaxy Group (~80+ galaxies)',
    distanceLabel: '0 Mly (Origin)',
    lightTimeLabel: '0 yr',
    diameterLabel: '10 Mly',
    massOrRedshift: '~2.5 × 10¹² M☉',
    accentHex: '#38bdf8',
    pos: { x: 0, y: 0, z: 0 },
    visualRadius: 2.8,
    kind: 'cluster',
    summary:
      'Our home gravitational group of over 80 galaxies dominated by the Milky Way and Andromeda, sitting on the quiet outskirts of the Virgo Supercluster.',
    highlights: ['Zoom inward below 27 Mly to explore individual Local Group galaxies'],
  },
  {
    id: 'sc-virgo',
    name: 'Virgo Cluster (M87)',
    shortLabel: 'Virgo Cluster',
    tier: 'supercluster',
    classification: 'Rich Galaxy Cluster (~1,500 galaxies)',
    distanceLabel: '53.8 Mly',
    lightTimeLabel: '53.8 Myr',
    diameterLabel: '15 Mly',
    massOrRedshift: '~1.2 × 10¹⁵ M☉',
    accentHex: '#fbbf24',
    pos: { x: 24, y: 7, z: -12 },
    visualRadius: 6.2,
    kind: 'cluster',
    summary:
      'The massive heart of the Virgo Supercluster, dominated by supergiant elliptical galaxy Messier 87 and its 6.5-billion-solar-mass black hole imaged by the EHT.',
    highlights: [
      'Primary nearby gravitational pull shaping the Local Group velocity',
      'Contains more than 1,300 confirmed member galaxies',
    ],
  },
  {
    id: 'sc-fornax',
    name: 'Fornax Cluster',
    shortLabel: 'Fornax Cluster',
    tier: 'supercluster',
    classification: 'Galaxy Cluster (~60+ bright galaxies)',
    distanceLabel: '62 Mly',
    lightTimeLabel: '62 Myr',
    diameterLabel: '6 Mly',
    massOrRedshift: '~7 × 10¹³ M☉',
    accentHex: '#93c5fd',
    pos: { x: -24, y: -15, z: 12 },
    visualRadius: 4.0,
    kind: 'cluster',
    summary:
      'The second richest galaxy cluster within 100 million light-years, anchored by the giant elliptical galaxy NGC 1399 in the southern sky.',
    highlights: ['Home to famous barred spiral NGC 1365'],
  },
  {
    id: 'sc-hydra',
    name: 'Hydra Cluster (Abell 1060)',
    shortLabel: 'Hydra Cluster',
    tier: 'supercluster',
    classification: 'Galaxy Cluster (~157 bright galaxies)',
    distanceLabel: '158 Mly',
    lightTimeLabel: '158 Myr',
    diameterLabel: '10 Mly',
    massOrRedshift: '~3 × 10¹⁴ M☉',
    accentHex: '#f59e0b',
    pos: { x: 56, y: -22, z: 48 },
    visualRadius: 5.5,
    kind: 'cluster',
    summary:
      'A prominent lobe of the Hydra–Centaurus complex feeding directly into the Laniakea gravitational watershed.',
    highlights: ['Spans ~10 million light-years with a high dark-matter fraction'],
  },
  {
    id: 'sc-centaurus',
    name: 'Centaurus Cluster (Abell 3526)',
    shortLabel: 'Centaurus Cluster',
    tier: 'supercluster',
    classification: 'Galaxy Cluster (~300 galaxies)',
    distanceLabel: '170 Mly',
    lightTimeLabel: '170 Myr',
    diameterLabel: '12 Mly',
    massOrRedshift: '~4 × 10¹⁴ M☉',
    accentHex: '#fb923c',
    pos: { x: 74, y: -10, z: 42 },
    visualRadius: 6.0,
    kind: 'cluster',
    summary:
      'A densely packed galaxy cluster sitting directly along the stream flowing from the Milky Way toward the Great Attractor.',
    highlights: ['Anchored by brightest cluster galaxy NGC 4696'],
  },
  {
    id: 'sc-great-attractor',
    name: 'Great Attractor (Norma Basin)',
    shortLabel: 'Great Attractor',
    tier: 'supercluster',
    classification: 'Gravitational Valley · Laniakea Core',
    distanceLabel: '220 Mly',
    lightTimeLabel: '220 Myr',
    diameterLabel: '40 Mly basin',
    massOrRedshift: '~10¹⁶ M☉ region',
    accentHex: '#f97316',
    pos: { x: 98, y: -6, z: 54 },
    visualRadius: 8.5,
    kind: 'attractor',
    summary:
      'The deep gravitational basin at the heart of the Laniakea Supercluster ("immeasurable heaven"), pulling ~100,000 galaxies—including the Milky Way—along sweeping filamentary streams.',
    highlights: [
      'Defines the 520 Mly Laniakea gravitational watershed',
      'Partially obscured from Earth by the Milky Way dust plane (Zone of Avoidance)',
    ],
  },
  {
    id: 'sc-perseus-pisces',
    name: 'Perseus–Pisces Supercluster',
    shortLabel: 'Perseus–Pisces',
    tier: 'supercluster',
    classification: 'Neighboring Supercluster Chain',
    distanceLabel: '250 Mly',
    lightTimeLabel: '250 Myr',
    diameterLabel: '300 Mly filament',
    massOrRedshift: 'z ≈ 0.018',
    accentHex: '#818cf8',
    pos: { x: -108, y: 28, z: -56 },
    visualRadius: 7.4,
    kind: 'filament',
    summary:
      'A colossal adjacent supercluster chain stretching 300 million light-years across the opposite side of the sky from Laniakea.',
    highlights: ['One of the largest contiguous galaxy chains in the nearby universe'],
  },
  {
    id: 'sc-coma',
    name: 'Coma Cluster (Abell 1656)',
    shortLabel: 'Coma Cluster',
    tier: 'supercluster',
    classification: 'Ultra-Rich Cluster (>1,000 galaxies)',
    distanceLabel: '321 Mly',
    lightTimeLabel: '321 Myr',
    diameterLabel: '20 Mly',
    massOrRedshift: '~1.4 × 10¹⁵ M☉',
    accentHex: '#fcd34d',
    pos: { x: 42, y: 120, z: -92 },
    visualRadius: 7.2,
    kind: 'cluster',
    summary:
      'Where Fritz Zwicky first inferred the existence of dark matter in 1933 after measuring galaxy orbital speeds far exceeding visible mass.',
    highlights: ['Dominated by two supergiant ellipticals: NGC 4874 and NGC 4889'],
  },
  {
    id: 'sc-shapley',
    name: 'Shapley Supercluster',
    shortLabel: 'Shapley Supercluster',
    tier: 'supercluster',
    classification: 'Mega-Supercluster (~8,000 galaxies)',
    distanceLabel: '650 Mly',
    lightTimeLabel: '650 Myr',
    diameterLabel: '400 Mly',
    massOrRedshift: '~10¹⁶ M☉',
    accentHex: '#f472b6',
    pos: { x: 245, y: 22, z: 140 },
    visualRadius: 11.0,
    kind: 'cluster',
    summary:
      'The most massive concentration of galaxies in our 1-billion-light-year local volume, exerting an additional bulk pull beyond the Great Attractor.',
    highlights: ['Contains over 8,000 galaxies and 25 rich Abell clusters'],
  },

  // ========== TIER 7: OBSERVABLE UNIVERSE (1 unit = 0.12 Gly) ==========
  {
    id: 'uni-laniakea',
    name: 'Laniakea Supercluster',
    shortLabel: 'Laniakea · Home',
    tier: 'universe',
    classification: 'Home Supercluster (~100,000 galaxies)',
    distanceLabel: '0 Gly (Observer Center)',
    lightTimeLabel: '0 yr',
    diameterLabel: '0.52 Gly (520 Mly)',
    massOrRedshift: '~10¹⁷ M☉',
    accentHex: '#38bdf8',
    pos: { x: 0, y: 0, z: 0 },
    visualRadius: 5.5,
    kind: 'cluster',
    summary:
      'A single glowing knot at the center of our observable horizon—housing 100,000 galaxies, yet comprising less than 0.0001% of the volume of the Observable Universe.',
    highlights: ['Zoom inward below 2.1 Gly to trace Laniakea’s gravitational streams'],
  },
  {
    id: 'uni-bootes-void',
    name: 'Boötes Void (The Great Nothing)',
    shortLabel: 'Boötes Void',
    tier: 'universe',
    classification: 'Cosmic Supervoid',
    distanceLabel: '0.70 Gly (700 Mly)',
    lightTimeLabel: '700 Myr',
    diameterLabel: '0.33 Gly (330 Mly)',
    massOrRedshift: '~60 galaxies total',
    accentHex: '#64748b',
    pos: { x: -46, y: 28, z: -34 },
    visualRadius: 14.0,
    kind: 'void',
    summary:
      'One of the largest known spherical under-densities in the cosmic web: roughly 330 million light-years wide yet containing only about 60 observed galaxies.',
    highlights: ['If the Milky Way sat at its center, no other galaxy would be spotted until the 1960s'],
  },
  {
    id: 'uni-sloan-wall',
    name: 'Sloan Great Wall',
    shortLabel: 'Sloan Great Wall',
    tier: 'universe',
    classification: 'Giant Galaxy Filament',
    distanceLabel: '1.18 Gly',
    lightTimeLabel: '1.18 Gyr',
    diameterLabel: '1.37 Gly length',
    massOrRedshift: 'z ≈ 0.073',
    accentHex: '#fbbf24',
    pos: { x: 76, y: 18, z: -48 },
    visualRadius: 16.0,
    kind: 'filament',
    summary:
      'A sweeping cosmic filament composed of dozens of galaxy superclusters discovered by the Sloan Digital Sky Survey.',
    highlights: ['Nearly 3× longer than the CfA2 Great Wall'],
  },
  {
    id: 'uni-huge-lqg',
    name: 'Huge-LQG (U1.27)',
    shortLabel: 'Huge-LQG',
    tier: 'universe',
    classification: 'Large Quasar Group (73 quasars)',
    distanceLabel: '9.0 Gly (light-travel)',
    lightTimeLabel: '9.0 Gyr',
    diameterLabel: '4.0 Gly span',
    massOrRedshift: 'z ≈ 1.27',
    accentHex: '#c084fc',
    pos: { x: -135, y: 65, z: 112 },
    visualRadius: 18.0,
    kind: 'filament',
    summary:
      'An immense association of 73 active supermassive quasars spanning roughly 4 billion light-years across the early universe.',
    highlights: ['Estimated combined mass ~6.1 × 10¹⁸ M☉'],
  },
  {
    id: 'uni-hercules-wall',
    name: 'Hercules–Corona Borealis Great Wall',
    shortLabel: 'Hercules–CrB Wall',
    tier: 'universe',
    classification: 'Largest Known Cosmic Structure',
    distanceLabel: '10.0 Gly (light-travel)',
    lightTimeLabel: '10.0 Gyr',
    diameterLabel: '~10 Gly span',
    massOrRedshift: 'z ≈ 1.6 – 2.1',
    accentHex: '#f472b6',
    pos: { x: 168, y: -52, z: 145 },
    visualRadius: 22.0,
    kind: 'filament',
    summary:
      'Mapped via an extraordinary clustering of gamma-ray bursts, this vast cosmic superstructure stretches roughly 10 billion light-years across—over 10% of the observable universe.',
    highlights: ['Light observed today left when the universe was ~3.8 billion years old'],
  },
  {
    id: 'uni-cmb-horizon',
    name: 'Cosmic Microwave Background Horizon',
    shortLabel: 'CMB Horizon · 93 Gly',
    tier: 'universe',
    classification: 'Surface of Last Scattering',
    distanceLabel: '46.5 Gly comoving radius',
    lightTimeLabel: '13.8 Gyr',
    diameterLabel: '93.0 Gly diameter',
    massOrRedshift: 'z ≈ 1089 · 2.725 K',
    accentHex: '#38bdf8',
    pos: { x: 0, y: 0, z: -387.5 },
    visualRadius: 26.0,
    kind: 'horizon',
    summary:
      'The luminous relic afterglow released 380,000 years after the Big Bang when the universe cooled enough for photons to travel freely. Cosmic expansion has stretched that sphere to 93 billion light-years across.',
    highlights: [
      'Tiny temperature ripples (~10⁻⁵ K) seeded every galaxy and filament inside',
      'Marks the observational horizon of electromagnetic astronomy',
    ],
  },
];

export const EXTRAGALACTIC_BY_ID: Record<string, ExtragalacticEntry> = Object.fromEntries(
  EXTRAGALACTIC_CATALOG.map((e) => [e.id, e])
);

export const UNIVERSE_CMB_RADIUS_UNITS = 387.5; // 387.5 * 0.12 = 46.5 Gly radius (93 Gly diameter)

export type CosmicLadderMode =
  | 'solar'
  | 'neighborhood'
  | 'milkyway'
  | 'localgroup'
  | 'supercluster'
  | 'universe';

export interface CosmicCheckpoint {
  id: string;
  label: string;
  u: number;
  viewMode: CosmicLadderMode;
  distUnits: number;
  focusEarth?: boolean;
}

/** 7 inside-out milestones matching the continuous logarithmic slider (u in [0, 1]). */
export const COSMIC_CHECKPOINTS: CosmicCheckpoint[] = [
  { id: 'earth', label: 'Earth', u: 0.0, viewMode: 'solar', distUnits: 3.6, focusEarth: true },
  { id: 'solar', label: 'Solar', u: 0.14, viewMode: 'solar', distUnits: 92 },
  { id: 'neighborhood', label: 'Stars', u: 0.34, viewMode: 'neighborhood', distUnits: 24 },
  { id: 'milkyway', label: 'Milky Way', u: 0.54, viewMode: 'milkyway', distUnits: 165 },
  { id: 'localgroup', label: 'Local Group', u: 0.70, viewMode: 'localgroup', distUnits: 95 },
  { id: 'supercluster', label: 'Laniakea', u: 0.85, viewMode: 'supercluster', distUnits: 155 },
  { id: 'universe', label: 'Universe', u: 1.0, viewMode: 'universe', distUnits: 520 },
];

interface LadderSegment {
  mode: CosmicLadderMode;
  uMin: number;
  uMax: number;
  dMin: number;
  dMax: number;
  tierTitle: string;
}

export const COSMIC_LADDER_SEGMENTS: LadderSegment[] = [
  { mode: 'solar', uMin: 0.0, uMax: 0.24, dMin: 3.4, dMax: 760, tierTitle: 'Solar System' },
  { mode: 'neighborhood', uMin: 0.24, uMax: 0.44, dMin: 1.52, dMax: 2250, tierTitle: 'Stellar Neighborhood' },
  { mode: 'milkyway', uMin: 0.44, uMax: 0.61, dMin: 24, dMax: 620, tierTitle: 'Milky Way Galaxy' },
  { mode: 'localgroup', uMin: 0.61, uMax: 0.76, dMin: 11.5, dMax: 330, tierTitle: 'Local Group' },
  { mode: 'supercluster', uMin: 0.76, uMax: 0.90, dMin: 13.5, dMax: 390, tierTitle: 'Laniakea Supercluster' },
  { mode: 'universe', uMin: 0.90, uMax: 1.0, dMin: 18, dMax: 560, tierTitle: 'Observable Universe' },
];

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

export function cameraToCosmicLogU(mode: string, distUnits: number): number {
  const seg = COSMIC_LADDER_SEGMENTS.find((s) => s.mode === mode);
  if (!seg) return 0.54;
  const safeD = Math.max(seg.dMin, Math.min(seg.dMax, Number.isFinite(distUnits) ? distUnits : seg.dMin));
  const t = Math.log(safeD / seg.dMin) / Math.log(seg.dMax / seg.dMin);
  return clamp01(seg.uMin + clamp01(t) * (seg.uMax - seg.uMin));
}

export function cosmicLogUToTarget(uRaw: number): {
  mode: CosmicLadderMode;
  distUnits: number;
  tierTitle: string;
} {
  const u = clamp01(uRaw);
  for (let i = 0; i < COSMIC_LADDER_SEGMENTS.length; i++) {
    const seg = COSMIC_LADDER_SEGMENTS[i];
    if (u <= seg.uMax || i === COSMIC_LADDER_SEGMENTS.length - 1) {
      const localT = clamp01((u - seg.uMin) / (seg.uMax - seg.uMin));
      const distUnits = seg.dMin * Math.pow(seg.dMax / seg.dMin, localT);
      return { mode: seg.mode, distUnits, tierTitle: seg.tierTitle };
    }
  }
  return { mode: 'solar', distUnits: 92, tierTitle: 'Solar System' };
}

export function formatCosmicReadout(
  mode: string,
  distUnits: number,
  selectedId?: string | null
): { distanceText: string; lightTimeText: string; tierText: string } {
  const d = Math.max(0.01, Number.isFinite(distUnits) ? distUnits : 1);
  if (mode === 'solar') {
    if (selectedId === 'earth' && d < 12) {
      const km = Math.round(d * 18_500);
      return {
        distanceText: `${km.toLocaleString()} km`,
        lightTimeText: `${(km / 299_792).toFixed(2)} light-sec`,
        tierText: 'Earth & Inner Orbit',
      };
    }
    if (d < 218) {
      const au = Math.max(0.05, Math.pow(d / 20.5, 1.55));
      const lightMin = au * 8.317;
      return {
        distanceText: au < 10 ? `${au.toFixed(2)} AU` : `${au.toFixed(1)} AU`,
        lightTimeText:
          lightMin < 120
            ? `${lightMin.toFixed(1)} light-min`
            : `${(lightMin / 60).toFixed(1)} light-hr`,
        tierText: d < 140 ? 'Solar System' : 'Outer Kuiper Belt',
      };
    }
    const ly = d / 500;
    return {
      distanceText: ly < 0.8 ? `${Math.round(ly * 63_241).toLocaleString()} AU` : `${ly.toFixed(2)} ly`,
      lightTimeText: `${(ly * 365.25).toFixed(0)} light-days`,
      tierText: d < 355 ? 'Heliosphere' : 'Interstellar Bridge',
    };
  }
  if (mode === 'neighborhood') {
    return {
      distanceText: d < 10 ? `${d.toFixed(2)} ly` : `${Math.round(d).toLocaleString()} ly`,
      lightTimeText: d < 10 ? `${d.toFixed(2)} yr` : `${Math.round(d).toLocaleString()} yr`,
      tierText: d < 40 ? 'Local Solar Neighborhood' : 'Orion Spur Region',
    };
  }
  if (mode === 'milkyway') {
    const kly = d * 0.56; // 165u ~ 92 kly, 620u ~ 347 kly
    return {
      distanceText: `${Math.round(kly).toLocaleString()} kly`,
      lightTimeText: `${Math.round(kly).toLocaleString()} kyr`,
      tierText: 'Milky Way Galaxy',
    };
  }
  if (mode === 'localgroup') {
    const mly = d * 0.05;
    return {
      distanceText: mly < 1 ? `${Math.round(mly * 1000)} kly` : `${mly.toFixed(2)} Mly`,
      lightTimeText: mly < 1 ? `${Math.round(mly * 1000)} kyr` : `${mly.toFixed(2)} Myr`,
      tierText: 'Local Group',
    };
  }
  if (mode === 'supercluster') {
    const mly = d * 2.0;
    return {
      distanceText: mly < 1000 ? `${Math.round(mly).toLocaleString()} Mly` : `${(mly / 1000).toFixed(2)} Gly`,
      lightTimeText: mly < 1000 ? `${Math.round(mly).toLocaleString()} Myr` : `${(mly / 1000).toFixed(2)} Gyr`,
      tierText: mly < 140 ? 'Virgo Supercluster' : 'Laniakea Supercluster',
    };
  }
  if (mode === 'universe') {
    const gly = d * 0.12;
    return {
      distanceText: `${gly.toFixed(1)} Gly`,
      lightTimeText: gly > 40 ? '13.8 Gyr horizon' : `${Math.min(13.8, gly * 0.36).toFixed(1)} Gyr`,
      tierText: gly > 38 ? 'Observable Universe · 93 Gly' : 'Cosmic Web',
    };
  }
  return {
    distanceText: `${d.toFixed(1)} units`,
    lightTimeText: 'Deep Space',
    tierText: 'Exotic Stage',
  };
}
