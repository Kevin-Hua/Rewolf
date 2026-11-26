import { busRoutes, busStops, liveTrains, locations, metroTrains, obj, rainStations, text, trains } from './normalize';

interface Env {
  TDX_CLIENT_ID?: string;
  TDX_CLIENT_SECRET?: string;
  CWA_API_KEY?: string;
}

class ApiError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

const cities = new Set([
  'Taipei', 'NewTaipei', 'Taoyuan', 'Taichung', 'Tainan', 'Kaohsiung', 'Keelung',
  'Hsinchu', 'HsinchuCounty', 'MiaoliCounty', 'ChanghuaCounty', 'NantouCounty',
  'YunlinCounty', 'ChiayiCounty', 'Chiayi', 'PingtungCounty', 'YilanCounty',
  'HualienCounty', 'TaitungCounty', 'KinmenCounty', 'PenghuCounty', 'LienchiangCounty',
]);
let tokenCache: { id: string; token: string; expires: number } | undefined;
let tokenPending: Promise<string> | undefined;

async function getToken(env: Env): Promise<string> {
  if (!env.TDX_CLIENT_ID || !env.TDX_CLIENT_SECRET) throw new ApiError(503, '尚未設定 TDX API 憑證。');
  if (tokenCache?.id === env.TDX_CLIENT_ID && tokenCache.expires > Date.now()) return tokenCache.token;
  if (tokenPending) return tokenPending;
  tokenPending = (async () => {
    const body = new URLSearchParams({
      grant_type: 'client_credentials', client_id: env.TDX_CLIENT_ID!, client_secret: env.TDX_CLIENT_SECRET!,
    });
    const response = await fetch('https://tdx.transportdata.tw/auth/realms/TDXConnect/protocol/openid-connect/token', {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body,
      redirect: 'manual', signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) throw new ApiError(502, `TDX 認證失敗（HTTP ${response.status}）。`);
    const data = obj(await response.json());
    const token = text(data.access_token);
    const seconds = Number(data.expires_in);
    if (!token || !Number.isFinite(seconds) || seconds <= 0) throw new ApiError(502, 'TDX 認證回應無效。');
    tokenCache = { id: env.TDX_CLIENT_ID!, token, expires: Date.now() + Math.max(0, seconds - 30) * 1000 };
    return token;
  })();
  try { return await tokenPending; } finally { tokenPending = undefined; }
}

async function tdx(env: Env, path: string): Promise<unknown> {
  const token = await getToken(env);
  const response = await fetch(`https://tdx.transportdata.tw/api/basic${path}`, {
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
    redirect: 'manual', signal: AbortSignal.timeout(20000),
  });
  if (response.status === 401) tokenCache = undefined;
  if (response.status === 429) throw new ApiError(429, 'TDX 目前請求過多，請稍後再試。');
  if (!response.ok) throw new ApiError(502, `TDX 服務失敗（HTTP ${response.status}）。`);
  try { return await response.json(); } catch { throw new ApiError(502, 'TDX 回傳無效資料。'); }
}

async function cwa(env: Env): Promise<unknown> {
  if (!env.CWA_API_KEY) throw new ApiError(503, '尚未設定 CWA API Key。');
  const url = new URL('https://opendata.cwa.gov.tw/api/v1/rest/datastore/O-A0002-001');
  url.searchParams.set('Authorization', env.CWA_API_KEY);
  url.searchParams.set('format', 'JSON');
  const response = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(20000) });
  if (response.status === 429) throw new ApiError(429, 'CWA 目前請求過多，請稍後再試。');
  if (!response.ok) throw new ApiError(502, `CWA 服務失敗（HTTP ${response.status}）。`);
  try {
    const data: unknown = await response.json();
    if (!Array.isArray(obj(obj(data).records).Station)) throw new Error('Invalid CWA response');
    return data;
  } catch { throw new ApiError(502, 'CWA 回傳無效資料。'); }
}

function validStation(input: string): string {
  if (!/^[A-Za-z0-9-]{1,30}$/.test(input)) throw new ApiError(400, '車站代碼無效。');
  return input;
}

function validCity(input: string): string {
  if (!cities.has(input)) throw new ApiError(400, '公車縣市無效。');
  return input;
}

function validRoute(input: string): string {
  if (!input || input.length > 40 || /[\/\\?#\x00-\x1f]/.test(input)) throw new ApiError(400, '公車路線無效。');
  return encodeURIComponent(input);
}

function validOperator(input: string): string {
  if (input !== 'TRTC' && input !== 'KRTC') throw new ApiError(400, '捷運業者無效。');
  return input;
}

function requireShape(data: unknown, key: string): void {
  if (!Array.isArray(data) && !Array.isArray(obj(data)[key])) throw new ApiError(502, '來源資料格式不符。');
}

async function api(url: URL, env: Env): Promise<{ data: unknown; ttl: number }> {
  const p = url.searchParams;
  switch (url.pathname) {
    case '/api/rail/stations': {
      const data = await tdx(env, '/v2/Rail/TRA/Station?$format=JSON');
      requireShape(data, 'Stations');
      return { data: locations(data, 'rail'), ttl: 86400 };
    }
    case '/api/rail/trains': {
      const from = validStation(p.get('from') ?? '');
      const to = validStation(p.get('to') ?? '');
      const date = p.get('date') ?? '';
      if (from === to || !/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(`${date}T00:00:00Z`))
          || new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10) !== date) {
        throw new ApiError(400, '請選擇不同車站及有效日期。');
      }
      const data = await tdx(env, `/v3/Rail/TRA/DailyTrainTimetable/OD/${from}/to/${to}/${date}?$format=JSON`);
      requireShape(data, 'TrainTimetables');
      return { data: trains(data, from, to), ttl: 300 };
    }
    case '/api/rail/live': {
      const station = validStation(p.get('station') ?? '');
      const data = await tdx(env, `/v2/Rail/TRA/LiveBoard/Station/${station}?$format=JSON`);
      requireShape(data, 'TrainLiveBoards');
      return { data: liveTrains(data), ttl: 60 };
    }
    case '/api/bus/routes': {
      const city = validCity(p.get('city') ?? '');
      const data = await tdx(env, `/v2/Bus/Route/City/${city}?$select=RouteName,DepartureStopNameZh,DestinationStopNameZh&$format=JSON`);
      if (!Array.isArray(data)) throw new ApiError(502, '公車路線資料格式不符。');
      return { data: busRoutes(data), ttl: 3600 };
    }
    case '/api/bus/stops': {
      const city = validCity(p.get('city') ?? '');
      const route = validRoute(p.get('route') ?? '');
      const [stops, eta] = await Promise.all([
        tdx(env, `/v2/Bus/StopOfRoute/City/${city}/${route}?$format=JSON`),
        tdx(env, `/v2/Bus/EstimatedTimeOfArrival/City/${city}/${route}?$format=JSON`),
      ]);
      if (!Array.isArray(stops) || !Array.isArray(eta)) throw new ApiError(502, '公車資料格式不符。');
      return { data: busStops(stops, eta), ttl: 60 };
    }
    case '/api/metro/stations': {
      const operator = validOperator(p.get('operator') ?? '');
      const data = await tdx(env, `/v2/Rail/Metro/Station/${operator}?$format=JSON`);
      requireShape(data, 'Stations');
      return { data: locations(data, 'metro'), ttl: 86400 };
    }
    case '/api/metro/live': {
      const operator = validOperator(p.get('operator') ?? '');
      const data = await tdx(env, `/v2/Rail/Metro/LiveBoard/${operator}?$format=JSON`);
      requireShape(data, 'LiveBoards');
      return { data: metroTrains(data), ttl: 60 };
    }
    case '/api/rain': {
      return { data: rainStations(await cwa(env)), ttl: 600 };
    }
    default: throw new ApiError(404, '找不到資料端點。');
  }
}

const cacheParams: Record<string, string[]> = {
  '/api/rail/trains': ['from', 'to', 'date'],
  '/api/rail/live': ['station'],
  '/api/bus/routes': ['city'],
  '/api/bus/stops': ['city', 'route'],
  '/api/metro/stations': ['operator'],
  '/api/metro/live': ['operator'],
};

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    try {
      if (request.method !== 'GET') throw new ApiError(405, '只支援 GET 請求。');
      const url = new URL(request.url);
      if (!url.pathname.startsWith('/api/')) throw new ApiError(404, '找不到頁面。');
      const cache = (caches as CacheStorage & { readonly default: Cache }).default;
      const keyUrl = new URL(url.origin + url.pathname);
      for (const name of cacheParams[url.pathname] ?? []) {
        const value = url.searchParams.get(name);
        if (value !== null) keyUrl.searchParams.set(name, value);
      }
      const key = new Request(keyUrl.toString(), { method: 'GET' });
      const hit = await cache.match(key);
      if (hit) return hit;
      const result = await api(url, env);
      const response = Response.json({ data: result.data, fetchedAt: new Date().toISOString() }, {
        headers: { 'Cache-Control': `public, max-age=${result.ttl}`, 'X-Content-Type-Options': 'nosniff' },
      });
      ctx.waitUntil(cache.put(key, response.clone()));
      return response;
    } catch (error) {
      if (error instanceof ApiError) {
        return Response.json({ error: error.message }, { status: error.status, headers: { 'Cache-Control': 'no-store' } });
      }
      console.error('上游服務請求失敗', error instanceof Error ? error.name : 'unknown');
      return Response.json({ error: '無法連接資料來源，請稍後再試。' }, { status: 502, headers: { 'Cache-Control': 'no-store' } });
    }
  },
};
