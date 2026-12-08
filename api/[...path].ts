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

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const url = new URL(req.url || '/', `https://${req.headers.host || 'localhost'}`);
  const pathname = url.pathname.replace(/\/+$/, '');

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
        imageUrl: '/textures/earth_day.jpg',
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

  sendJson(res, 404, { error: 'API route not found.' }, 60);
}
