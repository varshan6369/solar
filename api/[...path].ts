import type { IncomingMessage, ServerResponse } from 'node:http';

const USER_AGENT = 'Helios-3D-Astronomy-Explorer/1.0 (https://solarsystem.nasa.gov)';
const AU_KM = 149_597_870.7;
const SECONDS_PER_DAY = 86_400;
const NASA_MEDIA_HOSTS = ['images-assets.nasa.gov'] as const;

function getNasaKey(): string {
  const k = (process.env.NASA_API_KEY || '').trim();
  return k.length > 0 ? k : 'DEMO_KEY';
}

function isSafeHttpsUrl(raw: unknown, allowedHosts: readonly string[]): string | null {
  if (typeof raw !== 'string') return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:') return null;
    const host = parsed.hostname.toLowerCase();
    return allowedHosts.some((h) => host === h || host.endsWith(`.${h}`)) ? parsed.toString() : null;
  } catch {
    return null;
  }
}

async function fetchJson(url: string, timeoutMs = 8000): Promise<{ ok: boolean; status: number; data: unknown }> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
      signal: ctrl.signal,
    });
    const text = await res.text();
    let data: unknown = null;
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
    return { ok: res.ok, status: res.status, data };
  } finally {
    clearTimeout(timer);
  }
}

function sendJson(res: ServerResponse, status: number, body: unknown, maxAgeSec = 900): void {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', `public, s-maxage=${maxAgeSec}, stale-while-revalidate=${maxAgeSec * 4}`);
  res.end(JSON.stringify(body));
}

const HORIZONS_ALLOW: Record<
  string,
  { command: string; name: string; center: string; historicalEndIso?: string }
> = {
  voyager1: { command: '-31', name: 'Voyager 1', center: '500@10' },
  jwst: { command: '-170', name: 'James Webb Space Telescope', center: '500@10' },
  juno: { command: '-61', name: 'Juno Orbiter', center: '500@10' },
  parker: { command: '-96', name: 'Parker Solar Probe', center: '500@10' },
  hubble: { command: '-48', name: 'Hubble Space Telescope', center: '500@399' },
  iss: { command: '-125544', name: 'International Space Station', center: '500@399' },
  cassini: {
    command: '-82',
    name: 'Cassini Orbiter (Grand Finale)',
    center: '500@10',
    historicalEndIso: '2017-09-14T12:00',
  },
};

function parseHorizons(resultText: string) {
  const s = resultText.indexOf('$$SOE');
  const e = resultText.indexOf('$$EOE');
  if (s < 0 || e <= s) return null;
  const line = resultText
    .slice(s + 5, e)
    .split(/\r?\n/)
    .map((l) => l.trim())
    .find((l) => l.length > 0);
  if (!line) return null;
  const c = line.split(',').map((v) => v.trim());
  if (c.length < 8) return null;
  const [xAU, yAU, zAU, vx, vy, vz] = c.slice(2, 8).map(Number);
  if (![xAU, yAU, zAU, vx, vy, vz].every(Number.isFinite)) return null;
  const distanceAU = Math.hypot(xAU, yAU, zAU);
  return {
    epochUtc: c[1] || '',
    xAU,
    yAU,
    zAU,
    vxAuDay: vx,
    vyAuDay: vy,
    vzAuDay: vz,
    distanceAU,
    distanceKm: distanceAU * AU_KM,
    speedKmS: (Math.hypot(vx, vy, vz) * AU_KM) / SECONDS_PER_DAY,
    trailSamplesAu: [] as [number, number, number][],
  };
}

// Per-IP sliding-window rate limiter for serverless protection (best-effort per instance)
const ipHits = new Map<string, { count: number; resetAt: number }>();
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX = 90;

function checkRateLimit(req: IncomingMessage): { allowed: boolean; retryAfterSec: number } {
  const fwd = req.headers['x-forwarded-for'];
  const ip =
    (typeof fwd === 'string' ? fwd.split(',')[0]?.trim() : Array.isArray(fwd) ? fwd[0]?.trim() : '') ||
    req.socket?.remoteAddress ||
    'unknown';
  const now = Date.now();
  const entry = ipHits.get(ip);
  if (!entry || now >= entry.resetAt) {
    if (ipHits.size > 2000) ipHits.clear();
    ipHits.set(ip, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
    return { allowed: true, retryAfterSec: 0 };
  }
  entry.count += 1;
  if (entry.count > RATE_LIMIT_MAX) {
    return { allowed: false, retryAfterSec: Math.max(1, Math.ceil((entry.resetAt - now) / 1000)) };
  }
  return { allowed: true, retryAfterSec: 0 };
}

/** Quotes large >=16-digit bare JSON integers before JSON.parse so 64-bit Gaia source_id values are never truncated. */
function parseJsonPreservingBigInts(raw: string): unknown {
  const safe = raw.replace(/([\[,:\s])(-?\d{16,})(?=[,\s\]}])/g, '$1"$2"');
  return JSON.parse(safe);
}

const TREK_ALLOWLIST: Record<
  string,
  { body: 'Moon' | 'Mars' | 'Mercury' | 'Ceres' | 'Vesta'; layer: string; ext: 'jpg' | 'png'; maxZoom: number; mime: string }
> = {
  'moon-albedo': { body: 'Moon', layer: 'LRO_WAC_Mosaic_Global_303ppd_v02', ext: 'jpg', maxZoom: 6, mime: 'image/jpeg' },
  'moon-relief': { body: 'Moon', layer: 'LRO_LOLA_ClrShade_Global_128ppd_v04', ext: 'jpg', maxZoom: 5, mime: 'image/jpeg' },
  'mars-albedo': { body: 'Mars', layer: 'Mars_Viking_MDIM21_ClrMosaic_global_232m', ext: 'jpg', maxZoom: 6, mime: 'image/jpeg' },
  'mars-relief': { body: 'Mars', layer: 'Mars_MGS_MOLA_ClrShade_merge_global_463m', ext: 'jpg', maxZoom: 6, mime: 'image/jpeg' },
  'mercury-color': { body: 'Mercury', layer: 'Mercury_MESSENGER_MDIS_Basemap_EnhancedColor_Mosaic_Global_665m', ext: 'jpg', maxZoom: 5, mime: 'image/jpeg' },
  'mercury-bdr': { body: 'Mercury', layer: 'Mercury_MESSENGER_MDIS_Basemap_BDR_Mosaic_Global_166m', ext: 'jpg', maxZoom: 6, mime: 'image/jpeg' },
  'ceres-relief': { body: 'Ceres', layer: 'Ceres_Dawn_FC_HAMO_ClrShade_DLR_Global_60ppd_Oct2016', ext: 'jpg', maxZoom: 5, mime: 'image/jpeg' },
  'vesta-albedo': { body: 'Vesta', layer: 'Vesta_Dawn_FC_HAMO_Mosaic_Global_74ppd', ext: 'jpg', maxZoom: 5, mime: 'image/jpeg' },
};

const FALLBACK_EXOPLANETS = [
  { name: 'Proxima Cen b', hostStar: 'Proxima Cen', distanceLy: 4.2465, radiusEarth: 1.07, massEarth: 1.07, orbitalPeriodDays: 11.186, semiMajorAxisAu: 0.04856, eqTempK: 234, insolationFlux: 0.65, starTempK: 3042, starRadiusSolar: 0.141, spectralType: 'M5.5V', discoveryYear: 2016, discoveryMethod: 'Radial Velocity', discoveryFacility: 'La Silla Observatory' },
  { name: 'TRAPPIST-1 e', hostStar: 'TRAPPIST-1', distanceLy: 40.66, radiusEarth: 0.92, massEarth: 0.692, orbitalPeriodDays: 6.101, semiMajorAxisAu: 0.02925, eqTempK: 251, insolationFlux: 0.646, starTempK: 2566, starRadiusSolar: 0.119, spectralType: 'M8V', discoveryYear: 2017, discoveryMethod: 'Transit', discoveryFacility: 'Spitzer / TRAPPIST' },
  { name: 'Kepler-186 f', hostStar: 'Kepler-186', distanceLy: 582, radiusEarth: 1.17, massEarth: 1.44, orbitalPeriodDays: 129.944, semiMajorAxisAu: 0.432, eqTempK: 188, insolationFlux: 0.29, starTempK: 3755, starRadiusSolar: 0.52, spectralType: 'M1V', discoveryYear: 2014, discoveryMethod: 'Transit', discoveryFacility: 'Kepler' },
  { name: 'K2-18 b', hostStar: 'K2-18', distanceLy: 124, radiusEarth: 2.61, massEarth: 8.63, orbitalPeriodDays: 32.94, semiMajorAxisAu: 0.1429, eqTempK: 255, insolationFlux: 0.94, starTempK: 3457, starRadiusSolar: 0.44, spectralType: 'M2.8V', discoveryYear: 2015, discoveryMethod: 'Transit', discoveryFacility: 'K2' },
  { name: '55 Cnc e', hostStar: '55 Cnc', distanceLy: 41, radiusEarth: 1.875, massEarth: 7.99, orbitalPeriodDays: 0.7365, semiMajorAxisAu: 0.01544, eqTempK: 1958, insolationFlux: 2450, starTempK: 5196, starRadiusSolar: 0.94, spectralType: 'G8V', discoveryYear: 2004, discoveryMethod: 'Radial Velocity', discoveryFacility: 'McDonald Observatory' },
  { name: 'TOI-700 d', hostStar: 'TOI-700', distanceLy: 101.4, radiusEarth: 1.073, massEarth: 1.25, orbitalPeriodDays: 37.424, semiMajorAxisAu: 0.1633, eqTempK: 269, insolationFlux: 0.87, starTempK: 3480, starRadiusSolar: 0.42, spectralType: 'M2V', discoveryYear: 2020, discoveryMethod: 'Transit', discoveryFacility: 'TESS' },
];

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const rl = checkRateLimit(req);
  if (!rl.allowed) {
    res.setHeader('Retry-After', String(rl.retryAfterSec));
    sendJson(res, 429, { error: 'Rate limit exceeded. Please retry shortly.' }, 1);
    return;
  }

  const url = new URL(req.url || '/', `https://${req.headers.host || 'localhost'}`);
  const rewrittenPath = url.searchParams.get('__path');
  const rawPathname =
    rewrittenPath !== null && (url.pathname === '/api' || url.pathname === '/api/' || url.pathname === '/api/index')
      ? `/api/${rewrittenPath.replace(/^\/+/, '')}`
      : url.pathname;
  const pathname = rawPathname.replace(/\/+$/, '');

  if (pathname === '/api/nasa/apod') {
    try {
      const { ok, data } = await fetchJson(
        `https://api.nasa.gov/planetary/apod?api_key=${encodeURIComponent(getNasaKey())}&thumbs=true`
      );
      if (ok && data && typeof data === 'object') {
        const d = data as Record<string, unknown>;
        const hosts = ['apod.nasa.gov', 'nasa.gov', 'img.youtube.com', 'i.vimeocdn.com'];
        const imageUrl =
          d.media_type === 'image' ? isSafeHttpsUrl(d.url, hosts) : isSafeHttpsUrl(d.thumbnail_url, hosts);
        sendJson(
          res,
          200,
          {
            source: 'live',
            fetchedAt: new Date().toISOString(),
            apod: {
              date: String(d.date || ''),
              title: String(d.title || 'Astronomy Picture of the Day'),
              explanation: String(d.explanation || ''),
              mediaType: String(d.media_type || 'image'),
              imageUrl,
              copyright: typeof d.copyright === 'string' ? d.copyright.trim() : 'Public Domain / NASA',
            },
          },
          3600
        );
        return;
      }
    } catch {
      // fall through
    }
    sendJson(res, 200, {
      source: 'offline',
      fetchedAt: new Date().toISOString(),
      message: 'NASA APOD rate-limited or unreachable — showing verified NASA SDO photosphere reference.',
      apod: {
        date: 'Reference Archive',
        title: 'Solar Photosphere Granulation & Active Regions (NASA SDO)',
        explanation:
          'High-resolution equirectangular observation of the Sun’s convective photosphere captured by NASA’s Solar Dynamics Observatory.',
        mediaType: 'image',
        imageUrl: '/textures/sun.jpg',
        copyright: 'Public Domain / NASA SDO',
      },
    }, 300);
    return;
  }

  if (pathname === '/api/nasa/neos') {
    const today = new Date().toISOString().slice(0, 10);
    const fallback = [
      { id: '2099942', name: '99942 Apophis', hazardous: true, diameterMinM: 310, diameterMaxM: 370, missLunar: 0.08, missKm: 31600, velocityKmS: 7.42, approachTime: '2029-Apr-13 21:46 UTC (Ref)' },
      { id: '2101955', name: '101955 Bennu', hazardous: true, diameterMinM: 460, diameterMaxM: 510, missLunar: 1.95, missKm: 749600, velocityKmS: 5.99, approachTime: 'OSIRIS-REx Target (Ref)' },
      { id: '2065803', name: '65803 Didymos', hazardous: true, diameterMinM: 740, diameterMaxM: 820, missLunar: 15.3, missKm: 5881000, velocityKmS: 6.14, approachTime: 'DART Target System (Ref)' },
    ];
    try {
      const { ok, data } = await fetchJson(
        `https://api.nasa.gov/neo/rest/v1/feed?start_date=${today}&end_date=${today}&api_key=${encodeURIComponent(getNasaKey())}`
      );
      if (ok && data && typeof data === 'object') {
        const rawMap = (data as { near_earth_objects?: Record<string, unknown[]> }).near_earth_objects || {};
        const list = Array.isArray(rawMap[today]) ? rawMap[today] : Object.values(rawMap)[0] || [];
        const neos = list.slice(0, 20).map((item) => {
          const obj = item as Record<string, unknown>;
          const est = (obj.estimated_diameter as { meters?: { estimated_diameter_min?: number; estimated_diameter_max?: number } })?.meters;
          const first = (Array.isArray(obj.close_approach_data) ? obj.close_approach_data[0] : {}) as Record<string, unknown>;
          const miss = (first.miss_distance as { lunar?: string; kilometers?: string }) || {};
          const vel = (first.relative_velocity as { kilometers_per_second?: string }) || {};
          return {
            id: String(obj.id || ''),
            name: String(obj.name || 'Unnamed NEO').replace(/[()]/g, '').trim(),
            hazardous: Boolean(obj.is_potentially_hazardous_asteroid),
            diameterMinM: Math.round(Number(est?.estimated_diameter_min || 0)),
            diameterMaxM: Math.round(Number(est?.estimated_diameter_max || 0)),
            missLunar: Number(Number(miss.lunar || 0).toFixed(2)),
            missKm: Math.round(Number(miss.kilometers || 0)),
            velocityKmS: Number(Number(vel.kilometers_per_second || 0).toFixed(2)),
            approachTime: String(first.close_approach_date_full || today),
          };
        });
        neos.sort((a, b) => a.missLunar - b.missLunar);
        sendJson(res, 200, { source: 'live', date: today, fetchedAt: new Date().toISOString(), neos }, 1800);
        return;
      }
    } catch {
      // fall through
    }
    sendJson(res, 200, { source: 'offline', date: today, fetchedAt: new Date().toISOString(), neos: fallback }, 300);
    return;
  }

  if (pathname === '/api/nasa/epic') {
    try {
      const { ok, data } = await fetchJson('https://epic.gsfc.nasa.gov/api/natural');
      if (ok && Array.isArray(data) && data.length > 0) {
        const latest = data[data.length - 1] as Record<string, unknown>;
        const rawDate = String(latest.date || '');
        const imageName = String(latest.image || '').replace(/[^a-zA-Z0-9_-]/g, '');
        const m = rawDate.match(/^(\d{4})-(\d{2})-(\d{2})/);
        const imageUrl =
          m && imageName
            ? `https://epic.gsfc.nasa.gov/archive/natural/${m[1]}/${m[2]}/${m[3]}/jpg/${imageName}.jpg`
            : null;
        const coords = (latest.centroid_coordinates as { lat?: number; lon?: number }) || {};
        sendJson(
          res,
          200,
          {
            source: 'live',
            fetchedAt: new Date().toISOString(),
            epic: {
              date: rawDate,
              caption: String(latest.caption || 'DSCOVR EPIC Earth observation from Sun–Earth L1'),
              imageUrl,
              lat: Number(Number(coords.lat || 0).toFixed(2)),
              lon: Number(Number(coords.lon || 0).toFixed(2)),
            },
          },
          3600
        );
        return;
      }
    } catch {
      // fall through
    }
    sendJson(res, 200, {
      source: 'offline',
      fetchedAt: new Date().toISOString(),
      epic: {
        date: 'Reference Observation',
        caption: 'NASA Visible Earth / DSCOVR L1 reference sunlit Earth composite.',
        imageUrl: '/textures/earth_daymap.jpg',
        lat: 12.4,
        lon: -42.8,
      },
    }, 300);
    return;
  }

  if (pathname === '/api/nasa/media') {
    const q = (url.searchParams.get('q') || '').replace(/[^\w\s\-+.'"]/g, ' ').trim().slice(0, 100);
    if (!q) {
      sendJson(res, 400, { error: 'Missing search query', items: [] }, 60);
      return;
    }
    const rawType = (url.searchParams.get('type') || 'image').toLowerCase();
    const mediaType = rawType === 'video' ? 'video' : rawType === 'all' ? 'image,video' : 'image';
    const limit = Math.max(1, Math.min(12, Number(url.searchParams.get('limit')) || 4));
    try {
      const qs = new URLSearchParams({ q, media_type: mediaType, page_size: String(limit) });
      const { ok, data } = await fetchJson(`https://images-api.nasa.gov/search?${qs.toString()}`, 8500);
      const list = ok && data && typeof data === 'object'
        ? (data as { collection?: { items?: unknown[] } }).collection?.items ?? []
        : [];
      const items = (Array.isArray(list) ? list : [])
        .map((entry) => {
          const obj = entry as {
            data?: Array<Record<string, string | undefined>>;
            links?: Array<{ href?: string; rel?: string; render?: string }>;
          };
          const meta = obj.data?.[0];
          if (!meta?.nasa_id || !meta?.title) return null;
          const preview =
            obj.links?.find((l) => l.rel === 'preview' && l.href)?.href ??
            obj.links?.find((l) => l.render === 'image' && l.href)?.href ??
            null;
          const thumbUrl = preview
            ? isSafeHttpsUrl(preview.replace(/^http:\/\//i, 'https://'), NASA_MEDIA_HOSTS)
            : null;
          if (!thumbUrl) return null;
          const desc = String(meta.description || '').replace(/<[^>]*>/g, '').trim();
          return {
            nasaId: String(meta.nasa_id),
            title: String(meta.title).trim(),
            description: desc.length > 420 ? `${desc.slice(0, 417)}...` : desc,
            dateCreated: String(meta.date_created || '').slice(0, 10),
            center: String(meta.center || 'NASA'),
            credit: String(meta.secondary_creator || meta.photographer || `NASA / ${meta.center || 'Public Archive'}`),
            mediaType: meta.media_type === 'video' ? 'video' : 'image',
            thumbUrl,
          };
        })
        .filter(Boolean)
        .slice(0, limit);
      sendJson(res, 200, { source: 'live', query: q, fetchedAt: new Date().toISOString(), items }, 21600);
      return;
    } catch {
      sendJson(res, 200, { source: 'offline', query: q, items: [] }, 120);
      return;
    }
  }

  if (pathname === '/api/nasa/video-src') {
    const rawId = (url.searchParams.get('nasaId') || '').trim();
    if (!rawId || rawId.length > 140 || /[\\/?#&]/.test(rawId) || rawId.includes('..')) {
      sendJson(res, 400, { error: 'Invalid nasaId', videoUrl: null }, 60);
      return;
    }
    try {
      const { ok, data } = await fetchJson(`https://images-api.nasa.gov/asset/${encodeURIComponent(rawId)}`, 8500);
      const rawItems = ok && data && typeof data === 'object'
        ? (data as { collection?: { items?: Array<{ href?: string }> } }).collection?.items ?? []
        : [];
      const hrefs = rawItems
        .map((it) => (typeof it?.href === 'string' ? it.href.replace(/^http:\/\//i, 'https://') : ''))
        .filter((h) => h.toLowerCase().endsWith('.mp4'))
        .map((h) => isSafeHttpsUrl(h, NASA_MEDIA_HOSTS))
        .filter((h): h is string => h !== null);
      const videoUrl =
        hrefs.find((h) => /~medium\.mp4$/i.test(h)) ??
        hrefs.find((h) => /~small\.mp4$/i.test(h)) ??
        hrefs.find((h) => /~mobile\.mp4$/i.test(h)) ??
        hrefs[0] ??
        null;
      sendJson(res, 200, { videoUrl }, 43200);
      return;
    } catch {
      sendJson(res, 200, { videoUrl: null }, 120);
      return;
    }
  }

  if (pathname === '/api/jpl/horizons') {
    const missionParam = (url.searchParams.get('mission') || 'voyager1').toLowerCase();
    const targets =
      missionParam === 'all'
        ? Object.keys(HORIZONS_ALLOW)
        : missionParam in HORIZONS_ALLOW
          ? [missionParam]
          : null;
    if (!targets) {
      sendJson(res, 400, { error: 'Unknown mission identifier.' }, 60);
      return;
    }
    const now = new Date();
    const startIso = now.toISOString().slice(0, 16);
    const stopIso = new Date(now.getTime() + 3600_000).toISOString().slice(0, 16);
    const missions: Record<string, unknown> = {};
    let liveCount = 0;
    await Promise.all(
      targets.map(async (id) => {
        const spec = HORIZONS_ALLOW[id];
        const reqStart = spec.historicalEndIso ?? startIso;
        const reqStop = spec.historicalEndIso ? '2017-09-14T18:00' : stopIso;
        const qs = new URLSearchParams({
          format: 'json',
          COMMAND: `'${spec.command}'`,
          EPHEM_TYPE: 'VECTORS',
          CENTER: `'${spec.center}'`,
          START_TIME: `'${reqStart}'`,
          STOP_TIME: `'${reqStop}'`,
          STEP_SIZE: `'1 h'`,
          OUT_UNITS: `'AU-D'`,
          VEC_TABLE: `'2'`,
          CSV_FORMAT: `'YES'`,
        });
        try {
          const { ok, data } = await fetchJson(`https://ssd.jpl.nasa.gov/api/horizons.api?${qs.toString()}`, 7000);
          const txt = ok && data && typeof data === 'object' ? String((data as { result?: string }).result || '') : '';
          const parsed = parseHorizons(txt);
          if (parsed) {
            missions[id] = {
              id,
              name: spec.name,
              source: spec.historicalEndIso ? 'historical' : 'live',
              reference: spec.center === '500@10' ? 'Heliocentric' : 'Geocentric',
              validityNote: spec.historicalEndIso
                ? 'Mission ended 2017-09-15 (Saturn atmospheric entry)'
                : null,
              ...parsed,
            };
            liveCount += 1;
            return;
          }
        } catch {
          // ignore
        }
        missions[id] = { id, name: spec.name, source: 'offline' };
      })
    );
    sendJson(res, 200, { source: liveCount > 0 ? 'live' : 'offline', fetchedAt: now.toISOString(), missions }, 1800);
    return;
  }

  if (pathname === '/api/exoplanets') {
    const q = (url.searchParams.get('q') || '').replace(/[^a-zA-Z0-9\s\-+._]/g, '').trim().slice(0, 60);
    const filter = (url.searchParams.get('filter') || 'all').toLowerCase();
    const limit = Math.max(1, Math.min(120, Number(url.searchParams.get('limit')) || 48));
    try {
      const whereParts = ['pl_rade IS NOT NULL', 'sy_dist IS NOT NULL'];
      if (filter === 'habitable') whereParts.push('pl_eqt BETWEEN 180 AND 320 AND pl_rade <= 2.6');
      else if (filter === 'rocky') whereParts.push('pl_rade <= 1.8');
      else if (filter === 'nearby') whereParts.push('sy_dist <= 31');
      else if (filter === 'hot') whereParts.push('pl_eqt >= 1000');
      if (q) {
        const escaped = q.replace(/'/g, "''");
        whereParts.push(`(UPPER(pl_name) LIKE UPPER('%${escaped}%') OR UPPER(hostname) LIKE UPPER('%${escaped}%'))`);
      }
      const adql = `SELECT TOP ${limit} pl_name, hostname, sy_dist, pl_rade, pl_bmasse, pl_orbper, pl_orbsmax, pl_eqt, pl_insol, st_teff, st_rad, st_spectype, disc_year, discoverymethod, disc_facility FROM pscomppars WHERE ${whereParts.join(' AND ')} ORDER BY sy_dist ASC`;
      const tapUrl = `https://exoplanetarchive.ipac.caltech.edu/TAP/sync?query=${encodeURIComponent(adql)}&format=json`;
      const { ok, data } = await fetchJson(tapUrl, 8500);
      if (ok && Array.isArray(data) && data.length > 0) {
        const planets = data
          .map((r) => {
            const row = r as Record<string, unknown>;
            const name = typeof row.pl_name === 'string' ? row.pl_name.trim() : '';
            const distPc = Number(row.sy_dist);
            if (!name || !Number.isFinite(distPc)) return null;
            return {
              name,
              hostStar: typeof row.hostname === 'string' ? row.hostname : name.split(' ')[0],
              distanceLy: Number((distPc * 3.26156).toFixed(2)),
              radiusEarth: Number.isFinite(Number(row.pl_rade)) ? Number(row.pl_rade) : 1.0,
              massEarth: Number.isFinite(Number(row.pl_bmasse)) ? Number(row.pl_bmasse) : null,
              orbitalPeriodDays: Number.isFinite(Number(row.pl_orbper)) ? Number(row.pl_orbper) : null,
              semiMajorAxisAu: Number.isFinite(Number(row.pl_orbsmax)) ? Number(row.pl_orbsmax) : null,
              eqTempK: Number.isFinite(Number(row.pl_eqt)) ? Math.round(Number(row.pl_eqt)) : null,
              insolationFlux: Number.isFinite(Number(row.pl_insol)) ? Number(row.pl_insol) : null,
              starTempK: Number.isFinite(Number(row.st_teff)) ? Math.round(Number(row.st_teff)) : 5200,
              starRadiusSolar: Number.isFinite(Number(row.st_rad)) ? Number(row.st_rad) : 0.8,
              spectralType: typeof row.st_spectype === 'string' && row.st_spectype ? row.st_spectype : 'K/M',
              discoveryYear: Number.isFinite(Number(row.disc_year)) ? Number(row.disc_year) : 2020,
              discoveryMethod: typeof row.discoverymethod === 'string' ? row.discoverymethod : 'Transit',
              discoveryFacility: typeof row.disc_facility === 'string' ? row.disc_facility : 'NASA Archive',
            };
          })
          .filter(Boolean);
        sendJson(res, 200, { source: 'live', planets }, 21600);
        return;
      }
    } catch {
      // fall through to verified subset
    }
    const qLower = q.toLowerCase();
    const filtered = FALLBACK_EXOPLANETS.filter((p) => {
      if (qLower && !p.name.toLowerCase().includes(qLower) && !p.hostStar.toLowerCase().includes(qLower)) return false;
      if (filter === 'habitable') return p.eqTempK >= 180 && p.eqTempK <= 320 && p.radiusEarth <= 2.6;
      if (filter === 'rocky') return p.radiusEarth <= 1.8;
      if (filter === 'nearby') return p.distanceLy <= 100;
      if (filter === 'hot') return p.eqTempK >= 1000;
      return true;
    }).slice(0, limit);
    sendJson(res, 200, { source: 'fallback', planets: filtered }, 900);
    return;
  }

  if (pathname === '/api/gaia/cone') {
    const raRaw = Number(url.searchParams.get('ra'));
    const decRaw = Number(url.searchParams.get('dec'));
    if (!Number.isFinite(raRaw) || !Number.isFinite(decRaw)) {
      sendJson(res, 400, { error: 'Invalid numeric ra/dec parameters.' }, 60);
      return;
    }
    const ra = ((raRaw % 360) + 360) % 360;
    const dec = Math.max(-90, Math.min(90, decRaw));
    const radius = Math.max(0.25, Math.min(12, Number(url.searchParams.get('radius')) || 4));
    const maxMag = Math.max(4, Math.min(15.5, Number(url.searchParams.get('maxMag')) || 11.5));
    const limit = Math.max(1, Math.min(1500, Math.round(Number(url.searchParams.get('limit')) || 450)));
    const adql = [
      `SELECT TOP ${limit}`,
      `source_id, ra, dec, parallax, parallax_over_error, pmra, pmdec, radial_velocity, phot_g_mean_mag, bp_rp`,
      `FROM gaiadr3.gaia_source`,
      `WHERE 1 = CONTAINS(POINT('ICRS', ra, dec), CIRCLE('ICRS', ${ra.toFixed(4)}, ${dec.toFixed(4)}, ${radius.toFixed(3)}))`,
      `AND phot_g_mean_mag <= ${maxMag.toFixed(2)}`,
      `AND parallax IS NOT NULL AND parallax > 0.05 AND parallax_over_error > 10`,
      `ORDER BY phot_g_mean_mag ASC`,
    ].join(' ');
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 9000);
      const body = new URLSearchParams({ REQUEST: 'doQuery', LANG: 'ADQL', FORMAT: 'json', PHASE: 'RUN', QUERY: adql });
      const upstream = await fetch('https://gea.esac.esa.int/tap-server/tap/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': USER_AGENT },
        body: body.toString(),
        signal: ctrl.signal,
      });
      clearTimeout(timer);
      if (upstream.ok) {
        const rawText = await upstream.text();
        const json = parseJsonPreservingBigInts(rawText) as {
          metadata?: Array<{ name: string }>;
          data?: Array<Array<string | number | null>>;
        };
        const cols = (json.metadata ?? []).map((m) => m.name);
        const rows = (json.data ?? []).map((arr) => {
          const obj: Record<string, string | number | null> = {};
          for (let i = 0; i < cols.length; i++) obj[cols[i]] = arr[i] ?? null;
          return obj;
        });
        sendJson(res, 200, { source: 'live', epoch: 'J2016.0', catalog: 'gaiadr3', syncCap: 2000, count: rows.length, stars: rows }, 3600);
        return;
      }
    } catch {
      // fall through cleanly
    }
    sendJson(res, 200, { source: 'offline', epoch: 'J2016.0', catalog: 'gaiadr3', count: 0, stars: [] }, 60);
    return;
  }

  const trekMatch = pathname.match(/^\/api\/trek\/tile\/([a-z0-9-]+)\/(\d+)\/(\d+)\/(\d+)$/);
  if (trekMatch) {
    const [, layerId, zStr, rStr, cStr] = trekMatch;
    const spec = TREK_ALLOWLIST[layerId];
    if (!spec) {
      sendJson(res, 400, { error: 'Unknown NASA Trek layer.' }, 60);
      return;
    }
    const z = Number(zStr);
    const row = Number(rStr);
    const col = Number(cStr);
    const rows = z >= 0 && z <= spec.maxZoom ? 1 << z : 0;
    if (z < 0 || z > spec.maxZoom || row < 0 || row >= rows || col < 0 || col >= rows * 2) {
      sendJson(res, 400, { error: 'Invalid WMTS tile coordinates.' }, 60);
      return;
    }
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 8000);
      const upstream = await fetch(
        `https://trek.nasa.gov/tiles/${spec.body}/EQ/${spec.layer}/1.0.0/default/default028mm/${z}/${row}/${col}.${spec.ext}`,
        { headers: { 'User-Agent': USER_AGENT }, signal: ctrl.signal }
      );
      clearTimeout(timer);
      if (upstream.status === 404) {
        // Per NASA Trek WMTS docs, 404 indicates no coverage for this region, not a server fault
        res.statusCode = 404;
        res.setHeader('X-Trek-Status', 'no-coverage');
        res.end();
        return;
      }
      if (!upstream.ok) {
        res.statusCode = 502;
        res.end();
        return;
      }
      const buf = Buffer.from(await upstream.arrayBuffer());
      res.statusCode = 200;
      res.setHeader('Content-Type', spec.mime);
      res.setHeader('Cache-Control', 'public, s-maxage=86400, max-age=86400');
      res.end(buf);
      return;
    } catch {
      res.statusCode = 504;
      res.end();
      return;
    }
  }

  sendJson(res, 404, { error: 'API route not found.' }, 60);
}
