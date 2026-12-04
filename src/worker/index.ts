import { busRoutes, busStops, liveTrains, locations, metroTrains, obj, rainStations, text, trains } from './normalize';

interface Env {
  TDX_CLIENT_ID?: string;
  TDX_CLIENT_SECRET?: string;
  TDX_CLIENT_ID_1?: string;
  TDX_CLIENT_SECRET_1?: string;
  TDX_CLIENT_ID_2?: string;
  TDX_CLIENT_SECRET_2?: string;
  TDX_CLIENT_ID_3?: string;
  TDX_CLIENT_SECRET_3?: string;
  CWA_API_KEY?: string;
}

class ApiError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

class CredentialError extends ApiError {}
interface Credential { id: string; secret: string }
interface CachedRainPayload {
  data: unknown[];
  fetchedAt: string;
  expiresAt: string;
  cacheHit: boolean;
  stationCount: number;
}

const cities = new Set([
  'Taipei', 'NewTaipei', 'Taoyuan', 'Taichung', 'Tainan', 'Kaohsiung', 'Keelung',
  'Hsinchu', 'HsinchuCounty', 'MiaoliCounty', 'ChanghuaCounty', 'NantouCounty',
  'YunlinCounty', 'ChiayiCounty', 'Chiayi', 'PingtungCounty', 'YilanCounty',
  'HualienCounty', 'TaitungCounty', 'KinmenCounty', 'PenghuCounty', 'LienchiangCounty',
]);
const tokenCache = new Map<string, { token: string; expires: number }>();
const credentialKey = (credential: Credential) => JSON.stringify([credential.id, credential.secret]);

function credentials(env: Env): Credential[] {
  const pairs = [
    [env.TDX_CLIENT_ID, env.TDX_CLIENT_SECRET],
    [env.TDX_CLIENT_ID_1, env.TDX_CLIENT_SECRET_1],
    [env.TDX_CLIENT_ID_2, env.TDX_CLIENT_SECRET_2],
    [env.TDX_CLIENT_ID_3, env.TDX_CLIENT_SECRET_3],
  ];
  return pairs.flatMap(([id, secret], index) => {
    const hasId = !!id?.trim();
    const hasSecret = !!secret?.trim();
    if (hasId !== hasSecret) throw new ApiError(503, `TDX 第 ${index + 1} 組憑證設定不完整。`);
    return hasId && hasSecret && id && secret ? [{ id, secret }] : [];
  });
}

async function getToken(credential: Credential): Promise<string> {
  const key = credentialKey(credential);
  const cached = tokenCache.get(key);
  if (cached && cached.expires > Date.now()) return cached.token;
  const body = new URLSearchParams({
    grant_type: 'client_credentials', client_id: credential.id, client_secret: credential.secret,
  });
  const response = await fetch('https://tdx.transportdata.tw/auth/realms/TDXConnect/protocol/openid-connect/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body,
    redirect: 'manual', signal: AbortSignal.timeout(15000),
  });
  if (response.status === 429) throw new CredentialError(429, 'TDX 目前請求過多，請稍後再試。');
  if ([400, 401, 403].includes(response.status)) throw new CredentialError(502, `TDX 認證失敗（HTTP ${response.status}）。`);
  if (!response.ok) throw new ApiError(502, `TDX 認證服務失敗（HTTP ${response.status}）。`);
  const data = obj(await response.json());
  const token = text(data.access_token);
  const seconds = Number(data.expires_in);
  if (!token || !Number.isFinite(seconds) || seconds <= 0) throw new ApiError(502, 'TDX 認證回應無效。');
  tokenCache.set(key, { token, expires: Date.now() + Math.max(0, seconds - 30) * 1000 });
  return token;
}

async function tdx(env: Env, path: string): Promise<unknown> {
  const configured = credentials(env);
  if (!configured.length) throw new ApiError(503, '尚未設定 TDX API 憑證。');
  let lastError: CredentialError | undefined;
  let rateLimited = false;
  for (const credential of configured) {
    try {
      const token = await getToken(credential);
      const response = await fetch(`https://tdx.transportdata.tw/api/basic${path}`, {
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
        redirect: 'manual', signal: AbortSignal.timeout(20000),
      });
      if (response.status === 401 || response.status === 403) {
        const key = credentialKey(credential);
        if (tokenCache.get(key)?.token === token) tokenCache.delete(key);
        throw new CredentialError(502, `TDX 認證失敗（HTTP ${response.status}）。`);
      }
      if (response.status === 429) throw new CredentialError(429, 'TDX 目前請求過多，請稍後再試。');
      if (!response.ok) throw new ApiError(502, `TDX 服務失敗（HTTP ${response.status}）。`);
      try { return await response.json(); } catch { throw new ApiError(502, 'TDX 回傳無效資料。'); }
    } catch (error) {
      if (!(error instanceof CredentialError)) throw error;
      lastError = error;
      rateLimited ||= error.status === 429;
    }
  }
  if (rateLimited) throw new ApiError(429, 'TDX 目前請求過多，請稍後再試。');
  throw lastError ?? new ApiError(503, '尚未設定 TDX API 憑證。');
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
      const routeName = p.get('route') ?? '';
      const route = validRoute(routeName);
      const [stops, eta] = await Promise.all([
        tdx(env, `/v2/Bus/StopOfRoute/City/${city}/${route}?$format=JSON`),
        tdx(env, `/v2/Bus/EstimatedTimeOfArrival/City/${city}/${route}?$format=JSON`),
      ]);
      if (!Array.isArray(stops) || !Array.isArray(eta)) throw new ApiError(502, '公車資料格式不符。');
      return { data: busStops(stops, eta, routeName), ttl: 60 };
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
    case '/api/rain':
    case '/api/chatgpt/rain':
    case '/api/chatgpt/rain/stations':
    case '/api/chatgpt/rain/all': {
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
const tdxPaths = new Set([
  '/api/rail/stations', '/api/rail/trains', '/api/rail/live',
  '/api/bus/routes', '/api/bus/stops', '/api/metro/stations', '/api/metro/live',
]);
const chatGptRainPath = '/api/chatgpt/rain';
const rainStationSearchPath = '/api/chatgpt/rain/stations';
const rainAllPath = '/api/chatgpt/rain/all';
const rainCacheMaxAgeMs = 600_000;
const rainStationPageSize = 50;

function rainStationListResponse(payload: CachedRainPayload, cacheControl: string, url: URL, page: number, query: string | null): Response {
  const normalize = (value: string) => value.replace(/台/g, '臺').toLowerCase();
  const term = normalize(query ?? '');
  const matches = payload.data.map(obj).filter(station =>
    query === null || [station.id, station.name, station.county, station.town].some(value => normalize(text(value)).includes(term)));
  const totalPages = Math.ceil(matches.length / rainStationPageSize);
  const start = page > totalPages ? matches.length : (page - 1) * rainStationPageSize;
  const stations = matches.slice(start, start + rainStationPageSize).map(station => ({
    id: text(station.id), name: text(station.name), county: text(station.county), town: text(station.town),
    // Full URL so ChatGPT's web tool can open a link it has seen instead of constructing one.
    rainUrl: `${url.origin}${chatGptRainPath}?stationID=${encodeURIComponent(text(station.id))}`,
  }));
  let next: string | null = null;
  if (page < totalPages) {
    const nextUrl = new URL(url.origin + rainStationSearchPath);
    if (query !== null) nextUrl.searchParams.set('q', query);
    nextUrl.searchParams.set('page', String(page + 1));
    next = nextUrl.toString();
  }
  return Response.json({
    stations, totalMatches: matches.length, truncated: matches.length > stations.length,
    page, pageSize: rainStationPageSize, totalPages, next,
    fetchedAt: payload.fetchedAt, expiresAt: payload.expiresAt, cacheHit: payload.cacheHit,
  }, {
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': cacheControl,
      'X-Cache': payload.cacheHit ? 'HIT' : 'MISS',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

function rainAllTextResponse(payload: CachedRainPayload, cacheControl: string): Response {
  const cell = (value: unknown) => text(value).replace(/[,\r\n]/g, ' ') || '-';
  const amount = (amounts: Record<string, unknown>, label: string) => typeof amounts[label] === 'number' ? String(amounts[label]) : '-';
  // Compact plain text so one pasted URL gives ChatGPT every station's rainfall (it will not open follow-up links).
  const lines = payload.data.map(obj).map(station => {
    const amounts = obj(station.amounts);
    return [cell(station.id), cell(station.name), cell(text(station.county) + text(station.town)),
      cell(text(station.observedAt).slice(11, 16)), amount(amounts, '10 分鐘'), amount(amounts, '1 小時'), amount(amounts, '24 小時')].join(',');
  });
  const body = [
    '# 臺灣中央氣象署雨量站即時觀測（單位 mm，- 表示無資料，時間為臺灣時間）',
    `# fetchedAt=${payload.fetchedAt} expiresAt=${payload.expiresAt} stations=${lines.length}`,
    'id,name,area,time,10min,1hr,24hr',
    ...lines,
  ].join('\n');
  return new Response(body + '\n', {
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': cacheControl,
      'X-Cache': payload.cacheHit ? 'HIT' : 'MISS',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

function rainDownloadResponse(payload: CachedRainPayload, cacheControl: string, stationId: string | null = null): Response {
  const data = stationId === null ? payload.data : payload.data.filter(station => obj(station).id === stationId);
  if (stationId !== null && !data.length) throw new ApiError(404, '找不到雨量站。');
  return Response.json({ ...payload, data, stationCount: data.length }, {
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': cacheControl,
      ...(stationId === null ? { 'Content-Disposition': 'attachment; filename="taiwan-rain-status.json"' } : {}),
      'X-Cache': payload.cacheHit ? 'HIT' : 'MISS',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

async function freshRainCache(response: Response, now: number): Promise<CachedRainPayload | null> {
  try {
    const payload: unknown = await response.clone().json();
    if (payload === null || typeof payload !== 'object') return null;
    const cached = payload as Partial<CachedRainPayload>;
    if (!Array.isArray(cached.data) || typeof cached.fetchedAt !== 'string' || typeof cached.stationCount !== 'number') return null;
    const fetchedAt = Date.parse(cached.fetchedAt);
    if (!Number.isFinite(fetchedAt) || now - fetchedAt < 0 || now - fetchedAt >= rainCacheMaxAgeMs) return null;
    return {
      data: cached.data,
      fetchedAt: cached.fetchedAt,
      expiresAt: new Date(fetchedAt + rainCacheMaxAgeMs).toISOString(),
      cacheHit: true,
      stationCount: cached.data.length,
    };
  } catch (error) {
    console.error('雨量快取內容無效', error instanceof Error ? error.name : 'unknown');
    return null;
  }
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    try {
      if (request.method !== 'GET') throw new ApiError(405, '只支援 GET 請求。');
      const url = new URL(request.url);
      if (!url.pathname.startsWith('/api/')) throw new ApiError(404, '找不到頁面。');
      // Connectivity probe: no cache, no upstream calls, ignores query parameters.
      if (url.pathname === '/api/ping') {
        return Response.json({ status: 'ok', source: 'cloudflare-worker' }, {
          headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
        });
      }
      const isRainSearch = url.pathname === rainStationSearchPath;
      const isRainAll = url.pathname === rainAllPath;
      const isChatGptRain = isRainSearch || isRainAll || url.pathname === chatGptRainPath;
      const query = isRainSearch ? (url.searchParams.get('q')?.trim() ?? null) : null;
      if (query !== null && (!query || query.length > 80 || /[\x00-\x1f\x7f]/.test(query) || url.searchParams.getAll('q').length !== 1)) {
        throw new ApiError(400, '請提供 1 至 80 字元的測站搜尋條件 q，且不可重複指定。');
      }
      const pageValue = isRainSearch ? (url.searchParams.get('page') ?? '1') : '1';
      const page = Number(pageValue);
      if (isRainSearch && (!/^[1-9]\d*$/.test(pageValue) || !Number.isSafeInteger(page) || url.searchParams.getAll('page').length > 1)) {
        throw new ApiError(400, 'page 必須為正整數，且不可重複指定。');
      }
      const stationId = url.pathname === chatGptRainPath ? url.searchParams.get('stationID') : null;
      if (stationId !== null && (!/^[A-Za-z0-9-]{1,30}$/.test(stationId) || url.searchParams.getAll('stationID').length !== 1)) {
        throw new ApiError(400, '雨量站代碼無效。');
      }
      if (tdxPaths.has(url.pathname)) credentials(env);
      const cache = (caches as CacheStorage & { readonly default: Cache }).default;
      const keyUrl = new URL(url.origin + (isRainSearch || isRainAll ? chatGptRainPath : url.pathname));
      for (const name of cacheParams[url.pathname] ?? []) {
        const value = url.searchParams.get(name);
        if (value !== null) keyUrl.searchParams.set(name, value);
      }
      if (url.pathname === '/api/bus/stops') keyUrl.searchParams.set('_schema', '2');
      const key = new Request(keyUrl.toString(), { method: 'GET' });
      const hit = await cache.match(key);
      if (hit) {
        if (!isChatGptRain) return hit;
        const fresh = await freshRainCache(hit, Date.now());
        if (fresh) {
          const remaining = Math.max(0, Math.floor((Date.parse(fresh.expiresAt) - Date.now()) / 1000));
          const cacheControl = `public, max-age=${remaining}`;
          if (isRainAll) return rainAllTextResponse(fresh, cacheControl);
          return isRainSearch ? rainStationListResponse(fresh, cacheControl, url, page, query)
            : rainDownloadResponse(fresh, cacheControl, stationId);
        }
        await cache.delete(key);
      }
      const result = await api(url, env);
      const fetchedAt = new Date();
      if (isChatGptRain) {
        if (!Array.isArray(result.data)) throw new ApiError(502, '來源資料格式不符。');
        const payload: CachedRainPayload = {
          data: result.data,
          fetchedAt: fetchedAt.toISOString(),
          expiresAt: new Date(fetchedAt.valueOf() + result.ttl * 1000).toISOString(),
          cacheHit: false,
          stationCount: result.data.length,
        };
        const cacheControl = `public, max-age=${result.ttl}`;
        const response = rainDownloadResponse(payload, cacheControl);
        ctx.waitUntil(cache.put(key, response.clone()));
        if (isRainAll) return rainAllTextResponse(payload, cacheControl);
        if (isRainSearch) return rainStationListResponse(payload, cacheControl, url, page, query);
        return stationId === null ? response : rainDownloadResponse(payload, cacheControl, stationId);
      }
      const response = Response.json({ data: result.data, fetchedAt: fetchedAt.toISOString() }, {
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
