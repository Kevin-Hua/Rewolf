import { afterEach, describe, expect, it, vi } from 'vitest';

describe('Workers API', () => {
  afterEach(() => {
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
});
