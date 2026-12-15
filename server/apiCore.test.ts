import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {
  clearApiCachesForTest,
  filterFallbackExoplanets,
  handleApiRequest,
  isSafeHttpsUrl,
  parseHorizonsVectors,
  parseJsonPreservingBigInts,
  validateTrekTileCoords,
} from './apiCore.ts';
import { TREK_LAYER_ALLOWLIST } from './catalogData.ts';

function invokeHandler(
  reqUrl: string,
  options: {
    runtime?: 'express' | 'serverless';
    wsAvailable?: boolean;
    fetchImpl?: typeof fetch;
    ip?: string;
  } = {}
): Promise<{ status: number; headers: Record<string, string>; body: string; json: () => unknown }> {
  return new Promise((resolve) => {
    const req = {
      url: reqUrl,
      headers: {
        host: 'localhost:3000',
        'x-forwarded-for': options.ip ?? '10.0.0.1',
      },
      socket: { remoteAddress: options.ip ?? '10.0.0.1' },
    } as unknown as http.IncomingMessage;

    const headers: Record<string, string> = {};
    const chunks: Buffer[] = [];
    const res = {
      statusCode: 200,
      setHeader(k: string, v: string | number | readonly string[]) {
        headers[k.toLowerCase()] = Array.isArray(v) ? v.join(', ') : String(v);
      },
      end(chunk?: unknown) {
        if (chunk !== undefined && chunk !== null) {
          chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
        }
        const body = Buffer.concat(chunks).toString('utf8');
        resolve({
          status: res.statusCode,
          headers,
          body,
          json: () => JSON.parse(body),
        });
      },
    } as unknown as http.ServerResponse;

    void handleApiRequest(req, res, {
      runtime: options.runtime ?? 'express',
      wsAvailable: options.wsAvailable ?? true,
      fetchImpl: options.fetchImpl,
    });
  });
}

describe('Unified API Core', () => {
  beforeEach(() => {
    clearApiCachesForTest();
  });

  it('reports runtime & WebSocket availability on /api/health', async () => {
    const serverlessRes = await invokeHandler('/api/health', {
      runtime: 'serverless',
      wsAvailable: false,
    });
    assert.equal(serverlessRes.status, 200);
    assert.equal(serverlessRes.headers['cache-control'], 'no-store, max-age=0');
    const body = serverlessRes.json() as { ok: boolean; runtime: string; wsAvailable: boolean };
    assert.equal(body.ok, true);
    assert.equal(body.runtime, 'serverless');
    assert.equal(body.wsAvailable, false);
  });

  it('enforces strict HTTPS + host allowlists in isSafeHttpsUrl', () => {
    assert.equal(
      isSafeHttpsUrl('https://images-assets.nasa.gov/image/PIA12345/PIA12345~thumb.jpg', ['images-assets.nasa.gov']),
      'https://images-assets.nasa.gov/image/PIA12345/PIA12345~thumb.jpg'
    );
    assert.equal(isSafeHttpsUrl('http://images-assets.nasa.gov/a.jpg', ['images-assets.nasa.gov']), null);
    assert.equal(isSafeHttpsUrl('https://evil.example.com/a.jpg', ['images-assets.nasa.gov']), null);
    assert.equal(isSafeHttpsUrl('javascript:alert(1)', ['images-assets.nasa.gov']), null);
  });

  it('preserves 64-bit Gaia source_id integers without precision loss', () => {
    const raw = '{"metadata":[{"name":"source_id"}],"data":[[4472832130942575872]]}';
    const parsed = parseJsonPreservingBigInts(raw) as { data: [[string]] };
    assert.equal(parsed.data[0][0], '4472832130942575872');
  });

  it('parses JPL Horizons CSV vector output accurately', () => {
    const sample = [
      '$$SOE',
      '2460500.5, A.D. 2024-Jul-09 00:00:00.0000, 1.0, 0.0, 0.0, 0.0, 0.017202, 0.0,',
      '$$EOE',
    ].join('\n');
    const parsed = parseHorizonsVectors(sample);
    assert.ok(parsed);
    assert.equal(parsed.distanceAU, 1.0);
    assert.ok(Math.abs(parsed.speedKmS - 29.78) < 0.2);
  });

  it('returns no-store Cache-Control when ?refresh=1 bypasses cache', async () => {
    let calls = 0;
    const mockFetch = (async () => {
      calls += 1;
      return new Response(
        JSON.stringify({
          date: '2026-12-09',
          title: `APOD #${calls}`,
          explanation: 'Test',
          media_type: 'image',
          url: 'https://apod.nasa.gov/apod/image/2612/test.jpg',
        }),
        { status: 200 }
      );
    }) as unknown as typeof fetch;

    const first = await invokeHandler('/api/nasa/apod', { fetchImpl: mockFetch });
    assert.equal(first.status, 200);
    assert.match(first.headers['cache-control'], /s-maxage=3600/);

    const bypassed = await invokeHandler('/api/nasa/apod?refresh=1', { fetchImpl: mockFetch });
    assert.equal(bypassed.status, 200);
    assert.equal(bypassed.headers['cache-control'], 'no-store, max-age=0');
  });

  it('uses clean offline copy without sandbox wording or hardcoded 2025-05-01 date on NEO fallback', async () => {
    const requestedUrls: string[] = [];
    const mockFetch = (async (url: string | URL) => {
      requestedUrls.push(String(url));
      return new Response('rate limited', { status: 429 });
    }) as unknown as typeof fetch;

    const res = await invokeHandler('/api/nasa/neos', { fetchImpl: mockFetch });
    assert.equal(res.status, 200);
    assert.equal(requestedUrls.length, 1);
    assert.equal(requestedUrls.some((u) => u.includes('2025-05-01')), false);

    const json = res.json() as { source: string; message: string; neos: unknown[] };
    assert.equal(json.source, 'offline');
    assert.equal(json.message.includes('sandbox'), false);
    assert.ok(json.neos.length > 0);
  });

  it('validates Trek WMTS bounds and separates tile burst rate limits from general API limits', async () => {
    const moon = TREK_LAYER_ALLOWLIST['moon-albedo'];
    assert.equal(validateTrekTileCoords(moon, 0, 0, 0), true);
    assert.equal(validateTrekTileCoords(moon, 0, 0, 1), true);
    assert.equal(validateTrekTileCoords(moon, 0, 1, 0), false);
    assert.equal(validateTrekTileCoords(moon, 99, 0, 0), false);

    const mockFetch = (async () =>
      new Response(new Uint8Array([0xff, 0xd8, 0xff]), { status: 200 })) as unknown as typeof fetch;

    // Simulate a 130-tile burst (>120 general limit, well within 600 Trek tile limit)
    for (let i = 0; i < 130; i++) {
      const tileRes = await invokeHandler('/api/trek/tile/moon-albedo/0/0/0', {
        fetchImpl: mockFetch,
        ip: '198.51.100.42',
      });
      assert.equal(tileRes.status, 200);
    }

    // General API bucket for the same IP remains untouched!
    const exoRes = await invokeHandler('/api/exoplanets?filter=habitable', {
      fetchImpl: (async () => new Response('offline', { status: 503 })) as unknown as typeof fetch,
      ip: '198.51.100.42',
    });
    assert.equal(exoRes.status, 200);
    const exoBody = exoRes.json() as { source: string; planets: Array<{ name: string }> };
    assert.equal(exoBody.source, 'fallback');
    assert.ok(exoBody.planets.length > 0);
    assert.ok(filterFallbackExoplanets('habitable', '', 5).length > 0);
  });

  it('preserves /api prefix when mounted via Express app.use("/api", ...)', async () => {
    const expressMod = await import('express');
    const app = expressMod.default();
    app.use('/api', (req, res) => {
      void handleApiRequest(req, res, {
        runtime: 'express',
        wsAvailable: true,
        wsStats: () => ({ activeRooms: 0, activePeers: 0 }),
      });
    });
    const srv = http.createServer(app);
    await new Promise<void>((resolve) => srv.listen(0, '127.0.0.1', () => resolve()));
    try {
      const addr = srv.address();
      assert.ok(addr && typeof addr === 'object');
      const res = await fetch(`http://127.0.0.1:${addr.port}/api/health`);
      assert.equal(res.status, 200);
      const data = (await res.json()) as { ok: boolean; runtime: string; wsAvailable: boolean };
      assert.equal(data.ok, true);
      assert.equal(data.runtime, 'express');
      assert.equal(data.wsAvailable, true);
    } finally {
      await new Promise<void>((resolve) => srv.close(() => resolve()));
    }
  });

  it('safely handles malformed Host headers and bad URLs without crashing', async () => {
    const res = await new Promise<{ status: number; body: string }>((resolve) => {
      const req = {
        url: 'http://[invalid-url',
        headers: { host: 'bad host with spaces' },
        socket: { remoteAddress: '10.0.0.2' },
      } as unknown as http.IncomingMessage;
      const chunks: Buffer[] = [];
      const mockResObj = {
        statusCode: 200,
        headersSent: false,
        writableEnded: false,
        setHeader() {},
        end(chunk?: unknown) {
          if (chunk !== undefined) chunks.push(Buffer.from(String(chunk)));
          mockResObj.writableEnded = true;
          resolve({ status: mockResObj.statusCode, body: Buffer.concat(chunks).toString('utf8') });
        },
      };
      void handleApiRequest(req, mockResObj as unknown as http.ServerResponse, {
        runtime: 'serverless',
        wsAvailable: false,
      });
    });
    assert.ok(res.status === 400 || res.status === 404);
    assert.doesNotThrow(() => JSON.parse(res.body));
  });

  it('catches unexpected synchronous throws inside handler and returns safe JSON 500', async () => {
    const res = await new Promise<{ status: number; body: string }>((resolve) => {
      const req = {
        url: '/api/health',
        headers: { host: 'localhost:3000' },
        socket: { remoteAddress: '10.0.0.3' },
      } as unknown as http.IncomingMessage;
      const chunks: Buffer[] = [];
      const mockResObj = {
        statusCode: 200,
        headersSent: false,
        writableEnded: false,
        setHeader() {},
        end(chunk?: unknown) {
          if (chunk !== undefined) chunks.push(Buffer.from(String(chunk)));
          mockResObj.writableEnded = true;
          resolve({ status: mockResObj.statusCode, body: Buffer.concat(chunks).toString('utf8') });
        },
      };
      void handleApiRequest(req, mockResObj as unknown as http.ServerResponse, {
        runtime: 'serverless',
        wsAvailable: false,
        wsStats: () => {
          throw new Error('boom-secret-detail');
        },
      });
    });
    assert.equal(res.status, 500);
    assert.ok(!res.body.includes('boom-secret-detail'));
    const parsed = JSON.parse(res.body) as { error: string; errorId: string };
    assert.equal(parsed.error, 'Internal server error.');
    assert.ok(typeof parsed.errorId === 'string' && parsed.errorId.startsWith('api-'));
  });
});
