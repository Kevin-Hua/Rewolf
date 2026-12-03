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
