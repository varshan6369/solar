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

    try {
      const apiKey = encodeURIComponent(getNasaApiKey());
      const url = `https://api.nasa.gov/neo/rest/v1/feed?start_date=${today}&end_date=${today}&api_key=${apiKey}`;
      const { ok, status, data } = await fetchJsonWithTimeout(url);
      if (!ok || !data || typeof data !== 'object') {
        res.json({
          source: 'offline',
          date: today,
          fetchedAt: new Date().toISOString(),
          message: status === 429
            ? 'NASA DEMO_KEY hourly limit reached. Configure NASA_API_KEY in server environment for higher limits.'
            : 'Live NASA NeoWs feed temporarily unavailable.',
          neos: [],
        });
        return;
      }

      const rawMap = (data as { near_earth_objects?: Record<string, unknown[]> }).near_earth_objects || {};
      const dayList = Array.isArray(rawMap[today]) ? rawMap[today] : [];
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
        message: 'Could not reach NASA NeoWs; local ephemeris remains active.',
        neos: [],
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
        res.json({
          source: 'offline',
          fetchedAt: new Date().toISOString(),
          message: status === 429 ? 'NASA DEMO_KEY rate limit reached.' : 'APOD feed temporarily unavailable.',
          apod: null,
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
        message: 'Could not reach NASA APOD.',
        apod: null,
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
          message: 'DSCOVR EPIC imagery temporarily unavailable.',
          epic: null,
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
        message: 'Could not reach DSCOVR EPIC archive.',
        epic: null,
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
          results[id] = { id, name: spec.name, source: 'offline' };
        }
      } catch {
        results[id] = { id, name: spec.name, source: 'offline' };
      }
    }

    res.json({
      source: liveCount > 0 ? 'live' : 'offline',
      fetchedAt: now.toISOString(),
      missions: results,
    });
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
