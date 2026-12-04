import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';

describe('Workers API', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it('rejects invalid stations without sending a TDX request', async () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    vi.stubGlobal('caches', { default: { match: async () => undefined } });
    const worker = (await import('../src/worker/index')).default;
    const response = await worker.fetch(new Request('https://example.test/api/rail/live?station=../../bad'), {}, { waitUntil() {} });
    expect(response.status).toBe(400);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('answers /api/ping without cache or upstream requests', async () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    vi.stubGlobal('caches', { default: { match: vi.fn(), put: vi.fn() } });
    const worker = (await import('../src/worker/index')).default;
    const response = await worker.fetch(new Request('https://example.test/api/ping?diagnostic=x'), {}, { waitUntil() {} });
    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(await response.json()).toEqual({ status: 'ok', source: 'cloudflare-worker' });
    expect(fetch).not.toHaveBeenCalled();
    expect((globalThis as unknown as { caches: { default: { match: ReturnType<typeof vi.fn> } } }).caches.default.match).not.toHaveBeenCalled();
  });

  it('returns a clear error without configured CWA credentials', async () => {
    vi.stubGlobal('caches', { default: { match: async () => undefined } });
    const worker = (await import('../src/worker/index')).default;
    const response = await worker.fetch(new Request('https://example.test/api/rain'), {}, { waitUntil() {} });
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: '尚未設定 CWA API Key。' });
  });

  it('does not reveal a configured CWA key in the response', async () => {
    const fetch = vi.fn(async () => Response.json({ records: { Station: [{
      StationId: 'A', StationName: '測站', GeoInfo: {}, RainfallElement: {},
    }] } }));
    vi.stubGlobal('fetch', fetch);
    vi.stubGlobal('caches', { default: { match: async () => undefined, put: async () => {} } });
    const worker = (await import('../src/worker/index')).default;
    const response = await worker.fetch(new Request('https://example.test/api/rain'), { CWA_API_KEY: 'test-secret' }, { waitUntil() {} });
    expect(response.status).toBe(200);
    expect(await response.text()).not.toContain('test-secret');
    expect(fetch).toHaveBeenCalledOnce();
  });

  it('downloads ChatGPT rain data and reuses a cache entry younger than 10 minutes', async () => {
    const now = new Date('2026-12-04T10:00:00Z');
    vi.useFakeTimers();
    vi.setSystemTime(now);
    const fetch = vi.fn(async () => Response.json({ records: { Station: [{
      StationId: 'A', StationName: '測站', ObsTime: { DateTime: '2026-12-04T17:59:00+08:00' },
      GeoInfo: {}, RainfallElement: { Past10Min: { Precipitation: 1.5 } },
    }] } }));
    const saved = new Map<string, Response>();
    vi.stubGlobal('fetch', fetch);
    vi.stubGlobal('caches', { default: {
      match: async (key: Request) => saved.get(key.url)?.clone(),
      put: async (key: Request, response: Response) => { saved.set(key.url, response); },
      delete: async (key: Request) => saved.delete(key.url),
    } });
    const worker = (await import('../src/worker/index')).default;
    const pending: Promise<unknown>[] = [];
    const ctx = { waitUntil(promise: Promise<unknown>) { pending.push(promise); } };
    const env = { CWA_API_KEY: 'test-secret' };
    const first = await worker.fetch(new Request('https://example.test/api/chatgpt/rain'), env, ctx);
    await Promise.all(pending);
    vi.setSystemTime(new Date(now.valueOf() + 9 * 60_000));
    const second = await worker.fetch(new Request('https://example.test/api/chatgpt/rain'), env, ctx);
    expect(first.headers.get('Content-Disposition')).toBe('attachment; filename="taiwan-rain-status.json"');
    expect(first.headers.get('X-Cache')).toBe('MISS');
    expect(second.headers.get('X-Cache')).toBe('HIT');
    expect(await first.json()).toMatchObject({
      stationCount: 1,
      cacheHit: false,
      fetchedAt: now.toISOString(),
      expiresAt: new Date(now.valueOf() + 10 * 60_000).toISOString(),
      data: [{ id: 'A', amounts: { '10 分鐘': 1.5 } }],
    });
    expect(await second.json()).toMatchObject({ stationCount: 1, cacheHit: true, fetchedAt: now.toISOString() });
    expect(fetch).toHaveBeenCalledOnce();
  });

  it('refreshes ChatGPT rain data once the cache reaches 10 minutes', async () => {
    const fetchedAt = '2026-12-04T09:50:00.000Z';
    const stale = new Response(JSON.stringify({
      data: [{ id: 'old' }], fetchedAt, expiresAt: '2026-12-04T10:00:00.000Z',
      cacheHit: false, stationCount: 1,
    }));
    const cacheDelete = vi.fn(async () => true);
    const fetch = vi.fn(async () => Response.json({ records: { Station: [{
      StationId: 'new', StationName: '新測站', GeoInfo: {}, RainfallElement: {},
    }] } }));
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-04T10:00:00.000Z'));
    vi.stubGlobal('fetch', fetch);
    vi.stubGlobal('caches', { default: {
      match: async () => stale.clone(),
      put: async () => {},
      delete: cacheDelete,
    } });
    const worker = (await import('../src/worker/index')).default;
    const response = await worker.fetch(new Request('https://example.test/api/chatgpt/rain?stationID=new'),
      { CWA_API_KEY: 'test-secret' }, { waitUntil() {} });
    expect(cacheDelete).toHaveBeenCalledOnce();
    expect(fetch).toHaveBeenCalledOnce();
    expect(await response.json()).toMatchObject({ stationCount: 1, cacheHit: false, data: [{ id: 'new' }] });
    expect(response.headers.has('Content-Disposition')).toBe(false);
  });

  it('filters station requests after caching all stations and keeps full downloads intact', async () => {
    const fetch = vi.fn(async () => Response.json({ records: { Station: [
      { StationId: '466920', StationName: '臺北', GeoInfo: {}, RainfallElement: { Past10Min: { Precipitation: 1.5 } } },
      { StationId: 'C1I230', StationName: '九份二山', GeoInfo: {}, RainfallElement: {} },
    ] } }));
    const saved = new Map<string, Response>();
    vi.stubGlobal('fetch', fetch);
    vi.stubGlobal('caches', { default: {
      match: async (key: Request) => saved.get(key.url)?.clone(),
      put: async (key: Request, response: Response) => { saved.set(key.url, response); },
    } });
    const worker = (await import('../src/worker/index')).default;
    const pending: Promise<unknown>[] = [];
    const ctx = { waitUntil(promise: Promise<unknown>) { pending.push(promise); } };
    const env = { CWA_API_KEY: 'test-secret' };
    const base = 'https://example.test/api/chatgpt/rain';
    const first = await worker.fetch(new Request(`${base}?stationID=466920`), env, ctx);
    await Promise.all(pending);
    expect(first.status).toBe(200);
    expect(first.headers.get('Content-Type')).toBe('application/json; charset=utf-8');
    expect(first.headers.has('Content-Disposition')).toBe(false);
    const content = await first.text();
    expect(content.length).toBeLessThan(100_000);
    expect(content).not.toContain('test-secret');
    const body = JSON.parse(content);
    expect(body).toMatchObject({ cacheHit: false, stationCount: 1, data: [
      { id: '466920', name: '臺北', amounts: { '10 分鐘': 1.5 } },
    ] });
    expect(body.data).toHaveLength(1);
    const second = await worker.fetch(new Request(`${base}?stationID=C1I230`), {}, ctx);
    expect(second.status).toBe(200);
    expect(second.headers.get('X-Cache')).toBe('HIT');
    expect(second.headers.get('Content-Disposition')).toBeNull();
    const secondBody = await second.json();
    expect(secondBody).toMatchObject({ cacheHit: true, stationCount: 1, fetchedAt: body.fetchedAt, data: [{ id: 'C1I230' }] });
    expect(secondBody.data).toHaveLength(1);
    const full = await worker.fetch(new Request(base), env, ctx);
    expect(full.headers.get('Content-Disposition')).toBe('attachment; filename="taiwan-rain-status.json"');
    const fullBody = await full.json();
    expect(fullBody.stationCount).toBe(2);
    expect(fullBody.data.map((station: { id: string }) => station.id)).toEqual(['466920', 'C1I230']);
    expect([...saved.keys()]).toEqual([base]);
    expect(fetch).toHaveBeenCalledOnce();
  });

  it.each(['', ' ', '../../bad', 'A'.repeat(31), '466920&stationID=C1I230'])(
    'rejects invalid or repeated rain stationID %j before accessing the cache or upstream',
    async stationId => {
      const fetch = vi.fn();
      const match = vi.fn();
      vi.stubGlobal('fetch', fetch);
      vi.stubGlobal('caches', { default: { match } });
      const worker = (await import('../src/worker/index')).default;
      const response = await worker.fetch(new Request(`https://example.test/api/chatgpt/rain?stationID=${stationId}`),
        {}, { waitUntil() {} });
      expect(response.status).toBe(400);
      expect(response.headers.get('Cache-Control')).toBe('no-store');
      expect(await response.json()).toEqual({ error: '雨量站代碼無效。' });
      expect(fetch).not.toHaveBeenCalled();
      expect(match).not.toHaveBeenCalled();
    },
  );

  it('returns 404 for an unknown or mismatched-case station without refetching a fresh cache', async () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    vi.stubGlobal('caches', { default: { match: async () => Response.json({
      data: [{ id: 'C1I230', name: '九份二山' }],
      fetchedAt: new Date().toISOString(), stationCount: 1,
    }) } });
    const worker = (await import('../src/worker/index')).default;
    for (const id of ['unknown', 'c1i230']) {
      const response = await worker.fetch(new Request(`https://example.test/api/chatgpt/rain?stationID=${id}`),
        {}, { waitUntil() {} });
      expect(response.status).toBe(404);
      expect(response.headers.get('Cache-Control')).toBe('no-store');
      expect(response.headers.has('Content-Disposition')).toBe(false);
      expect(await response.json()).toEqual({ error: '找不到雨量站。' });
    }
    expect(fetch).not.toHaveBeenCalled();
  });

  it('caches the full successful upstream dataset even when the requested station is unknown', async () => {
    const fetch = vi.fn(async () => Response.json({ records: { Station: [
      { StationId: '466920', StationName: '臺北' },
    ] } }));
    const put = vi.fn(async (_key: Request, _response: Response) => {});
    vi.stubGlobal('fetch', fetch);
    vi.stubGlobal('caches', { default: { match: async () => undefined, put } });
    const worker = (await import('../src/worker/index')).default;
    const response = await worker.fetch(new Request('https://example.test/api/chatgpt/rain?stationID=unknown'),
      { CWA_API_KEY: 'test-secret' }, { waitUntil() {} });
    expect(response.status).toBe(404);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(put).toHaveBeenCalledOnce();
    const [key, cached] = put.mock.calls[0];
    expect(key.url).toBe('https://example.test/api/chatgpt/rain');
    expect(cached.status).toBe(200);
    expect(await cached.json()).toMatchObject({ data: [{ id: '466920' }], stationCount: 1 });
  });

  it.each([429, 500])('does not cache upstream errors for single-station queries (HTTP %i)', async status => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status })));
    const put = vi.fn();
    vi.stubGlobal('caches', { default: { match: async () => undefined, put } });
    const worker = (await import('../src/worker/index')).default;
    const response = await worker.fetch(new Request('https://example.test/api/chatgpt/rain?stationID=466920'),
      { CWA_API_KEY: 'test-secret' }, { waitUntil() {} });
    expect(response.status).toBe(status === 429 ? 429 : 502);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(response.headers.has('Content-Disposition')).toBe(false);
    expect(put).not.toHaveBeenCalled();
  });

  it('finds station IDs by name, location or ID and shares the full cache with rainfall queries', async () => {
    const fetch = vi.fn(async () => Response.json({ records: { Station: [
      { StationId: '466920', StationName: '臺北', GeoInfo: { CountyName: '臺北市', TownName: '中正區' } },
      { StationId: 'C1I230', StationName: '九份二山', GeoInfo: { CountyName: '南投縣', TownName: '國姓鄉' } },
      { StationId: '466900', StationName: '淡水', GeoInfo: { CountyName: '新北市', TownName: '淡水區' } },
    ] } }));
    const saved = new Map<string, Response>();
    vi.stubGlobal('fetch', fetch);
    vi.stubGlobal('caches', { default: {
      match: async (key: Request) => saved.get(key.url)?.clone(),
      put: async (key: Request, response: Response) => { saved.set(key.url, response); },
    } });
    const worker = (await import('../src/worker/index')).default;
    const pending: Promise<unknown>[] = [];
    const ctx = { waitUntil(promise: Promise<unknown>) { pending.push(promise); } };
    const base = 'https://example.test/api/chatgpt/rain';
    const first = await worker.fetch(new Request(`${base}/stations?q=${encodeURIComponent('台北')}`),
      { CWA_API_KEY: 'test-secret' }, ctx);
    await Promise.all(pending);
    expect(first.status).toBe(200);
    expect(first.headers.get('Content-Type')).toBe('application/json; charset=utf-8');
    expect(first.headers.has('Content-Disposition')).toBe(false);
    const body = await first.json();
    expect(body).toMatchObject({ totalMatches: 1, truncated: false, cacheHit: false });
    expect(body.stations).toEqual([{
      id: '466920', name: '臺北', county: '臺北市', town: '中正區',
      rainUrl: 'https://example.test/api/chatgpt/rain?stationID=466920',
    }]);
    const rain = await worker.fetch(new Request(body.stations[0].rainUrl), {}, ctx);
    expect(await rain.json()).toMatchObject({
      data: [{ id: '466920', name: '臺北' }], stationCount: 1, cacheHit: true, fetchedAt: body.fetchedAt,
    });
    for (const [query, expected] of [
      ['  南投  ', ['C1I230']], ['國姓', ['C1I230']], ['c1i', ['C1I230']],
      ['淡水', ['466900']], ['NO-MATCH', []],
    ] as const) {
      const response = await worker.fetch(new Request(`${base}/stations?q=${encodeURIComponent(query)}`), {}, ctx);
      expect(response.status).toBe(200);
      expect(response.headers.get('X-Cache')).toBe('HIT');
      const result = await response.json();
      expect(result.stations.map((station: { id: string }) => station.id)).toEqual(expected);
      expect(result).toMatchObject({
        totalMatches: expected.length, truncated: false, cacheHit: true,
        fetchedAt: body.fetchedAt, expiresAt: body.expiresAt,
      });
    }
    const full = await worker.fetch(new Request(base), {}, ctx);
    expect(full.headers.get('Content-Disposition')).toContain('attachment');
    expect(await full.json()).toMatchObject({ stationCount: 3, cacheHit: true });
    expect([...saved.keys()]).toEqual([base]);
    expect(fetch).toHaveBeenCalledOnce();
  });

  it.each([50, 51])('bounds compact station search results with explicit truncation for %i matches', async count => {
    const data = Array.from({ length: count }, (_, index) => ({
      id: `TEST${index}`, name: `測站${index}`, county: '臺北市', town: '中正區',
      amounts: { '10 分鐘': 0 }, observedAt: new Date().toISOString(),
    }));
    vi.stubGlobal('caches', { default: { match: async () => Response.json({
      data, fetchedAt: new Date().toISOString(), stationCount: count,
    }) } });
    const worker = (await import('../src/worker/index')).default;
    const response = await worker.fetch(new Request(`https://example.test/api/chatgpt/rain/stations?q=${encodeURIComponent('臺北')}`),
      {}, { waitUntil() {} });
    expect(response.status).toBe(200);
    const content = await response.text();
    expect(content.length).toBeLessThan(100_000);
    const body = JSON.parse(content);
    expect(body.totalMatches).toBe(count);
    expect(body.truncated).toBe(count > 50);
    expect(body.stations).toHaveLength(50);
    expect(body.stations[0]).toEqual({
      id: 'TEST0', name: '測站0', county: '臺北市', town: '中正區',
      rainUrl: 'https://example.test/api/chatgpt/rain?stationID=TEST0',
    });
    expect(body.page).toBe(1);
    expect(body.totalPages).toBe(Math.ceil(count / 50));
    if (count === 50) {
      expect(body.next).toBeNull();
    } else {
      const next = new URL(body.next);
      expect(next.origin + next.pathname).toBe('https://example.test/api/chatgpt/rain/stations');
      expect(next.searchParams.get('q')).toBe('臺北');
      expect(next.searchParams.get('page')).toBe('2');
      const last = await worker.fetch(new Request(body.next), {}, { waitUntil() {} });
      expect(await last.json()).toMatchObject({
        stations: [{ id: 'TEST50' }], totalMatches: 51, page: 2, totalPages: 2, next: null,
      });
    }
  });

  it('lists every station by following ASCII next URLs without q and preserves the shared rain cache', async () => {
    const source = Array.from({ length: 101 }, (_, index) => ({
      StationId: `S${String(100 - index).padStart(3, '0')}`,
      StationName: `測站${index}`,
      GeoInfo: { CountyName: '臺北市', TownName: '中正區' },
      RainfallElement: { Past10Min: { Precipitation: index } },
    }));
    const fetch = vi.fn(async () => Response.json({ records: { Station: source } }));
    const saved = new Map<string, Response>();
    vi.stubGlobal('fetch', fetch);
    vi.stubGlobal('caches', { default: {
      match: async (key: Request) => saved.get(key.url)?.clone(),
      put: async (key: Request, response: Response) => { saved.set(key.url, response); },
    } });
    const worker = (await import('../src/worker/index')).default;
    const pending: Promise<unknown>[] = [];
    const ctx = { waitUntil(promise: Promise<unknown>) { pending.push(promise); } };
    const base = 'https://example.test/api/chatgpt/rain';
    const first = await worker.fetch(new Request(`${base}/stations`), { CWA_API_KEY: 'test-secret' }, ctx);
    await Promise.all(pending);
    expect(first.status).toBe(200);
    expect(first.headers.get('Content-Type')).toBe('application/json; charset=utf-8');
    expect(first.headers.has('Content-Disposition')).toBe(false);
    let response = first;
    const ids: string[] = [];
    let fetchedAt: string | undefined;
    for (let page = 1; page <= 3; page++) {
      const content = await response.text();
      expect(content.length).toBeLessThan(100_000);
      expect(content).not.toContain('test-secret');
      const body = JSON.parse(content);
      expect(body).toMatchObject({
        page, pageSize: 50, totalPages: 3, totalMatches: 101, cacheHit: page > 1,
      });
      expect(body.stations).toHaveLength(page < 3 ? 50 : 1);
      expect(Object.keys(body.stations[0]).sort()).toEqual(['county', 'id', 'name', 'rainUrl', 'town']);
      ids.push(...body.stations.map((station: { id: string }) => station.id));
      if (page === 1) fetchedAt = body.fetchedAt;
      expect(body.fetchedAt).toBe(fetchedAt);
      if (page < 3) {
        expect(body.next).toBe(`${base}/stations?page=${page + 1}`);
        expect(body.next).toMatch(/^[\x00-\x7f]+$/);
        response = await worker.fetch(new Request(body.next), {}, ctx);
        expect(response.status).toBe(200);
      } else {
        expect(body.next).toBeNull();
      }
    }
    expect(ids).toEqual(source.map(station => station.StationId));
    expect(new Set(ids).size).toBe(101);
    const explicitFirst = await worker.fetch(new Request(`${base}/stations?page=1`), {}, ctx);
    const firstBody = await explicitFirst.json();
    expect(firstBody).toMatchObject({ page: 1, cacheHit: true });
    expect(firstBody.stations.map((station: { id: string }) => station.id)).toEqual(ids.slice(0, 50));
    for (const page of [4, Number.MAX_SAFE_INTEGER]) {
      const beyond = await worker.fetch(new Request(`${base}/stations?page=${page}`), {}, ctx);
      expect(beyond.status).toBe(200);
      expect(await beyond.json()).toMatchObject({ stations: [], page, totalPages: 3, totalMatches: 101, next: null });
    }
    const rain = await worker.fetch(new Request(`${base}?stationID=${ids[100]}`), {}, ctx);
    expect(await rain.json()).toMatchObject({
      data: [{ id: ids[100], amounts: { '10 分鐘': 100 } }], stationCount: 1, cacheHit: true, fetchedAt,
    });
    const full = await worker.fetch(new Request(base), {}, ctx);
    expect(full.headers.get('Content-Disposition')).toContain('attachment');
    expect(await full.json()).toMatchObject({ stationCount: 101, cacheHit: true });
    expect([...saved.keys()]).toEqual([base]);
    expect(fetch).toHaveBeenCalledOnce();
  });

  it('returns every station as compact text from one ASCII URL using the shared 10-minute cache', async () => {
    const source = Array.from({ length: 1400 }, (_, index) => ({
      StationId: `S${String(index).padStart(5, '0')}`,
      StationName: index === 7 ? '麥寮,測站' : `測站名稱${index}`,
      ObsTime: { DateTime: '2026-12-05T11:50:00+08:00' },
      GeoInfo: { CountyName: '雲林縣', TownName: '麥寮鄉' },
      RainfallElement: { Past10Min: { Precipitation: 0.5 }, Past1hr: { Precipitation: 12.5 }, Past24hr: { Precipitation: -998 } },
    }));
    const fetch = vi.fn(async () => Response.json({ records: { Station: source } }));
    const saved = new Map<string, Response>();
    vi.stubGlobal('fetch', fetch);
    vi.stubGlobal('caches', { default: {
      match: async (key: Request) => saved.get(key.url)?.clone(),
      put: async (key: Request, response: Response) => { saved.set(key.url, response); },
    } });
    const worker = (await import('../src/worker/index')).default;
    const pending: Promise<unknown>[] = [];
    const ctx = { waitUntil(promise: Promise<unknown>) { pending.push(promise); } };
    const base = 'https://example.test/api/chatgpt/rain';
    const first = await worker.fetch(new Request(`${base}/all`), { CWA_API_KEY: 'test-secret' }, ctx);
    await Promise.all(pending);
    expect(first.status).toBe(200);
    expect(first.headers.get('Content-Type')).toBe('text/plain; charset=utf-8');
    expect(first.headers.get('X-Cache')).toBe('MISS');
    expect(first.headers.has('Content-Disposition')).toBe(false);
    const content = await first.text();
    expect(content.length).toBeLessThan(100_000);
    expect(content).not.toContain('test-secret');
    const lines = content.trimEnd().split('\n');
    expect(lines[1]).toContain('stations=1400');
    expect(lines[2]).toBe('id,name,area,time,10min,1hr,24hr');
    expect(lines).toHaveLength(1403);
    expect(lines[3]).toBe('S00000,測站名稱0,雲林縣麥寮鄉,11:50,0.5,12.5,-');
    expect(lines[10]).toBe('S00007,麥寮 測站,雲林縣麥寮鄉,11:50,0.5,12.5,-');
    const second = await worker.fetch(new Request(`${base}/all`), {}, ctx);
    expect(second.headers.get('X-Cache')).toBe('HIT');
    expect(await second.text()).toContain('S01399,');
    const rain = await worker.fetch(new Request(`${base}?stationID=S00007`), {}, ctx);
    expect(await rain.json()).toMatchObject({ data: [{ id: 'S00007' }], cacheHit: true });
    expect([...saved.keys()]).toEqual([base]);
    expect(fetch).toHaveBeenCalledOnce();
  });

  it.each(['', '0', '-1', '1.5', '2e1', '9007199254740992', '1&page=2', 'abc', '01'])(
    'rejects invalid directory page %j before cache access',
    async page => {
      const fetch = vi.fn();
      const match = vi.fn();
      vi.stubGlobal('fetch', fetch);
      vi.stubGlobal('caches', { default: { match } });
      const worker = (await import('../src/worker/index')).default;
      const response = await worker.fetch(new Request(`https://example.test/api/chatgpt/rain/stations?page=${page}`),
        {}, { waitUntil() {} });
      expect(response.status).toBe(400);
      expect(response.headers.get('Cache-Control')).toBe('no-store');
      expect(await response.json()).toHaveProperty('error');
      expect(fetch).not.toHaveBeenCalled();
      expect(match).not.toHaveBeenCalled();
    },
  );

  it.each(['?q=', '?q=%20', `?q=${'A'.repeat(81)}`, '?q=A&q=B', '?q=foo%00bar', '?q=foo%0Abar'])(
    'rejects invalid station searches before cache access (%s)',
    async query => {
      const fetch = vi.fn();
      const match = vi.fn();
      vi.stubGlobal('fetch', fetch);
      vi.stubGlobal('caches', { default: { match } });
      const worker = (await import('../src/worker/index')).default;
      const response = await worker.fetch(new Request(`https://example.test/api/chatgpt/rain/stations${query}`),
        {}, { waitUntil() {} });
      expect(response.status).toBe(400);
      expect(response.headers.get('Cache-Control')).toBe('no-store');
      expect(await response.json()).toHaveProperty('error');
      expect(fetch).not.toHaveBeenCalled();
      expect(match).not.toHaveBeenCalled();
    },
  );

  it('refreshes an expired shared dataset when listing the station directory', async () => {
    const fetchedAt = new Date(Date.now() - 600_000).toISOString();
    const fetch = vi.fn(async () => Response.json({ records: { Station: [
      { StationId: '466920', StationName: '臺北', GeoInfo: { CountyName: '臺北市', TownName: '中正區' } },
    ] } }));
    const put = vi.fn(async (_key: Request, _response: Response) => {});
    const cacheDelete = vi.fn(async () => true);
    vi.stubGlobal('fetch', fetch);
    vi.stubGlobal('caches', { default: {
      match: async () => Response.json({ data: [], fetchedAt, stationCount: 0 }),
      put, delete: cacheDelete,
    } });
    const worker = (await import('../src/worker/index')).default;
    const response = await worker.fetch(new Request('https://example.test/api/chatgpt/rain/stations?page=1'),
      { CWA_API_KEY: 'test-secret' }, { waitUntil() {} });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ stations: [{ id: '466920' }], totalMatches: 1, cacheHit: false });
    expect(cacheDelete).toHaveBeenCalledOnce();
    expect(fetch).toHaveBeenCalledOnce();
    expect(put).toHaveBeenCalledOnce();
    const [key, cached] = put.mock.calls[0];
    expect(key.url).toBe('https://example.test/api/chatgpt/rain');
    expect(await cached.json()).toMatchObject({ data: [{ id: '466920', amounts: expect.any(Object) }], stationCount: 1 });
  });

  it('returns a non-cacheable error when station search cannot fetch an unconfigured CWA source', async () => {
    const put = vi.fn();
    vi.stubGlobal('caches', { default: { match: async () => undefined, put } });
    const worker = (await import('../src/worker/index')).default;
    const response = await worker.fetch(new Request('https://example.test/api/chatgpt/rain/stations?q=466920'),
      {}, { waitUntil() {} });
    expect(response.status).toBe(503);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(await response.json()).toEqual({ error: '尚未設定 CWA API Key。' });
    expect(put).not.toHaveBeenCalled();
  });

  it('documents the downloadable rain endpoint for ChatGPT Actions', () => {
    const schema = JSON.parse(readFileSync(new URL('../public/openapi.json', import.meta.url), 'utf8'));
    expect(schema.openapi).toBe('3.1.0');
    expect(schema.servers[0].url).toBe('https://rewolf.36120312.xyz');
    expect(schema.paths['/api/chatgpt/rain'].get).toMatchObject({
      operationId: 'getTaiwanRainStatus',
      parameters: [{ name: 'stationID', in: 'query', required: false, schema: { type: 'string' } }],
      responses: {
        400: { description: expect.any(String) },
        404: { description: expect.any(String) },
      },
    });
    expect(schema.paths['/api/chatgpt/rain'].get).toMatchObject({
      responses: { 200: { content: { 'application/json': { schema: { $ref: '#/components/schemas/RainDownload' } } } } },
    });
    expect(schema.paths['/api/chatgpt/rain/stations'].get).toMatchObject({
      operationId: 'searchTaiwanRainStations',
      parameters: [
        { name: 'q', in: 'query', required: false, schema: { type: 'string', minLength: 1, maxLength: 80 } },
        { name: 'page', in: 'query', required: false, schema: { type: 'integer', minimum: 1, default: 1 } },
      ],
      responses: {
        200: { content: { 'application/json': { schema: { $ref: '#/components/schemas/RainStationSearch' } } } },
        400: { description: expect.any(String) },
      },
    });
    expect(schema.components.schemas.RainStationSearch.properties.stations.maxItems).toBe(50);
    expect(schema.components.schemas.RainStationSearch.required).toEqual(expect.arrayContaining(['page', 'pageSize', 'totalPages', 'next']));
    expect(schema.components.schemas.RainStationSearch.properties.next).toMatchObject({ type: ['string', 'null'], format: 'uri' });
    expect(schema.info.description).toContain('10 minutes');
  });

  it('reuses a city route response regardless of irrelevant query parameters', async () => {
    const fetch = vi.fn(async (input: string | URL | Request) => {
      if (String(input).includes('/token')) return Response.json({ access_token: 'test-token', expires_in: 300 });
      return Response.json([{ RouteName: { Zh_tw: '紅5' }, DepartureStopNameZh: '起點', DestinationStopNameZh: '終點' }]);
    });
    const saved = new Map<string, Response>();
    vi.stubGlobal('fetch', fetch);
    vi.stubGlobal('caches', { default: {
      match: async (key: Request) => saved.get(key.url)?.clone(),
      put: async (key: Request, response: Response) => { saved.set(key.url, response); },
    } });
    const worker = (await import('../src/worker/index')).default;
    const pending: Promise<unknown>[] = [];
    const ctx = { waitUntil(promise: Promise<unknown>) { pending.push(promise); } };
    const env = { TDX_CLIENT_ID: 'test-id', TDX_CLIENT_SECRET: 'test-secret' };
    const first = await worker.fetch(new Request('https://example.test/api/bus/routes?city=Taipei&q=紅'), env, ctx);
    await Promise.all(pending);
    const second = await worker.fetch(new Request('https://example.test/api/bus/routes?extra=1&city=Taipei&q=5'), env, ctx);
    expect(await first.json()).toMatchObject({ data: [{ name: '紅5' }] });
    expect(await second.json()).toMatchObject({ data: [{ name: '紅5' }] });
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('returns only the selected bus route with its subroute and route-level ETA', async () => {
    const stop = { StopUID: 'A', StopName: { Zh_tw: '車站' }, StopSequence: 1 };
    const fetch = vi.fn(async (input: string | URL | Request) => {
      if (String(input).includes('/token')) return Response.json({ access_token: 'test-token', expires_in: 300 });
      if (String(input).includes('/StopOfRoute/')) return Response.json([
        { RouteName: { Zh_tw: '紅50' }, SubRouteUID: 'wrong', Direction: 0, Stops: [stop] },
        { RouteName: { Zh_tw: '紅5' }, SubRouteUID: 'main', SubRouteName: { Zh_tw: '紅5' }, Direction: 0, Stops: [stop] },
      ]);
      return Response.json([{ RouteName: { Zh_tw: '紅5' }, Direction: 0, StopUID: 'A', EstimateTime: 120 }]);
    });
    vi.stubGlobal('fetch', fetch);
    vi.stubGlobal('caches', { default: {
      match: async (key: Request) => new URL(key.url).searchParams.has('_schema')
        ? undefined : Response.json({ data: [{ id: 'old-cache' }] }),
      put: async () => {},
    } });
    const worker = (await import('../src/worker/index')).default;
    const response = await worker.fetch(new Request('https://example.test/api/bus/stops?city=Taipei&route=%E7%B4%855'),
      { TDX_CLIENT_ID: 'test-id', TDX_CLIENT_SECRET: 'test-secret' }, { waitUntil() {} });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ data: [
      { subRouteId: 'uid:main', subRouteName: '紅5', etaSeconds: 120, etaScope: 'route' },
    ] });
  });

  it('rejects an incomplete backup pair even when a cached result exists', async () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    vi.stubGlobal('caches', { default: { match: async () => Response.json({ data: [] }) } });
    const worker = (await import('../src/worker/index')).default;
    const response = await worker.fetch(new Request('https://example.test/api/rail/stations'), {
      TDX_CLIENT_ID: 'primary', TDX_CLIENT_SECRET: 'secret', TDX_CLIENT_ID_2: 'incomplete',
    }, { waitUntil() {} });
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: 'TDX 第 3 組憑證設定不完整。' });
    expect(fetch).not.toHaveBeenCalled();
  });

  it('falls back after an authentication rejection and reuses the backup token', async () => {
    const tokenIds: string[] = [];
    const fetch = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      if (String(input).includes('/token')) {
        const id = (init?.body as URLSearchParams).get('client_id') ?? '';
        tokenIds.push(id);
        return id === 'primary' ? new Response(null, { status: 401 })
          : Response.json({ access_token: 'backup-token', expires_in: 300 });
      }
      expect(new Headers(init?.headers).get('Authorization')).toBe('Bearer backup-token');
      return Response.json([]);
    });
    vi.stubGlobal('fetch', fetch);
    vi.stubGlobal('caches', { default: { match: async () => undefined, put: async () => {} } });
    const worker = (await import('../src/worker/index')).default;
    const env = {
      TDX_CLIENT_ID: 'primary', TDX_CLIENT_SECRET: 'primary-secret',
      TDX_CLIENT_ID_1: 'backup', TDX_CLIENT_SECRET_1: 'backup-secret',
    };
    const ctx = { waitUntil() {} };
    const first = await worker.fetch(new Request('https://example.test/api/rail/stations'), env, ctx);
    const second = await worker.fetch(new Request('https://example.test/api/rail/stations'), env, ctx);
    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(tokenIds).toEqual(['primary', 'backup', 'primary']);
  });

  it('falls back on API rate limiting and returns 429 when all credentials are limited', async () => {
    let limitBackup = false;
    const used: string[] = [];
    const fetch = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      if (String(input).includes('/token')) {
        const id = (init?.body as URLSearchParams).get('client_id');
        return Response.json({ access_token: `${id}-token`, expires_in: 300 });
      }
      const token = new Headers(init?.headers).get('Authorization') ?? '';
      used.push(token);
      return token === 'Bearer primary-token' || limitBackup
        ? new Response(null, { status: 429 }) : Response.json([]);
    });
    vi.stubGlobal('fetch', fetch);
    vi.stubGlobal('caches', { default: { match: async () => undefined, put: async () => {} } });
    const worker = (await import('../src/worker/index')).default;
    const env = {
      TDX_CLIENT_ID: 'primary', TDX_CLIENT_SECRET: 'primary-secret',
      TDX_CLIENT_ID_1: 'backup', TDX_CLIENT_SECRET_1: 'backup-secret',
    };
    const ctx = { waitUntil() {} };
    expect((await worker.fetch(new Request('https://example.test/api/rail/stations'), env, ctx)).status).toBe(200);
    limitBackup = true;
    const response = await worker.fetch(new Request('https://example.test/api/rail/stations'), env, ctx);
    expect(response.status).toBe(429);
    expect(await response.json()).toEqual({ error: 'TDX 目前請求過多，請稍後再試。' });
    expect(used).toEqual(['Bearer primary-token', 'Bearer backup-token', 'Bearer primary-token', 'Bearer backup-token']);
  });

  it('discards a rejected primary token and retries the primary on the next request', async () => {
    let primaryTokens = 0;
    const fetch = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      if (String(input).includes('/token')) {
        const id = (init?.body as URLSearchParams).get('client_id');
        return Response.json({ access_token: id === 'primary' ? `primary-${++primaryTokens}` : 'backup', expires_in: 300 });
      }
      const token = new Headers(init?.headers).get('Authorization');
      return token === 'Bearer primary-1' ? new Response(null, { status: 401 }) : Response.json([]);
    });
    vi.stubGlobal('fetch', fetch);
    vi.stubGlobal('caches', { default: { match: async () => undefined, put: async () => {} } });
    const worker = (await import('../src/worker/index')).default;
    const env = {
      TDX_CLIENT_ID: 'primary', TDX_CLIENT_SECRET: 'primary-secret',
      TDX_CLIENT_ID_1: 'backup', TDX_CLIENT_SECRET_1: 'backup-secret',
    };
    const ctx = { waitUntil() {} };
    expect((await worker.fetch(new Request('https://example.test/api/rail/stations'), env, ctx)).status).toBe(200);
    expect((await worker.fetch(new Request('https://example.test/api/rail/stations'), env, ctx)).status).toBe(200);
    expect(primaryTokens).toBe(2);
    expect(fetch).toHaveBeenCalledTimes(6);
  });

  it('falls back if the token endpoint rate-limits the primary', async () => {
    const fetch = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      if (String(input).includes('/token')) {
        const id = (init?.body as URLSearchParams).get('client_id');
        return id === 'primary' ? new Response(null, { status: 429 })
          : Response.json({ access_token: 'backup', expires_in: 300 });
      }
      return Response.json([]);
    });
    vi.stubGlobal('fetch', fetch);
    vi.stubGlobal('caches', { default: { match: async () => undefined, put: async () => {} } });
    const worker = (await import('../src/worker/index')).default;
    const response = await worker.fetch(new Request('https://example.test/api/rail/stations'), {
      TDX_CLIENT_ID: 'primary', TDX_CLIENT_SECRET: 'primary-secret',
      TDX_CLIENT_ID_1: 'backup', TDX_CLIENT_SECRET_1: 'backup-secret',
    }, { waitUntil() {} });
    expect(response.status).toBe(200);
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it('does not retry unrelated upstream server errors with another credential', async () => {
    const fetch = vi.fn(async (input: string | URL | Request) => String(input).includes('/token')
      ? Response.json({ access_token: 'primary-token', expires_in: 300 }) : new Response(null, { status: 500 }));
    vi.stubGlobal('fetch', fetch);
    vi.stubGlobal('caches', { default: { match: async () => undefined } });
    const worker = (await import('../src/worker/index')).default;
    const response = await worker.fetch(new Request('https://example.test/api/rail/stations'), {
      TDX_CLIENT_ID: 'primary', TDX_CLIENT_SECRET: 'primary-secret',
      TDX_CLIENT_ID_1: 'backup', TDX_CLIENT_SECRET_1: 'backup-secret',
    }, { waitUntil() {} });
    expect(response.status).toBe(502);
    expect(fetch).toHaveBeenCalledTimes(2);
  });
});
