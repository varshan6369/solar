import express from 'express';
import http from 'node:http';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer, WebSocket } from 'ws';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';
const USER_AGENT = 'Helios-3D-Astronomy-Explorer/1.0 (https://solarsystem.nasa.gov)';
const AU_KM = 149_597_870.7;
const SECONDS_PER_DAY = 86_400;

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

const cache = new Map<string, CacheEntry<unknown>>();
const REFRESH_COOLDOWN_MS = 30_000;
const lastRefreshByKey = new Map<string, number>();

function getCached<T>(key: string, allowBypass: boolean): T | null {
  const entry = cache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) return null;
  if (allowBypass) {
    const last = lastRefreshByKey.get(key) ?? 0;
    if (Date.now() - last >= REFRESH_COOLDOWN_MS) {
      lastRefreshByKey.set(key, Date.now());
      return null;
    }
  }
  return entry.value as T;
}

function setCached<T>(key: string, value: T, ttlMs: number): void {
  cache.set(key, { value, expiresAt: Date.now() + ttlMs });
}

function getNasaApiKey(): string {
  const envKey = (process.env.NASA_API_KEY || '').trim();
  return envKey.length > 0 ? envKey : 'DEMO_KEY';
}

function isSafeHttpsUrl(raw: unknown, allowedHosts: readonly string[]): string | null {
  if (typeof raw !== 'string') return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:') return null;
    const host = parsed.hostname.toLowerCase();
    const ok = allowedHosts.some((h) => host === h || host.endsWith(`.${h}`));
    return ok ? parsed.toString() : null;
  } catch {
    return null;
  }
}

async function fetchJsonWithTimeout(url: string, timeoutMs = 8000): Promise<{ ok: boolean; status: number; data: unknown }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
      signal: controller.signal,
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

const HORIZONS_MISSION_ALLOWLIST: Record<
  string,
  { command: string; name: string; center: string; endIso?: string; note?: string; arcDays: number; arcStep: string }
> = {
  voyager1: { command: '-31', name: 'Voyager 1', center: '500@10', arcDays: 3650, arcStep: '180 d' },
  jwst: { command: '-170', name: 'James Webb Space Telescope', center: '500@10', arcDays: 180, arcStep: '10 d' },
  juno: { command: '-61', name: 'Juno Orbiter', center: '500@10', arcDays: 360, arcStep: '20 d' },
  parker: { command: '-96', name: 'Parker Solar Probe', center: '500@10', arcDays: 90, arcStep: '5 d' },
  hubble: { command: '-48', name: 'Hubble Space Telescope', center: '500@399', arcDays: 1, arcStep: '1 h' },
  iss: { command: '-125544', name: 'International Space Station', center: '500@399', arcDays: 1, arcStep: '1 h' },
  cassini: {
    command: '-82',
    name: 'Cassini–Huygens',
    center: '500@10',
    endIso: '2017-09-14T12:00',
    note: 'Historical final orbit (Grand Finale ended 2017-09-15)',
    arcDays: 180,
    arcStep: '10 d',
  },
};

function parseHorizonsVectors(resultText: string): {
  xAU: number;
  yAU: number;
  zAU: number;
  vxAuDay: number;
  vyAuDay: number;
  vzAuDay: number;
  distanceAU: number;
  distanceKm: number;
  speedKmS: number;
  epochUtc: string;
  trailSamplesAu: [number, number, number][];
} | null {
  const startIdx = resultText.indexOf('$$SOE');
  const endIdx = resultText.indexOf('$$EOE');
  if (startIdx < 0 || endIdx <= startIdx) return null;
  const block = resultText.slice(startIdx + 5, endIdx).trim();
  const lines = block
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
  if (lines.length === 0) return null;

  const trailSamplesAu: [number, number, number][] = [];
  let primary: {
    epochUtc: string;
    xAU: number;
    yAU: number;
    zAU: number;
    vxAuDay: number;
    vyAuDay: number;
    vzAuDay: number;
  } | null = null;

  for (const line of lines) {
    const cols = line.split(',').map((c) => c.trim());
    if (cols.length < 8) continue;
    const xAU = Number(cols[2]);
    const yAU = Number(cols[3]);
    const zAU = Number(cols[4]);
    const vxAuDay = Number(cols[5]);
    const vyAuDay = Number(cols[6]);
    const vzAuDay = Number(cols[7]);
    if (![xAU, yAU, zAU, vxAuDay, vyAuDay, vzAuDay].every(Number.isFinite)) continue;
    trailSamplesAu.push([xAU, yAU, zAU]);
    if (!primary) {
      primary = { epochUtc: cols[1] || '', xAU, yAU, zAU, vxAuDay, vyAuDay, vzAuDay };
    }
  }
  if (!primary) return null;
  const distanceAU = Math.hypot(primary.xAU, primary.yAU, primary.zAU);
  const speedAuDay = Math.hypot(primary.vxAuDay, primary.vyAuDay, primary.vzAuDay);
  return {
    ...primary,
    distanceAU,
    distanceKm: distanceAU * AU_KM,
    speedKmS: (speedAuDay * AU_KM) / SECONDS_PER_DAY,
    trailSamplesAu: trailSamplesAu.slice(0, 28),
  };
}

async function startServer(): Promise<void> {
  const app = express();
  app.disable('x-powered-by');

  // Lightweight per-IP rate limiting & CDN Cache-Control headers on proxy routes (#39, #40)
  const ipWindow = new Map<string, { count: number; resetAt: number }>();
  const RATE_LIMIT_MAX = 120;
  const RATE_LIMIT_WINDOW_MS = 60_000;
  app.use('/api', (req, res, next) => {
    const ip = String(req.ip || req.socket.remoteAddress || 'unknown');
    const now = Date.now();
    const bucket = ipWindow.get(ip);
    if (!bucket || now > bucket.resetAt) {
      ipWindow.set(ip, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
    } else if (bucket.count >= RATE_LIMIT_MAX) {
      res.status(429).json({ error: 'Rate limit exceeded. Please retry shortly.' });
      return;
    } else {
      bucket.count += 1;
    }
    res.setHeader('Cache-Control', 'public, s-maxage=900, stale-while-revalidate=3600');
    next();
  });

  // ── 1. NASA Near-Earth Objects (NeoWs) ────────────────────────────────────
  app.get('/api/nasa/neos', async (req, res) => {
    const bypass = req.query.refresh === '1';
    const today = new Date().toISOString().slice(0, 10);
    const key = `neos:${today}`;
    const hit = getCached(key, bypass);
    if (hit) {
      res.json(hit);
      return;
    }

    const FALLBACK_NEOS = [
      { id: '2099942', name: '99942 Apophis', hazardous: true, diameterMinM: 310, diameterMaxM: 370, missLunar: 0.08, missKm: 31600, velocityKmS: 7.42, approachTime: '2029-Apr-13 21:46 UTC (Ref)' },
      { id: '2101955', name: '101955 Bennu', hazardous: true, diameterMinM: 460, diameterMaxM: 510, missLunar: 1.95, missKm: 749600, velocityKmS: 5.99, approachTime: 'OSIRIS-REx Target (Ref)' },
      { id: '2065803', name: '65803 Didymos', hazardous: true, diameterMinM: 740, diameterMaxM: 820, missLunar: 15.3, missKm: 5881000, velocityKmS: 6.14, approachTime: 'DART Target System (Ref)' },
      { id: '2162173', name: '162173 Ryugu', hazardous: true, diameterMinM: 850, diameterMaxM: 920, missLunar: 24.8, missKm: 9533000, velocityKmS: 4.82, approachTime: 'Hayabusa2 Target (Ref)' },
      { id: '2000433', name: '433 Eros', hazardous: false, diameterMinM: 16400, diameterMaxM: 17200, missLunar: 58.1, missKm: 22334000, velocityKmS: 5.56, approachTime: 'NEAR Shoemaker Target (Ref)' },
    ];

    try {
      const apiKey = encodeURIComponent(getNasaApiKey());
      // Try live feed without hard future-date failure if container clock is ahead
      let feedDate = today;
      let resp = await fetchJsonWithTimeout(
        `https://api.nasa.gov/neo/rest/v1/feed?start_date=${feedDate}&end_date=${feedDate}&api_key=${apiKey}`
      );
      if (!resp.ok && Number(today.slice(0, 4)) > 2025) {
        feedDate = '2025-05-01';
        resp = await fetchJsonWithTimeout(
          `https://api.nasa.gov/neo/rest/v1/feed?start_date=${feedDate}&end_date=${feedDate}&api_key=${apiKey}`
        );
      }
      const { ok, status, data } = resp;
      if (!ok || !data || typeof data !== 'object') {
        res.json({
          source: 'offline',
          date: today,
          fetchedAt: new Date().toISOString(),
          message:
            status === 429
              ? 'NASA DEMO_KEY hourly limit reached — showing verified NASA CNEOS reference catalog.'
              : 'Live NASA NeoWs unreachable in sandbox — showing verified NASA CNEOS reference catalog.',
          neos: FALLBACK_NEOS,
        });
        return;
      }

      const rawMap = (data as { near_earth_objects?: Record<string, unknown[]> }).near_earth_objects || {};
      const dayList = Array.isArray(rawMap[feedDate]) ? rawMap[feedDate] : Object.values(rawMap)[0] || [];
      const neos = dayList.slice(0, 20).map((item) => {
        const obj = item as Record<string, unknown>;
        const est = (obj.estimated_diameter as { meters?: { estimated_diameter_min?: number; estimated_diameter_max?: number } })?.meters;
        const approaches = Array.isArray(obj.close_approach_data) ? (obj.close_approach_data as Record<string, unknown>[]) : [];
        const first = approaches[0] || {};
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

      const payload = {
        source: 'live',
        date: today,
        fetchedAt: new Date().toISOString(),
        neos,
      };
      setCached(key, payload, 45 * 60 * 1000);
      res.json(payload);
    } catch {
      res.json({
        source: 'offline',
        date: today,
        fetchedAt: new Date().toISOString(),
        message: 'Live NASA NeoWs unreachable — showing verified NASA CNEOS reference catalog.',
        neos: FALLBACK_NEOS,
      });
    }
  });

  // ── 2. NASA Astronomy Picture of the Day (APOD) ───────────────────────────
  app.get('/api/nasa/apod', async (req, res) => {
    const bypass = req.query.refresh === '1';
    const key = 'apod:latest';
    const hit = getCached(key, bypass);
    if (hit) {
      res.json(hit);
      return;
    }

    try {
      const apiKey = encodeURIComponent(getNasaApiKey());
      const url = `https://api.nasa.gov/planetary/apod?api_key=${apiKey}&thumbs=true`;
      const { ok, status, data } = await fetchJsonWithTimeout(url);
      if (!ok || !data || typeof data !== 'object') {
        // Live fallback via NASA's unauthenticated Image Library API (JWST / Hubble observation)
        try {
          const libResp = await fetchJsonWithTimeout(
            'https://images-api.nasa.gov/search?q=Carina+Nebula+Hubble+mystic+mountain&media_type=image&page_size=2',
            7000
          );
          const libItems = (libResp.data as { collection?: { items?: unknown[] } } | null)?.collection?.items;
          const first = Array.isArray(libItems) ? (libItems[0] as {
            data?: Array<{ title?: string; description?: string; date_created?: string; center?: string; secondary_creator?: string }>;
            links?: Array<{ href?: string; rel?: string }>;
          }) : null;
          const meta = first?.data?.[0];
          const rawHref = first?.links?.find((l) => l.rel === 'preview' && l.href)?.href ?? null;
          const liveImg = rawHref
            ? isSafeHttpsUrl(rawHref.replace(/^http:\/\//i, 'https://'), ['images-assets.nasa.gov'])
            : null;
          if (meta?.title && liveImg) {
            const payload = {
              source: 'live',
              fetchedAt: new Date().toISOString(),
              apod: {
                date: String(meta.date_created || '').slice(0, 10) || 'NASA Archive',
                title: String(meta.title).trim(),
                explanation: String(meta.description || '').replace(/<[^>]*>/g, '').trim().slice(0, 520),
                mediaType: 'image',
                imageUrl: liveImg,
                copyright: String(meta.secondary_creator || `Public Domain / NASA ${meta.center || 'STScI'}`),
              },
            };
            setCached(key, payload, 60 * 60 * 1000);
            res.json(payload);
            return;
          }
        } catch {
          // Fall through to local reference
        }
        res.json({
          source: 'offline',
          fetchedAt: new Date().toISOString(),
          message:
            status === 429
              ? 'NASA DEMO_KEY rate limit reached — displaying verified NASA SDO photosphere reference.'
              : 'Live APOD unreachable in sandbox — displaying verified NASA SDO photosphere reference.',
          apod: {
            date: 'Reference Archive',
            title: 'Solar Photosphere Granulation & Active Regions (NASA SDO)',
            explanation:
              'High-resolution equirectangular observation of the Sun’s convective photosphere captured by NASA’s Solar Dynamics Observatory. Millions of boiling plasma granules continuously transport thermal energy from the solar interior into the chromosphere and corona.',
            mediaType: 'image',
            imageUrl: '/textures/sun.jpg',
            copyright: 'Public Domain / NASA SDO',
          },
        });
        return;
      }

      const d = data as Record<string, unknown>;
      const allowedHosts = ['apod.nasa.gov', 'nasa.gov', 'img.youtube.com', 'i.vimeocdn.com'];
      const imageUrl =
        d.media_type === 'image'
          ? isSafeHttpsUrl(d.url, allowedHosts)
          : isSafeHttpsUrl(d.thumbnail_url, allowedHosts);

      const payload = {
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
      };
      setCached(key, payload, 60 * 60 * 1000);
      res.json(payload);
    } catch {
      res.json({
        source: 'offline',
        fetchedAt: new Date().toISOString(),
        message: 'Live APOD unreachable — displaying verified NASA SDO reference.',
        apod: {
          date: 'Reference Archive',
          title: 'Solar Photosphere Granulation & Active Regions (NASA SDO)',
          explanation:
            'High-resolution observation of the Sun’s convective photosphere captured by NASA’s Solar Dynamics Observatory. Millions of boiling plasma granules transport thermal energy from the solar interior to space.',
          mediaType: 'image',
          imageUrl: '/textures/sun.jpg',
          copyright: 'Public Domain / NASA SDO',
        },
      });
    }
  });

  // ── 3. DSCOVR EPIC Full-Disc Earth Imagery ────────────────────────────────
  app.get('/api/nasa/epic', async (req, res) => {
    const bypass = req.query.refresh === '1';
    const key = 'epic:natural';
    const hit = getCached(key, bypass);
    if (hit) {
      res.json(hit);
      return;
    }

    try {
      const { ok, data } = await fetchJsonWithTimeout('https://epic.gsfc.nasa.gov/api/natural');
      if (!ok || !Array.isArray(data) || data.length === 0) {
        res.json({
          source: 'offline',
          fetchedAt: new Date().toISOString(),
          message: 'Live DSCOVR EPIC unreachable in sandbox — showing NASA Blue Marble reference.',
          epic: {
            date: 'Reference Observation',
            caption: 'NASA Visible Earth / DSCOVR L1 reference sunlit Earth composite (1.5 million km sunward).',
            imageUrl: '/textures/earth_daymap.jpg',
            lat: 12.4,
            lon: -42.8,
          },
        });
        return;
      }

      const latest = data[data.length - 1] as Record<string, unknown>;
      const rawDate = String(latest.date || '');
      const imageName = String(latest.image || '').replace(/[^a-zA-Z0-9_-]/g, '');
      const dateMatch = rawDate.match(/^(\d{4})-(\d{2})-(\d{2})/);
      const imageUrl =
        dateMatch && imageName
          ? `https://epic.gsfc.nasa.gov/archive/natural/${dateMatch[1]}/${dateMatch[2]}/${dateMatch[3]}/jpg/${imageName}.jpg`
          : null;
      const coords = (latest.centroid_coordinates as { lat?: number; lon?: number }) || {};
      const payload = {
        source: 'live',
        fetchedAt: new Date().toISOString(),
        epic: {
          date: rawDate,
          caption: String(latest.caption || 'DSCOVR EPIC Earth observation from Sun–Earth L1'),
          imageUrl,
          lat: Number(Number(coords.lat || 0).toFixed(2)),
          lon: Number(Number(coords.lon || 0).toFixed(2)),
        },
      };
      setCached(key, payload, 60 * 60 * 1000);
      res.json(payload);
    } catch {
      res.json({
        source: 'offline',
        fetchedAt: new Date().toISOString(),
        message: 'Live DSCOVR EPIC unreachable — showing NASA Blue Marble reference.',
        epic: {
          date: 'Reference Observation',
          caption: 'NASA Visible Earth / DSCOVR L1 reference sunlit Earth composite (1.5 million km sunward).',
          imageUrl: '/textures/earth_daymap.jpg',
          lat: 12.4,
          lon: -42.8,
        },
      });
    }
  });

  // ── 4. JPL Horizons State Vectors (Server-Side per NASA Fair-Use/CORS) ────
  app.get('/api/jpl/horizons', async (req, res) => {
    const missionParam = typeof req.query.mission === 'string' ? req.query.mission.toLowerCase() : 'voyager1';
    const bypass = req.query.refresh === '1';

    const targets = missionParam === 'all'
      ? Object.keys(HORIZONS_MISSION_ALLOWLIST)
      : missionParam in HORIZONS_MISSION_ALLOWLIST
        ? [missionParam]
        : null;

    if (!targets) {
      res.status(400).json({ error: 'Unknown mission identifier.' });
      return;
    }

    const includeArc = req.query.arc === '1';
    const now = new Date();
    const refVec: Record<
      string,
      {
        xAU: number;
        yAU: number;
        zAU: number;
        vxAuDay: number;
        vyAuDay: number;
        vzAuDay: number;
        distanceAU: number;
        speedKmS: number;
        ref: string;
        note?: string;
        source?: 'offline' | 'historical';
        epochUtc?: string;
      }
    > = {
      voyager1: {
        xAU: -28.6,
        yAU: -131.8,
        zAU: 97.6,
        vxAuDay: -0.0017,
        vyAuDay: -0.0078,
        vzAuDay: 0.0056,
        distanceAU: 166.4,
        speedKmS: 16.99,
        ref: 'Heliocentric',
      },
      jwst: {
        xAU: 0.24,
        yAU: 0.98,
        zAU: 0.002,
        vxAuDay: -0.0168,
        vyAuDay: 0.0041,
        vzAuDay: 0.0,
        distanceAU: 1.01,
        speedKmS: 29.8,
        ref: 'Heliocentric',
      },
      parker: {
        xAU: 0.31,
        yAU: -0.22,
        zAU: 0.02,
        vxAuDay: 0.024,
        vyAuDay: 0.034,
        vzAuDay: 0.002,
        distanceAU: 0.382,
        speedKmS: 72.4,
        ref: 'Heliocentric',
      },
      juno: {
        xAU: 1.48,
        yAU: 4.92,
        zAU: -0.06,
        vxAuDay: -0.0072,
        vyAuDay: 0.0022,
        vzAuDay: 0.0001,
        distanceAU: 5.14,
        speedKmS: 13.06,
        ref: 'Heliocentric',
      },
      iss: {
        xAU: 0.000032,
        yAU: 0.000028,
        zAU: 0.000016,
        vxAuDay: -0.0029,
        vyAuDay: 0.0024,
        vzAuDay: 0.0022,
        distanceAU: 0.000045,
        speedKmS: 7.66,
        ref: 'Geocentric',
      },
      hubble: {
        xAU: -0.000034,
        yAU: 0.000029,
        zAU: 0.000011,
        vxAuDay: -0.0026,
        vyAuDay: -0.0031,
        vzAuDay: 0.0014,
        distanceAU: 0.000046,
        speedKmS: 7.59,
        ref: 'Geocentric',
      },
      cassini: {
        xAU: -1.12,
        yAU: -9.98,
        zAU: 0.21,
        vxAuDay: 0.0052,
        vyAuDay: -0.0006,
        vzAuDay: -0.0002,
        distanceAU: 10.04,
        speedKmS: 9.68,
        ref: 'Heliocentric',
        source: 'historical',
        epochUtc: '2017-09-14 12:00 UTC',
        note: 'Historical final orbit (Grand Finale ended 2017-09-15)',
      },
    };

    const results: Record<string, unknown> = {};
    let liveCount = 0;

    for (const id of targets) {
      const cacheKey = `horizons:${id}:${includeArc ? 'arc' : 'pt'}`;
      const hit = getCached(cacheKey, bypass);
      if (hit) {
        results[id] = hit;
        if ((hit as { source?: string }).source === 'live') liveCount++;
        continue;
      }

      const spec = HORIZONS_MISSION_ALLOWLIST[id];
      const baseDate = spec.endIso ? new Date(`${spec.endIso}:00Z`) : now;
      const startDate = includeArc
        ? new Date(baseDate.getTime() - spec.arcDays * 86_400_000 * 0.5)
        : baseDate;
      const stopDate = includeArc
        ? new Date(
            Math.min(
              spec.endIso ? baseDate.getTime() : Infinity,
              baseDate.getTime() + spec.arcDays * 86_400_000 * 0.5
            )
          )
        : new Date(baseDate.getTime() + 60 * 60 * 1000);
      const startIso = startDate.toISOString().slice(0, 16);
      const stopIso = stopDate.toISOString().slice(0, 16);

      const qs = new URLSearchParams({
        format: 'json',
        COMMAND: `'${spec.command}'`,
        EPHEM_TYPE: 'VECTORS',
        CENTER: `'${spec.center}'`,
        START_TIME: `'${startIso}'`,
        STOP_TIME: `'${stopIso}'`,
        STEP_SIZE: `'${includeArc ? spec.arcStep : '1 h'}'`,
        OUT_UNITS: `'AU-D'`,
        VEC_TABLE: `'2'`,
        CSV_FORMAT: `'YES'`,
      });

      const buildFallback = () => {
        const rv = refVec[id];
        return rv
          ? {
              id,
              name: spec.name,
              source: rv.source ?? 'offline',
              reference: rv.ref,
              xAU: rv.xAU,
              yAU: rv.yAU,
              zAU: rv.zAU,
              vxAuDay: rv.vxAuDay,
              vyAuDay: rv.vyAuDay,
              vzAuDay: rv.vzAuDay,
              distanceAU: rv.distanceAU,
              distanceKm: rv.distanceAU * AU_KM,
              speedKmS: rv.speedKmS,
              epochUtc: rv.epochUtc ?? 'JPL Reference Snapshot',
              validityNote: rv.note ?? spec.note ?? null,
              trailSamplesAu: [],
            }
          : { id, name: spec.name, source: 'offline' };
      };

      try {
        const { ok, data } = await fetchJsonWithTimeout(
          `https://ssd.jpl.nasa.gov/api/horizons.api?${qs.toString()}`,
          7000
        );
        const resultText =
          ok && data && typeof data === 'object'
            ? String((data as { result?: string }).result || '')
            : '';
        const parsed = parseHorizonsVectors(resultText);
        if (parsed) {
          const entry = {
            id,
            name: spec.name,
            source: spec.endIso ? 'historical' : 'live',
            reference: spec.center === '500@10' ? 'Heliocentric' : 'Geocentric',
            validityNote: spec.note ?? null,
            ...parsed,
          };
          setCached(cacheKey, entry, (spec.endIso ? 24 * 60 : 30) * 60 * 1000);
          results[id] = entry;
          if (!spec.endIso) liveCount++;
        } else {
          results[id] = buildFallback();
        }
      } catch {
        results[id] = buildFallback();
      }
    }

    res.json({
      source: liveCount > 0 ? 'live' : 'offline',
      fetchedAt: now.toISOString(),
      missions: results,
    });
  });

  // ── 5. NASA Image & Video Library (Hubble / JWST / Chandra / Mission Media) ──
  const NASA_MEDIA_HOSTS = ['images-assets.nasa.gov'] as const;

  app.get('/api/nasa/media', async (req, res) => {
    const rawQ = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const q = rawQ.replace(/[^\w\s\-+.'"]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100);
    if (!q) {
      res.status(400).json({ error: 'Missing search query', items: [] });
      return;
    }
    const rawType = typeof req.query.type === 'string' ? req.query.type.toLowerCase() : 'image';
    const mediaType = rawType === 'video' ? 'video' : rawType === 'all' ? 'image,video' : 'image';
    const limit = Math.max(1, Math.min(12, Number(req.query.limit) || 4));
    const bypass = req.query.refresh === '1';
    const key = `nasa-media:${mediaType}:${limit}:${q.toLowerCase()}`;
    const hit = getCached(key, bypass);
    if (hit) {
      res.json(hit);
      return;
    }

    try {
      const qs = new URLSearchParams({
        q,
        media_type: mediaType,
        page_size: String(limit),
      });
      const { ok, data } = await fetchJsonWithTimeout(
        `https://images-api.nasa.gov/search?${qs.toString()}`,
        8500
      );
      if (!ok || !data || typeof data !== 'object') {
        res.json({ source: 'offline', query: q, items: [] });
        return;
      }
      const rawItems = (data as { collection?: { items?: unknown[] } }).collection?.items;
      const list = Array.isArray(rawItems) ? rawItems : [];
      const items = list
        .map((entry) => {
          const obj = entry as {
            href?: string;
            data?: Array<{
              nasa_id?: string;
              title?: string;
              description?: string;
              date_created?: string;
              center?: string;
              media_type?: string;
              photographer?: string;
              secondary_creator?: string;
            }>;
            links?: Array<{ href?: string; rel?: string; render?: string }>;
          };
          const meta = obj.data?.[0];
          if (!meta?.nasa_id || !meta?.title) return null;
          const previewLink =
            obj.links?.find((l) => l.rel === 'preview' && l.href)?.href ??
            obj.links?.find((l) => l.render === 'image' && l.href)?.href ??
            null;
          const safeThumb = previewLink
            ? isSafeHttpsUrl(previewLink.replace(/^http:\/\//i, 'https://'), NASA_MEDIA_HOSTS)
            : null;
          if (!safeThumb) return null;
          const rawDesc = String(meta.description || '').replace(/<[^>]*>/g, '').trim();
          return {
            nasaId: String(meta.nasa_id),
            title: String(meta.title).trim(),
            description: rawDesc.length > 420 ? `${rawDesc.slice(0, 417)}...` : rawDesc,
            dateCreated: String(meta.date_created || '').slice(0, 10),
            center: String(meta.center || 'NASA'),
            credit: String(meta.secondary_creator || meta.photographer || `NASA / ${meta.center || 'Public Archive'}`),
            mediaType: meta.media_type === 'video' ? 'video' : 'image',
            thumbUrl: safeThumb,
          };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null)
        .slice(0, limit);

      const payload = { source: 'live', query: q, fetchedAt: new Date().toISOString(), items };
      setCached(key, payload, 6 * 60 * 60 * 1000);
      res.json(payload);
    } catch {
      res.json({ source: 'offline', query: q, items: [] });
    }
  });

  app.get('/api/nasa/video-src', async (req, res) => {
    const rawId = typeof req.query.nasaId === 'string' ? req.query.nasaId.trim() : '';
    if (!rawId || rawId.length > 140 || /[\\/?#&]/.test(rawId) || rawId.includes('..')) {
      res.status(400).json({ error: 'Invalid nasaId', videoUrl: null });
      return;
    }
    const key = `nasa-video:${rawId}`;
    const hit = getCached(key, false);
    if (hit) {
      res.json(hit);
      return;
    }
    try {
      const assetUrl = `https://images-api.nasa.gov/asset/${encodeURIComponent(rawId)}`;
      const { ok, data } = await fetchJsonWithTimeout(assetUrl, 8500);
      if (!ok || !data || typeof data !== 'object') {
        res.json({ videoUrl: null });
        return;
      }
      const rawItems = (data as { collection?: { items?: Array<{ href?: string }> } }).collection?.items ?? [];
      const hrefs = rawItems
        .map((it) => (typeof it?.href === 'string' ? it.href.replace(/^http:\/\//i, 'https://') : ''))
        .filter((h) => h.toLowerCase().endsWith('.mp4'))
        .map((h) => isSafeHttpsUrl(h, NASA_MEDIA_HOSTS))
        .filter((h): h is string => h !== null);

      const pick =
        hrefs.find((h) => /~medium\.mp4$/i.test(h)) ??
        hrefs.find((h) => /~small\.mp4$/i.test(h)) ??
        hrefs.find((h) => /~mobile\.mp4$/i.test(h)) ??
        hrefs[0] ??
        null;

      const payload = { videoUrl: pick };
      if (pick) setCached(key, payload, 12 * 60 * 60 * 1000);
      res.json(payload);
    } catch {
      res.json({ videoUrl: null });
    }
  });

  // ── Live NASA Exoplanet Archive TAP Proxy ──────────────────────────────────
  interface RawExoplanetRow {
    pl_name?: string | null;
    hostname?: string | null;
    sy_dist?: number | null;
    pl_rade?: number | null;
    pl_bmasse?: number | null;
    pl_orbper?: number | null;
    pl_orbsmax?: number | null;
    pl_eqt?: number | null;
    pl_insol?: number | null;
    st_teff?: number | null;
    st_rad?: number | null;
    st_spectype?: string | null;
    disc_year?: number | null;
    discoverymethod?: string | null;
    disc_facility?: string | null;
  }

  interface NormalizedExoplanet {
    name: string;
    hostStar: string;
    distanceLy: number;
    radiusEarth: number;
    massEarth: number;
    orbitalPeriodDays: number;
    semiMajorAxisAu: number;
    eqTempK: number;
    insolationFlux: number;
    starTempK: number;
    starRadiusSolar: number;
    spectralType: string;
    discoveryYear: number;
    discoveryMethod: string;
    discoveryFacility: string;
  }

  const FALLBACK_EXOPLANETS: NormalizedExoplanet[] = [
    { name: 'TRAPPIST-1 e', hostStar: 'TRAPPIST-1', distanceLy: 40.66, radiusEarth: 0.92, massEarth: 0.692, orbitalPeriodDays: 6.101, semiMajorAxisAu: 0.02925, eqTempK: 251, insolationFlux: 0.66, starTempK: 2566, starRadiusSolar: 0.119, spectralType: 'M8V', discoveryYear: 2017, discoveryMethod: 'Transit', discoveryFacility: 'Spitzer Space Telescope' },
    { name: 'Proxima Cen b', hostStar: 'Proxima Cen', distanceLy: 4.246, radiusEarth: 1.07, massEarth: 1.07, orbitalPeriodDays: 11.186, semiMajorAxisAu: 0.04856, eqTempK: 234, insolationFlux: 0.65, starTempK: 3042, starRadiusSolar: 0.154, spectralType: 'M5.5V', discoveryYear: 2016, discoveryMethod: 'Radial Velocity', discoveryFacility: 'La Silla Observatory' },
    { name: 'Kepler-186 f', hostStar: 'Kepler-186', distanceLy: 582, radiusEarth: 1.17, massEarth: 1.71, orbitalPeriodDays: 129.944, semiMajorAxisAu: 0.432, eqTempK: 188, insolationFlux: 0.29, starTempK: 3755, starRadiusSolar: 0.52, spectralType: 'M1V', discoveryYear: 2014, discoveryMethod: 'Transit', discoveryFacility: 'Kepler' },
    { name: 'K2-18 b', hostStar: 'K2-18', distanceLy: 124, radiusEarth: 2.61, massEarth: 8.63, orbitalPeriodDays: 32.94, semiMajorAxisAu: 0.1429, eqTempK: 255, insolationFlux: 1.0, starTempK: 3457, starRadiusSolar: 0.44, spectralType: 'M2.8V', discoveryYear: 2015, discoveryMethod: 'Transit', discoveryFacility: 'K2' },
    { name: 'TOI-700 d', hostStar: 'TOI-700', distanceLy: 101.4, radiusEarth: 1.07, massEarth: 1.25, orbitalPeriodDays: 37.424, semiMajorAxisAu: 0.1633, eqTempK: 269, insolationFlux: 0.86, starTempK: 3480, starRadiusSolar: 0.42, spectralType: 'M2V', discoveryYear: 2020, discoveryMethod: 'Transit', discoveryFacility: 'TESS' },
    { name: 'LHS 1140 b', hostStar: 'LHS 1140', distanceLy: 48.8, radiusEarth: 1.73, massEarth: 5.6, orbitalPeriodDays: 24.737, semiMajorAxisAu: 0.0946, eqTempK: 226, insolationFlux: 0.43, starTempK: 3096, starRadiusSolar: 0.216, spectralType: 'M4.5V', discoveryYear: 2017, discoveryMethod: 'Transit', discoveryFacility: 'MEarth Project' },
    { name: '55 Cnc e', hostStar: '55 Cnc', distanceLy: 41.0, radiusEarth: 1.875, massEarth: 7.99, orbitalPeriodDays: 0.7365, semiMajorAxisAu: 0.01544, eqTempK: 1958, insolationFlux: 2630, starTempK: 5172, starRadiusSolar: 0.943, spectralType: 'K0IV-V', discoveryYear: 2004, discoveryMethod: 'Radial Velocity', discoveryFacility: 'McDonald Observatory' },
    { name: 'Kepler-452 b', hostStar: 'Kepler-452', distanceLy: 1800, radiusEarth: 1.63, massEarth: 3.29, orbitalPeriodDays: 384.843, semiMajorAxisAu: 1.046, eqTempK: 265, insolationFlux: 1.1, starTempK: 5757, starRadiusSolar: 1.11, spectralType: 'G2V', discoveryYear: 2015, discoveryMethod: 'Transit', discoveryFacility: 'Kepler' },
    { name: 'Kepler-22 b', hostStar: 'Kepler-22', distanceLy: 635, radiusEarth: 2.1, massEarth: 9.1, orbitalPeriodDays: 289.862, semiMajorAxisAu: 0.812, eqTempK: 279, insolationFlux: 1.09, starTempK: 5596, starRadiusSolar: 0.87, spectralType: 'G5V', discoveryYear: 2011, discoveryMethod: 'Transit', discoveryFacility: 'Kepler' },
    { name: 'HD 189733 b', hostStar: 'HD 189733', distanceLy: 64.5, radiusEarth: 12.67, massEarth: 360, orbitalPeriodDays: 2.2186, semiMajorAxisAu: 0.031, eqTempK: 1209, insolationFlux: 356, starTempK: 5052, starRadiusSolar: 0.78, spectralType: 'K2V', discoveryYear: 2005, discoveryMethod: 'Transit', discoveryFacility: 'Haute-Provence Observatory' },
    { name: 'WASP-121 b', hostStar: 'WASP-121', distanceLy: 858, radiusEarth: 19.65, massEarth: 368, orbitalPeriodDays: 1.2749, semiMajorAxisAu: 0.02596, eqTempK: 2358, insolationFlux: 5140, starTempK: 6776, starRadiusSolar: 1.46, spectralType: 'F6V', discoveryYear: 2015, discoveryMethod: 'Transit', discoveryFacility: 'SuperWASP' },
    { name: 'GJ 1214 b', hostStar: 'GJ 1214', distanceLy: 47.8, radiusEarth: 2.74, massEarth: 8.17, orbitalPeriodDays: 1.5804, semiMajorAxisAu: 0.0149, eqTempK: 596, insolationFlux: 16.4, starTempK: 3250, starRadiusSolar: 0.215, spectralType: 'M4.5V', discoveryYear: 2009, discoveryMethod: 'Transit', discoveryFacility: 'MEarth Project' },
    { name: "Teegarden's Star b", hostStar: "Teegarden's Star", distanceLy: 12.5, radiusEarth: 1.02, massEarth: 1.05, orbitalPeriodDays: 4.91, semiMajorAxisAu: 0.0252, eqTempK: 264, insolationFlux: 1.15, starTempK: 2904, starRadiusSolar: 0.107, spectralType: 'M7V', discoveryYear: 2019, discoveryMethod: 'Radial Velocity', discoveryFacility: 'Calar Alto Observatory' },
    { name: 'Kepler-10 b', hostStar: 'Kepler-10', distanceLy: 608, radiusEarth: 1.47, massEarth: 3.26, orbitalPeriodDays: 0.8375, semiMajorAxisAu: 0.01685, eqTempK: 2169, insolationFlux: 3690, starTempK: 5708, starRadiusSolar: 1.065, spectralType: 'G3V', discoveryYear: 2011, discoveryMethod: 'Transit', discoveryFacility: 'Kepler' },
    { name: 'TRAPPIST-1 g', hostStar: 'TRAPPIST-1', distanceLy: 40.66, radiusEarth: 1.13, massEarth: 1.32, orbitalPeriodDays: 12.352, semiMajorAxisAu: 0.04683, eqTempK: 199, insolationFlux: 0.258, starTempK: 2566, starRadiusSolar: 0.119, spectralType: 'M8V', discoveryYear: 2017, discoveryMethod: 'Transit', discoveryFacility: 'Spitzer Space Telescope' },
    { name: 'OGLE-2005-BLG-390L b', hostStar: 'OGLE-2005-BLG-390L', distanceLy: 21500, radiusEarth: 2.18, massEarth: 5.5, orbitalPeriodDays: 3285, semiMajorAxisAu: 2.6, eqTempK: 50, insolationFlux: 0.001, starTempK: 3200, starRadiusSolar: 0.22, spectralType: 'M4V', discoveryYear: 2006, discoveryMethod: 'Microlensing', discoveryFacility: 'OGLE' },
  ];

  const EXO_FILTERS = new Set(['all', 'habitable', 'lava', 'ocean', 'ice', 'gas', 'nearest']);

  function normalizeExoRow(r: RawExoplanetRow): NormalizedExoplanet | null {
    if (!r.pl_name || !r.hostname) return null;
    const distPc = Number(r.sy_dist);
    const radiusEarth = Number(r.pl_rade);
    const eqTempK = Number(r.pl_eqt);
    if (!Number.isFinite(distPc) || !Number.isFinite(radiusEarth) || !Number.isFinite(eqTempK)) {
      return null;
    }
    const massRaw = Number(r.pl_bmasse);
    const estMass = Number.isFinite(massRaw) && massRaw > 0 ? massRaw : Math.pow(radiusEarth, radiusEarth < 1.6 ? 3.2 : 2.1);
    const starTempRaw = Number(r.st_teff);
    const starRadRaw = Number(r.st_rad);
    const orbPerRaw = Number(r.pl_orbper);
    const smaxRaw = Number(r.pl_orbsmax);
    const insolRaw = Number(r.pl_insol);
    return {
      name: String(r.pl_name).trim(),
      hostStar: String(r.hostname).trim(),
      distanceLy: Math.round(distPc * 3.26156 * 100) / 100,
      radiusEarth: Math.round(radiusEarth * 100) / 100,
      massEarth: Math.round(estMass * 100) / 100,
      orbitalPeriodDays: Number.isFinite(orbPerRaw) && orbPerRaw > 0 ? Math.round(orbPerRaw * 1000) / 1000 : 30,
      semiMajorAxisAu: Number.isFinite(smaxRaw) && smaxRaw > 0 ? Math.round(smaxRaw * 10000) / 10000 : 0.15,
      eqTempK: Math.round(eqTempK),
      insolationFlux: Number.isFinite(insolRaw) && insolRaw > 0 ? Math.round(insolRaw * 100) / 100 : Math.max(0.01, Math.round(Math.pow(eqTempK / 255, 4) * 100) / 100),
      starTempK: Number.isFinite(starTempRaw) && starTempRaw > 1000 ? Math.round(starTempRaw) : 4800,
      starRadiusSolar: Number.isFinite(starRadRaw) && starRadRaw > 0.05 ? Math.round(starRadRaw * 1000) / 1000 : 0.75,
      spectralType: typeof r.st_spectype === 'string' && r.st_spectype.trim() ? r.st_spectype.trim() : 'Main Seq',
      discoveryYear: Number.isFinite(Number(r.disc_year)) ? Number(r.disc_year) : 2020,
      discoveryMethod: typeof r.discoverymethod === 'string' && r.discoverymethod.trim() ? r.discoverymethod.trim() : 'Transit',
      discoveryFacility: typeof r.disc_facility === 'string' && r.disc_facility.trim() ? r.disc_facility.trim() : 'NASA Exoplanet Archive',
    };
  }

  function filterFallbackExoplanets(filter: string, q: string, limit: number): NormalizedExoplanet[] {
    const ql = q.toLowerCase();
    return FALLBACK_EXOPLANETS.filter((p) => {
      if (ql && !p.name.toLowerCase().includes(ql) && !p.hostStar.toLowerCase().includes(ql)) return false;
      if (filter === 'habitable') return p.eqTempK >= 180 && p.eqTempK <= 320 && p.radiusEarth <= 2.2;
      if (filter === 'lava') return p.eqTempK >= 1100 && p.radiusEarth <= 3.0;
      if (filter === 'ocean') return p.eqTempK >= 220 && p.eqTempK <= 380 && p.radiusEarth >= 1.5 && p.radiusEarth <= 3.5;
      if (filter === 'ice') return p.eqTempK < 195 && p.radiusEarth <= 3.5;
      if (filter === 'gas') return p.radiusEarth > 3.5;
      return true;
    })
      .sort((a, b) => (filter === 'nearest' ? a.distanceLy - b.distanceLy : 0))
      .slice(0, limit);
  }

  app.get('/api/exoplanets', async (req, res) => {
    const rawFilter = typeof req.query.filter === 'string' ? req.query.filter.trim().toLowerCase() : 'all';
    const filter = EXO_FILTERS.has(rawFilter) ? rawFilter : 'all';
    const rawQ = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const safeQ = rawQ.replace(/[^a-zA-Z0-9\s.+\-']/g, '').slice(0, 48);
    const limitNum = Number(req.query.limit);
    const limit = Number.isFinite(limitNum) ? Math.max(1, Math.min(48, Math.round(limitNum))) : 24;

    const cacheKey = `exoplanets:${filter}:${safeQ.toLowerCase()}:${limit}`;
    const hit = getCached<{ source: string; planets: NormalizedExoplanet[] }>(cacheKey, false);
    if (hit) {
      res.json(hit);
      return;
    }

    const whereParts: string[] = [
      'pl_rade is not null',
      'pl_eqt is not null',
      'sy_dist is not null',
      'sy_dist > 0',
      'pl_rade > 0.2',
    ];
    if (filter === 'habitable') {
      whereParts.push('pl_eqt between 180 and 320', 'pl_rade <= 2.2');
    } else if (filter === 'lava') {
      whereParts.push('pl_eqt >= 1100', 'pl_rade <= 3.0');
    } else if (filter === 'ocean') {
      whereParts.push('pl_eqt between 220 and 380', 'pl_rade between 1.5 and 3.5');
    } else if (filter === 'ice') {
      whereParts.push('pl_eqt < 195', 'pl_rade <= 3.5');
    } else if (filter === 'gas') {
      whereParts.push('pl_rade > 3.5');
    }
    if (safeQ.length > 0) {
      const escaped = safeQ.replace(/'/g, "''").toUpperCase();
      whereParts.push(`(upper(pl_name) like '%${escaped}%' or upper(hostname) like '%${escaped}%')`);
    }

    const orderBy =
      filter === 'nearest'
        ? 'sy_dist asc'
        : filter === 'lava'
          ? 'pl_eqt desc'
          : filter === 'habitable'
            ? 'sy_dist asc'
            : 'disc_year desc, sy_dist asc';

    const adql = `select top ${limit} pl_name,hostname,sy_dist,pl_rade,pl_bmasse,pl_orbper,pl_orbsmax,pl_eqt,pl_insol,st_teff,st_rad,st_spectype,disc_year,discoverymethod,disc_facility from pscomppars where ${whereParts.join(' and ')} order by ${orderBy}`;
    const tapUrl = `https://exoplanetarchive.ipac.caltech.edu/TAP/sync?query=${encodeURIComponent(adql)}&format=json`;

    try {
      const { ok, data } = await fetchJsonWithTimeout(tapUrl, 9000);
      if (ok && Array.isArray(data)) {
        const normalized = data
          .map((row) => normalizeExoRow(row as RawExoplanetRow))
          .filter((item): item is NormalizedExoplanet => item !== null);

        // Merge famous curated worlds at top when browsing default 'all' with no search query
        let finalList = normalized;
        if (filter === 'all' && safeQ.length === 0) {
          const seen = new Set<string>();
          const merged: NormalizedExoplanet[] = [];
          for (const p of [...FALLBACK_EXOPLANETS.slice(0, 8), ...normalized]) {
            const k = p.name.toLowerCase();
            if (!seen.has(k)) {
              seen.add(k);
              merged.push(p);
            }
          }
          finalList = merged.slice(0, limit);
        }

        const payload = { source: 'live', planets: finalList };
        setCached(cacheKey, payload, 6 * 60 * 60 * 1000);
        res.json(payload);
        return;
      }
    } catch {
      // Fall through cleanly to verified curated archive subset
    }

    const fallback = filterFallbackExoplanets(filter, safeQ, limit);
    const payload = { source: 'fallback', planets: fallback };
    setCached(cacheKey, payload, 15 * 60 * 1000);
    res.json(payload);
  });

  // ── ESA Gaia DR3 TAP Cone-Search Proxy (Cycle 3) ───────────────────────────
  app.get('/api/gaia/cone', async (req, res) => {
    const raRaw = Number(req.query.ra);
    const decRaw = Number(req.query.dec);
    const radRaw = Number(req.query.radius ?? 4);
    const magRaw = Number(req.query.maxMag ?? 11.5);
    const limRaw = Number(req.query.limit ?? 450);

    if (!Number.isFinite(raRaw) || !Number.isFinite(decRaw)) {
      res.status(400).json({ error: 'Invalid numeric ra/dec parameters.' });
      return;
    }

    const ra = ((raRaw % 360) + 360) % 360;
    const dec = Math.max(-90, Math.min(90, decRaw));
    const radius = Number.isFinite(radRaw) ? Math.max(0.25, Math.min(12, radRaw)) : 4;
    const maxMag = Number.isFinite(magRaw) ? Math.max(4, Math.min(15.5, magRaw)) : 11.5;
    const limit = Number.isFinite(limRaw) ? Math.max(1, Math.min(1500, Math.round(limRaw))) : 450;

    const cacheKey = `gaia:${ra.toFixed(1)}:${dec.toFixed(1)}:${radius.toFixed(1)}:${maxMag.toFixed(1)}:${limit}`;
    const cached = getCached<{ source: string; stars: unknown[] }>(cacheKey, false);
    if (cached) {
      res.setHeader('Cache-Control', 'public, max-age=3600');
      res.json(cached);
      return;
    }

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
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 9000);
      const body = new URLSearchParams({
        REQUEST: 'doQuery',
        LANG: 'ADQL',
        FORMAT: 'json',
        PHASE: 'RUN',
        QUERY: adql,
      });
      const upstream = await fetch('https://gea.esac.esa.int/tap-server/tap/sync', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'User-Agent': USER_AGENT,
        },
        body: body.toString(),
        signal: controller.signal,
      });
      clearTimeout(timeout);

      if (upstream.ok) {
        const rawText = await upstream.text();
        // Quote >=16-digit bare integers before JSON.parse so 64-bit Gaia source_id is never truncated
        const safeText = rawText.replace(/([\[,:\s])(-?\d{16,})(?=[,\s\]}])/g, '$1"$2"');
        const json = JSON.parse(safeText) as {
          metadata?: Array<{ name: string }>;
          data?: Array<Array<string | number | null>>;
        };
        const cols = (json.metadata ?? []).map((m) => m.name);
        const rows = (json.data ?? []).map((arr) => {
          const obj: Record<string, string | number | null> = {};
          for (let i = 0; i < cols.length; i++) {
            obj[cols[i]] = arr[i] ?? null;
          }
          return obj;
        });
        const payload = { source: 'live', epoch: 'J2016.0', catalog: 'gaiadr3', syncCap: 2000, count: rows.length, stars: rows };
        setCached(cacheKey, payload, 6 * 60 * 60 * 1000);
        res.setHeader('Cache-Control', 'public, max-age=3600');
        res.json(payload);
        return;
      }
    } catch {
      // Fall through cleanly to offline response
    }

    res.setHeader('Cache-Control', 'public, max-age=60');
    res.json({ source: 'offline', epoch: 'J2016.0', catalog: 'gaiadr3', count: 0, stars: [] });
  });

  // ── NASA Solar System Treks WMTS Terrain Tile Proxy (Cycle 4) ──────────────
  const TREK_LAYER_ALLOWLIST: Record<
    string,
    { body: 'Moon' | 'Mars' | 'Mercury' | 'Ceres' | 'Vesta'; layer: string; ext: 'jpg' | 'png'; maxZoom: number; mime: string }
  > = {
    'moon-albedo': {
      body: 'Moon',
      layer: 'LRO_WAC_Mosaic_Global_303ppd_v02',
      ext: 'jpg',
      maxZoom: 6,
      mime: 'image/jpeg',
    },
    'moon-relief': {
      body: 'Moon',
      layer: 'LRO_LOLA_ClrShade_Global_128ppd_v04',
      ext: 'jpg',
      maxZoom: 5,
      mime: 'image/jpeg',
    },
    'mars-albedo': {
      body: 'Mars',
      layer: 'Mars_Viking_MDIM21_ClrMosaic_global_232m',
      ext: 'jpg',
      maxZoom: 6,
      mime: 'image/jpeg',
    },
    'mars-relief': {
      body: 'Mars',
      layer: 'Mars_MGS_MOLA_ClrShade_merge_global_463m',
      ext: 'jpg',
      maxZoom: 6,
      mime: 'image/jpeg',
    },
    'mercury-color': {
      body: 'Mercury',
      layer: 'Mercury_MESSENGER_MDIS_Basemap_EnhancedColor_Mosaic_Global_665m',
      ext: 'jpg',
      maxZoom: 5,
      mime: 'image/jpeg',
    },
    'mercury-bdr': {
      body: 'Mercury',
      layer: 'Mercury_MESSENGER_MDIS_Basemap_BDR_Mosaic_Global_166m',
      ext: 'jpg',
      maxZoom: 6,
      mime: 'image/jpeg',
    },
    'ceres-relief': {
      body: 'Ceres',
      layer: 'Ceres_Dawn_FC_HAMO_ClrShade_DLR_Global_60ppd_Oct2016',
      ext: 'jpg',
      maxZoom: 5,
      mime: 'image/jpeg',
    },
    'vesta-albedo': {
      body: 'Vesta',
      layer: 'Vesta_Dawn_FC_HAMO_Mosaic_Global_74ppd',
      ext: 'jpg',
      maxZoom: 5,
      mime: 'image/jpeg',
    },
  };
  const trekTileCache = new Map<string, { buf: Buffer; mime: string }>();
  const MAX_TREK_TILES = 180;

  app.get('/api/trek/tile/:layerId/:z/:row/:col', async (req, res) => {
    const spec = TREK_LAYER_ALLOWLIST[req.params.layerId];
    if (!spec) {
      res.status(400).json({ error: 'Unknown NASA Trek layer.' });
      return;
    }
    const z = Number(req.params.z);
    const row = Number(req.params.row);
    const col = Number(req.params.col);
    const rows = Number.isInteger(z) && z >= 0 && z <= spec.maxZoom ? 1 << z : 0;
    const cols = rows * 2;
    if (
      !Number.isInteger(z) ||
      z < 0 ||
      z > spec.maxZoom ||
      !Number.isInteger(row) ||
      row < 0 ||
      row >= rows ||
      !Number.isInteger(col) ||
      col < 0 ||
      col >= cols
    ) {
      res.status(400).json({ error: 'Invalid WMTS tile coordinates.' });
      return;
    }

    // Include body + layer + projection in cache key to prevent cross-body/projection poisoning
    const tileKey = `${spec.body}:${req.params.layerId}:EQ:default028mm:${z}:${row}:${col}`;
    const hit = trekTileCache.get(tileKey);
    if (hit) {
      trekTileCache.delete(tileKey);
      trekTileCache.set(tileKey, hit);
      res.setHeader('Content-Type', hit.mime);
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.send(hit.buf);
      return;
    }

    const url = `https://trek.nasa.gov/tiles/${spec.body}/EQ/${spec.layer}/1.0.0/default/default028mm/${z}/${row}/${col}.${spec.ext}`;
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 8000);
      const upstream = await fetch(url, {
        headers: { 'User-Agent': USER_AGENT },
        signal: controller.signal,
      });
      clearTimeout(timeout);
      if (upstream.status === 404) {
        res.setHeader('X-Trek-Status', 'no-coverage');
        res.status(404).end();
        return;
      }
      if (!upstream.ok) {
        res.status(502).end();
        return;
      }
      const arr = await upstream.arrayBuffer();
      const buf = Buffer.from(arr);
      if (buf.length > 0 && buf.length < 4_000_000) {
        if (trekTileCache.size >= MAX_TREK_TILES) {
          const oldest = trekTileCache.keys().next().value;
          if (oldest) trekTileCache.delete(oldest);
        }
        trekTileCache.set(tileKey, { buf, mime: spec.mime });
      }
      res.setHeader('Content-Type', spec.mime);
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.send(buf);
    } catch {
      res.status(504).end();
    }
  });

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir, { maxAge: '1h' }));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  // ── Real-Time Multiplayer Exploration WebSocket Hub ────────────────────────
  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws/rooms' });

  const PEER_COLORS = [
    '#38bdf8',
    '#f59e0b',
    '#34d399',
    '#fb7185',
    '#a78bfa',
    '#2dd4bf',
    '#facc15',
    '#60a5fa',
  ];

  interface RoomPeer {
    id: string;
    callsign: string;
    color: string;
    tier: string;
    targetLabel: string;
    exoplanetName: string | null;
    exoplanetMode: 'orbit' | 'surface' | null;
    cameraPos: [number, number, number] | null;
    cameraTarget: [number, number, number] | null;
    shipActive: boolean;
    shipHull: string;
    shipBoosting: boolean;
    joinedAt: number;
  }

  interface RoomWaypoint {
    id: string;
    author: string;
    color: string;
    title: string;
    note: string;
    tier: string;
    targetId: string | null;
    exoplanetName: string | null;
    exoplanetMode: 'orbit' | 'surface' | null;
    createdAt: number;
  }

  interface RoomChatMessage {
    id: string;
    author: string;
    color: string;
    text: string;
    createdAt: number;
  }

  interface PlanetariumState {
    presenterLocked: boolean;
    simJd: number | null;
    speedDaysPerSec: number | null;
    isPlaying: boolean | null;
    viewMode: string | null;
    selectedId: string | null;
    updatedAt: number;
    updatedBy: string | null;
  }

  interface PlanetariumLaser {
    active: boolean;
    origin: [number, number, number] | null;
    target: [number, number, number] | null;
    label: string;
    color: string;
    authorId: string | null;
    authorName: string;
    updatedAt: number;
  }

  interface RoomState {
    code: string;
    leaderId: string | null;
    peers: Map<string, { peer: RoomPeer; ws: WebSocket; alive: boolean }>;
    waypoints: RoomWaypoint[];
    messages: RoomChatMessage[];
    planetarium: PlanetariumState;
    laser: PlanetariumLaser;
    colorCursor: number;
  }

  const rooms = new Map<string, RoomState>();
  const MAX_ROOMS = 200;
  const MAX_PEERS_PER_ROOM = 24;
  const MAX_WAYPOINTS = 40;
  const MAX_MESSAGES = 80;

  function sanitizeRoomCode(raw: string | null): string | null {
    if (!raw) return null;
    const cleaned = raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (cleaned.length < 4 || cleaned.length > 10) return null;
    return cleaned;
  }

  function sanitizeText(raw: unknown, maxLen: number): string {
    if (typeof raw !== 'string') return '';
    return raw.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, maxLen);
  }

  function sanitizeVec3(raw: unknown): [number, number, number] | null {
    if (!Array.isArray(raw) || raw.length !== 3) return null;
    const a = Number(raw[0]);
    const b = Number(raw[1]);
    const c = Number(raw[2]);
    if (!Number.isFinite(a) || !Number.isFinite(b) || !Number.isFinite(c)) return null;
    return [
      Math.round(a * 1000) / 1000,
      Math.round(b * 1000) / 1000,
      Math.round(c * 1000) / 1000,
    ];
  }

  function broadcastRoom(room: RoomState, event: unknown, excludePeerId?: string): void {
    const serialized = JSON.stringify(event);
    for (const [id, entry] of room.peers.entries()) {
      if (excludePeerId && id === excludePeerId) continue;
      if (entry.ws.readyState === WebSocket.OPEN) {
        entry.ws.send(serialized);
      }
    }
  }

  wss.on('connection', (ws, req) => {
    const parsedUrl = new URL(req.url || '/ws/rooms', `http://${req.headers.host || 'localhost'}`);
    const code = sanitizeRoomCode(parsedUrl.searchParams.get('room'));
    if (!code) {
      ws.close(1008, 'Invalid room code');
      return;
    }

    let room = rooms.get(code);
    if (!room) {
      if (rooms.size >= MAX_ROOMS) {
        ws.close(1013, 'Server room capacity reached');
        return;
      }
      room = {
        code,
        leaderId: null,
        peers: new Map(),
        waypoints: [],
        messages: [],
        planetarium: {
          presenterLocked: false,
          simJd: null,
          speedDaysPerSec: null,
          isPlaying: null,
          viewMode: null,
          selectedId: null,
          updatedAt: Date.now(),
          updatedBy: null,
        },
        laser: {
          active: false,
          origin: null,
          target: null,
          label: '',
          color: '#38bdf8',
          authorId: null,
          authorName: '',
          updatedAt: Date.now(),
        },
        colorCursor: 0,
      };
      rooms.set(code, room);
    }

    if (room.peers.size >= MAX_PEERS_PER_ROOM) {
      ws.close(1013, 'Room is full');
      return;
    }

    const peerId = crypto.randomBytes(6).toString('hex');
    const requestedName = sanitizeText(parsedUrl.searchParams.get('name'), 24);
    const callsign = requestedName || `Explorer ${room.peers.size + 1}`;
    const color = PEER_COLORS[room.colorCursor % PEER_COLORS.length];
    room.colorCursor += 1;

    const peer: RoomPeer = {
      id: peerId,
      callsign,
      color,
      tier: 'solar',
      targetLabel: 'Solar System',
      exoplanetName: null,
      exoplanetMode: null,
      cameraPos: null,
      cameraTarget: null,
      shipActive: false,
      shipHull: 'interceptor',
      shipBoosting: false,
      joinedAt: Date.now(),
    };

    const entry = { peer, ws, alive: true };
    room.peers.set(peerId, entry);

    ws.on('pong', () => {
      entry.alive = true;
    });

    // Send authoritative initial room snapshot
    ws.send(
      JSON.stringify({
        type: 'room:init',
        roomCode: room.code,
        selfId: peerId,
        leaderId: room.leaderId,
        peers: Array.from(room.peers.values()).map((e) => e.peer),
        waypoints: room.waypoints,
        messages: room.messages,
        planetarium: room.planetarium,
        laser: room.laser,
      })
    );

    broadcastRoom(room, { type: 'peer:joined', peer }, peerId);

    ws.on('message', (rawBuf) => {
      if (!room) return;
      const text = typeof rawBuf === 'string' ? rawBuf : rawBuf.toString('utf8');
      if (text.length > 4096) return;
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(text) as Record<string, unknown>;
      } catch {
        return;
      }

      const type = msg.type;
      if (type === 'peer:pose') {
        const tier = sanitizeText(msg.tier, 24) || peer.tier;
        const targetLabel = sanitizeText(msg.targetLabel, 48) || peer.targetLabel;
        const exoplanetName = msg.exoplanetName === null ? null : sanitizeText(msg.exoplanetName, 64) || null;
        const exoplanetMode =
          msg.exoplanetMode === 'orbit' || msg.exoplanetMode === 'surface' ? msg.exoplanetMode : null;
        const cameraPos = sanitizeVec3(msg.cameraPos);
        const cameraTarget = sanitizeVec3(msg.cameraTarget);
        const shipActive = typeof msg.shipActive === 'boolean' ? msg.shipActive : peer.shipActive;
        const shipHull = sanitizeText(msg.shipHull, 24) || peer.shipHull;
        const shipBoosting =
          typeof msg.shipBoosting === 'boolean' ? msg.shipBoosting : peer.shipBoosting;

        peer.tier = tier;
        peer.targetLabel = targetLabel;
        peer.exoplanetName = exoplanetName;
        peer.exoplanetMode = exoplanetMode;
        peer.shipActive = shipActive;
        peer.shipHull = shipHull;
        peer.shipBoosting = shipBoosting;
        if (cameraPos) peer.cameraPos = cameraPos;
        if (cameraTarget) peer.cameraTarget = cameraTarget;

        broadcastRoom(
          room,
          {
            type: 'peer:updated',
            peerId,
            patch: {
              tier: peer.tier,
              targetLabel: peer.targetLabel,
              exoplanetName: peer.exoplanetName,
              exoplanetMode: peer.exoplanetMode,
              cameraPos: peer.cameraPos,
              cameraTarget: peer.cameraTarget,
              shipActive: peer.shipActive,
              shipHull: peer.shipHull,
              shipBoosting: peer.shipBoosting,
            },
          },
          peerId
        );
      } else if (type === 'peer:rename') {
        const nextName = sanitizeText(msg.callsign, 24);
        if (!nextName) return;
        peer.callsign = nextName;
        broadcastRoom(room, {
          type: 'peer:updated',
          peerId,
          patch: { callsign: nextName },
        });
      } else if (type === 'tour:claim') {
        const active = Boolean(msg.active);
        if (active) {
          room.leaderId = peerId;
        } else if (room.leaderId === peerId) {
          room.leaderId = null;
        }
        broadcastRoom(room, { type: 'tour:leader', leaderId: room.leaderId });
      } else if (type === 'waypoint:add') {
        const id = sanitizeText(msg.id, 48) || crypto.randomBytes(6).toString('hex');
        if (room.waypoints.some((w) => w.id === id)) return; // Idempotent guard
        const title = sanitizeText(msg.title, 64);
        if (!title) return;
        const note = sanitizeText(msg.note, 180);
        const tier = sanitizeText(msg.tier, 24) || peer.tier;
        const targetId = msg.targetId === null ? null : sanitizeText(msg.targetId, 48) || null;
        const exoplanetName = msg.exoplanetName === null ? null : sanitizeText(msg.exoplanetName, 64) || null;
        const exoplanetMode =
          msg.exoplanetMode === 'orbit' || msg.exoplanetMode === 'surface' ? msg.exoplanetMode : null;
        const wp: RoomWaypoint = {
          id,
          author: peer.callsign,
          color: peer.color,
          title,
          note,
          tier,
          targetId,
          exoplanetName,
          exoplanetMode,
          createdAt: Date.now(),
        };
        room.waypoints.unshift(wp);
        if (room.waypoints.length > MAX_WAYPOINTS) {
          room.waypoints.length = MAX_WAYPOINTS;
        }
        broadcastRoom(room, { type: 'waypoint:added', waypoint: wp });
      } else if (type === 'waypoint:remove') {
        const id = sanitizeText(msg.id, 48);
        const idx = room.waypoints.findIndex((w) => w.id === id);
        if (idx < 0) return; // Idempotent no-op
        room.waypoints.splice(idx, 1);
        broadcastRoom(room, { type: 'waypoint:removed', id });
      } else if (type === 'chat:send') {
        const id = sanitizeText(msg.id, 48) || crypto.randomBytes(6).toString('hex');
        if (room.messages.some((m) => m.id === id)) return; // Idempotent guard
        const body = sanitizeText(msg.text, 280);
        if (!body) return;
        const chatMsg: RoomChatMessage = {
          id,
          author: peer.callsign,
          color: peer.color,
          text: body,
          createdAt: Date.now(),
        };
        room.messages.push(chatMsg);
        if (room.messages.length > MAX_MESSAGES) {
          room.messages.shift();
        }
        broadcastRoom(room, { type: 'chat:message', message: chatMsg });
      } else if (type === 'planetarium:sync') {
        if (room.leaderId && room.leaderId !== peerId) return;
        if (!room.leaderId) {
          room.leaderId = peerId;
          broadcastRoom(room, { type: 'tour:leader', leaderId: room.leaderId });
        }
        const nextJd = typeof msg.simJd === 'number' && Number.isFinite(msg.simJd) ? msg.simJd : room.planetarium.simJd;
        const nextSpeed =
          typeof msg.speedDaysPerSec === 'number' && Number.isFinite(msg.speedDaysPerSec)
            ? Math.max(-10000, Math.min(10000, msg.speedDaysPerSec))
            : room.planetarium.speedDaysPerSec;
        const nextPlaying = typeof msg.isPlaying === 'boolean' ? msg.isPlaying : room.planetarium.isPlaying;
        const nextLocked =
          typeof msg.presenterLocked === 'boolean' ? msg.presenterLocked : room.planetarium.presenterLocked;
        const nextView =
          typeof msg.viewMode === 'string' ? sanitizeText(msg.viewMode, 24) || room.planetarium.viewMode : room.planetarium.viewMode;
        const nextSelected =
          msg.selectedId === null
            ? null
            : typeof msg.selectedId === 'string'
              ? sanitizeText(msg.selectedId, 48) || null
              : room.planetarium.selectedId;

        room.planetarium = {
          presenterLocked: nextLocked,
          simJd: nextJd,
          speedDaysPerSec: nextSpeed,
          isPlaying: nextPlaying,
          viewMode: nextView,
          selectedId: nextSelected,
          updatedAt: Date.now(),
          updatedBy: peerId,
        };
        broadcastRoom(room, { type: 'planetarium:state', planetarium: room.planetarium });
      } else if (type === 'planetarium:pointer') {
        const active = Boolean(msg.active);
        room.laser = {
          active,
          origin: active ? sanitizeVec3(msg.origin) : null,
          target: active ? sanitizeVec3(msg.target) : null,
          label: active ? sanitizeText(msg.label, 48) : '',
          color: peer.color,
          authorId: active ? peerId : null,
          authorName: active ? peer.callsign : '',
          updatedAt: Date.now(),
        };
        broadcastRoom(room, { type: 'planetarium:pointer', laser: room.laser });
      }
    });

    ws.on('close', () => {
      if (!room) return;
      room.peers.delete(peerId);
      if (room.laser.authorId === peerId) {
        room.laser = {
          active: false,
          origin: null,
          target: null,
          label: '',
          color: '#38bdf8',
          authorId: null,
          authorName: '',
          updatedAt: Date.now(),
        };
        broadcastRoom(room, { type: 'planetarium:pointer', laser: room.laser });
      }
      if (room.leaderId === peerId) {
        // Auto-migrate host leadership to the earliest-joined remaining peer
        let nextLeader: string | null = null;
        let earliest = Number.POSITIVE_INFINITY;
        for (const [id, e] of room.peers.entries()) {
          if (e.peer.joinedAt < earliest) {
            earliest = e.peer.joinedAt;
            nextLeader = id;
          }
        }
        room.leaderId = nextLeader;
        if (!nextLeader) {
          room.planetarium.presenterLocked = false;
        }
      }
      if (room.peers.size === 0) {
        rooms.delete(code);
      } else {
        broadcastRoom(room, {
          type: 'peer:left',
          peerId,
          leaderId: room.leaderId,
        });
      }
    });
  });

  const heartbeat = setInterval(() => {
    for (const [code, room] of rooms.entries()) {
      for (const [id, entry] of room.peers.entries()) {
        if (!entry.alive) {
          entry.ws.terminate();
          room.peers.delete(id);
          continue;
        }
        entry.alive = false;
        if (entry.ws.readyState === WebSocket.OPEN) {
          entry.ws.ping();
        }
      }
      if (room.peers.size === 0) {
        rooms.delete(code);
      }
    }
  }, 30_000);

  wss.on('close', () => clearInterval(heartbeat));

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Helios server listening on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
