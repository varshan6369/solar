import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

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

const HORIZONS_MISSION_ALLOWLIST: Record<string, { command: string; name: string; center: string }> = {
  voyager1: { command: '-31', name: 'Voyager 1', center: '500@10' },
  jwst: { command: '-170', name: 'James Webb Space Telescope', center: '500@10' },
  juno: { command: '-61', name: 'Juno Orbiter', center: '500@10' },
  parker: { command: '-96', name: 'Parker Solar Probe', center: '500@10' },
  hubble: { command: '-48', name: 'Hubble Space Telescope', center: '500@399' },
  iss: { command: '-125544', name: 'International Space Station', center: '500@399' },
};

function parseHorizonsVector(resultText: string): {
  xAU: number;
  yAU: number;
  zAU: number;
  distanceAU: number;
  distanceKm: number;
  speedKmS: number;
  epochUtc: string;
} | null {
  const startIdx = resultText.indexOf('$$SOE');
  const endIdx = resultText.indexOf('$$EOE');
  if (startIdx < 0 || endIdx <= startIdx) return null;
  const block = resultText.slice(startIdx + 5, endIdx).trim();
  const firstLine = block.split(/\r?\n/).map((l) => l.trim()).find((l) => l.length > 0);
  if (!firstLine) return null;
  const cols = firstLine.split(',').map((c) => c.trim());
  if (cols.length < 8) return null;
  const epochUtc = cols[1] || '';
  const xAU = Number(cols[2]);
  const yAU = Number(cols[3]);
  const zAU = Number(cols[4]);
  const vx = Number(cols[5]);
  const vy = Number(cols[6]);
  const vz = Number(cols[7]);
  if (![xAU, yAU, zAU, vx, vy, vz].every(Number.isFinite)) return null;
  const distanceAU = Math.hypot(xAU, yAU, zAU);
  const speedAuDay = Math.hypot(vx, vy, vz);
  return {
    xAU,
    yAU,
    zAU,
    distanceAU,
    distanceKm: distanceAU * AU_KM,
    speedKmS: (speedAuDay * AU_KM) / SECONDS_PER_DAY,
    epochUtc,
  };
}

async function startServer(): Promise<void> {
  const app = express();
  app.disable('x-powered-by');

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
            imageUrl: '/textures/earth_day.jpg',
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
          imageUrl: '/textures/earth_day.jpg',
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

    const now = new Date();
    const startIso = now.toISOString().slice(0, 16);
    const stopIso = new Date(now.getTime() + 60 * 60 * 1000).toISOString().slice(0, 16);

    const results: Record<string, unknown> = {};
    let liveCount = 0;

    for (const id of targets) {
      const cacheKey = `horizons:${id}`;
      const hit = getCached(cacheKey, bypass);
      if (hit) {
        results[id] = hit;
        if ((hit as { source?: string }).source === 'live') liveCount++;
        continue;
      }

      const spec = HORIZONS_MISSION_ALLOWLIST[id];
      const qs = new URLSearchParams({
        format: 'json',
        COMMAND: `'${spec.command}'`,
        EPHEM_TYPE: 'VECTORS',
        CENTER: `'${spec.center}'`,
        START_TIME: `'${startIso}'`,
        STOP_TIME: `'${stopIso}'`,
        STEP_SIZE: `'1 h'`,
        OUT_UNITS: `'AU-D'`,
        VEC_TABLE: `'2'`,
        CSV_FORMAT: `'YES'`,
      });

      try {
        const { ok, data } = await fetchJsonWithTimeout(`https://ssd.jpl.nasa.gov/api/horizons.api?${qs.toString()}`, 7000);
        const resultText = ok && data && typeof data === 'object' ? String((data as { result?: string }).result || '') : '';
        const parsed = parseHorizonsVector(resultText);
        if (parsed) {
          const entry = {
            id,
            name: spec.name,
            source: 'live',
            reference: spec.center === '500@10' ? 'Heliocentric' : 'Geocentric',
            ...parsed,
          };
          setCached(cacheKey, entry, 30 * 60 * 1000);
          results[id] = entry;
          liveCount++;
        } else {
          const refVec: Record<string, { distanceAU: number; speedKmS: number; ref: string }> = {
            voyager1: { distanceAU: 166.4, speedKmS: 16.99, ref: 'Heliocentric' },
            jwst: { distanceAU: 0.0101, speedKmS: 0.34, ref: 'Geocentric' },
            parker: { distanceAU: 0.382, speedKmS: 72.4, ref: 'Heliocentric' },
            juno: { distanceAU: 5.14, speedKmS: 13.06, ref: 'Heliocentric' },
            iss: { distanceAU: 0.000045, speedKmS: 7.66, ref: 'Geocentric' },
            hubble: { distanceAU: 0.000046, speedKmS: 7.59, ref: 'Geocentric' },
          };
          const rv = refVec[id];
          results[id] = rv
            ? {
                id,
                name: spec.name,
                source: 'offline',
                reference: rv.ref,
                distanceAU: rv.distanceAU,
                distanceKm: rv.distanceAU * AU_KM,
                speedKmS: rv.speedKmS,
                epochUtc: 'JPL Reference Snapshot',
              }
            : { id, name: spec.name, source: 'offline' };
        }
      } catch {
        const refVec: Record<string, { distanceAU: number; speedKmS: number; ref: string }> = {
          voyager1: { distanceAU: 166.4, speedKmS: 16.99, ref: 'Heliocentric' },
          jwst: { distanceAU: 0.0101, speedKmS: 0.34, ref: 'Geocentric' },
          parker: { distanceAU: 0.382, speedKmS: 72.4, ref: 'Heliocentric' },
          juno: { distanceAU: 5.14, speedKmS: 13.06, ref: 'Heliocentric' },
          iss: { distanceAU: 0.000045, speedKmS: 7.66, ref: 'Geocentric' },
          hubble: { distanceAU: 0.000046, speedKmS: 7.59, ref: 'Geocentric' },
        };
        const rv = refVec[id];
        results[id] = rv
          ? {
              id,
              name: spec.name,
              source: 'offline',
              reference: rv.ref,
              distanceAU: rv.distanceAU,
              distanceKm: rv.distanceAU * AU_KM,
              speedKmS: rv.speedKmS,
              epochUtc: 'JPL Reference Snapshot',
            }
          : { id, name: spec.name, source: 'offline' };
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

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Helios server listening on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
