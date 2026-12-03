import { useState } from 'react';
import type { BusRoute, BusStop, LiveTrain, Location, MetroTrain, Train } from '../shared/types';
import { time, useApi } from './api';
import { NearbyRain, Status } from './Rain';

const cities: Record<string, string> = {
  Taipei: '臺北市', NewTaipei: '新北市', Taoyuan: '桃園市', Taichung: '臺中市', Tainan: '臺南市',
  Kaohsiung: '高雄市', Keelung: '基隆市', Hsinchu: '新竹市', HsinchuCounty: '新竹縣',
  MiaoliCounty: '苗栗縣', ChanghuaCounty: '彰化縣', NantouCounty: '南投縣', YunlinCounty: '雲林縣',
  ChiayiCounty: '嘉義縣', Chiayi: '嘉義市', PingtungCounty: '屏東縣', YilanCounty: '宜蘭縣',
  HualienCounty: '花蓮縣', TaitungCounty: '臺東縣', KinmenCounty: '金門縣',
  PenghuCounty: '澎湖縣', LienchiangCounty: '連江縣',
};
const params = (items: Record<string, string>) => new URLSearchParams(items).toString();
function busEta(stop: BusStop): string {
  if (stop.status === 2) return '過站不停';
  if (stop.status === 3) return '末班已過';
  if (stop.status === 4) return '今日未營運';
  if (stop.status === 1 && stop.etaSeconds === null) return '尚未發車';
  if (stop.etaSeconds === null || stop.etaSeconds < 0) return '時間未知';
  if (stop.status === 1) return `尚未發車 · 約 ${Math.ceil(stop.etaSeconds / 60)} 分`;
  return stop.etaSeconds <= 60 ? '即將到站' : `${Math.ceil(stop.etaSeconds / 60)} 分`;
}

export function Rail() {
  const stations = useApi<Location[]>('/api/rail/stations');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [date, setDate] = useState(() => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Taipei' }).format(new Date()));
  const [query, setQuery] = useState('');
  const timetable = useApi<Train[]>(query ? `/api/rail/trains?${query}` : null);
  const queried = new URLSearchParams(query);
  const selected = stations.data?.find(station => station.id === queried.get('from')) ?? null;
  const live = useApi<LiveTrain[]>(selected ? `/api/rail/live?${params({ station: selected.id })}` : null);
  return <div className="panel">
    <h2>台鐵時刻</h2>
    <Status loading={stations.loading} error={stations.error} />
    <form className="controls" onSubmit={event => { event.preventDefault(); setQuery(params({ from, to, date })); }}>
      <label>出發站<select value={from} required onChange={e => setFrom(e.target.value)}>
        <option value="">選擇車站</option>{stations.data?.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select></label>
      <label>抵達站<select value={to} required onChange={e => setTo(e.target.value)}>
        <option value="">選擇車站</option>{stations.data?.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select></label>
      <label>日期<input type="date" required value={date} onChange={e => setDate(e.target.value)} /></label>
      <button type="submit">查詢班次</button>
    </form>
    <Status loading={timetable.loading} error={timetable.error} />
    {timetable.data && <>
      <p className="muted">資料取得時間：{time(timetable.fetchedAt)} · {timetable.data.length} 班</p>
      {timetable.data.length === 0 ? <p>沒有符合的班次。</p> : <div className="table-wrap"><table>
        <thead><tr><th>車次</th><th>車種</th><th>出發</th><th>抵達</th><th>終點</th></tr></thead>
        <tbody>{timetable.data.map((train, i) => <tr key={`${train.number}-${i}`}>
          <td>{train.number}</td><td>{train.type || '—'}</td><td>{train.departure || '—'}</td><td>{train.arrival || '—'}</td><td>{train.destination || '—'}</td>
        </tr>)}</tbody>
      </table></div>}
      <section className="nested"><h3>出發站即時看板</h3>
        <Status loading={live.loading} error={live.error} />
        {live.data && <><p className="footnote">資料取得時間：{time(live.fetchedAt)}；即時看板與指定日期班表分開顯示。</p>
          {live.data.length ? <ul className="list">{live.data.map((item, i) => <li key={`${item.number}-${i}`}>
            <strong>{item.number}</strong> 往 {item.destination || '—'} · {item.departure || '—'} · {item.delay === null ? '誤點未知' : item.delay > 0 ? `誤點 ${item.delay} 分` : '準點'}
          </li>)}</ul> : <p>目前沒有即時班次。</p>}</>}
      </section>
      <NearbyRain location={selected} />
      <NearbyRain location={stations.data?.find(station => station.id === queried.get('to')) ?? null} />
    </>}
  </div>;
}

export function Bus() {
  const [city, setCity] = useState('Taipei');
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [route, setRoute] = useState('');
  const [subRoute, setSubRoute] = useState('');
  const [selected, setSelected] = useState('');
  const searchParams = new URLSearchParams(query);
  const routeCity = searchParams.get('city') ?? city;
  const routeQuery = searchParams.get('q') ?? '';
  const routes = useApi<BusRoute[]>(query ? `/api/bus/routes?${params({ city: routeCity })}` : null);
  const stops = useApi<BusStop[]>(route ? `/api/bus/stops?${params({ city: routeCity, route })}` : null);
  const subRoutes = [...new Map(stops.data?.map(stop => [stop.subRouteId, stop.subRouteName]) ?? []).entries()];
  const activeSubRoute = subRoutes.some(([id]) => id === subRoute) ? subRoute
    : subRoutes.find(([, name]) => name === route)?.[0] ?? subRoutes[0]?.[0] ?? '';
  const visibleStops = stops.data?.filter(stop => stop.subRouteId === activeSubRoute) ?? [];
  const selectedStop = visibleStops.find(stop => `${stop.direction}:${stop.id}:${stop.sequence}` === selected) ?? null;
  const matchingRoutes = routes.data?.filter(item => item.name.toLocaleLowerCase().includes(routeQuery.toLocaleLowerCase())).slice(0, 40);
  return <div className="panel">
    <h2>公車到站</h2>
    <form className="controls" onSubmit={event => {
      event.preventDefault(); setRoute(''); setSubRoute(''); setSelected(''); setQuery(params({ city, q: search.trim() }));
    }}>
      <label>縣市<select value={city} onChange={e => setCity(e.target.value)}>{Object.entries(cities).map(([key, name]) =>
        <option value={key} key={key}>{name}</option>)}</select></label>
      <label>路線<input required maxLength={40} value={search} onChange={e => setSearch(e.target.value)} placeholder="例如：紅5" /></label>
      <button>搜尋路線</button>
    </form>
    <Status loading={routes.loading} error={routes.error} />
    {matchingRoutes && <label>選擇路線<select value={route} onChange={e => { setRoute(e.target.value); setSubRoute(''); setSelected(''); }}>
      <option value="">請選擇（最多顯示 40 筆，找到 {matchingRoutes.length} 筆）</option>{matchingRoutes.map((item, i) =>
        <option value={item.name} key={`${item.name}-${i}`}>{item.name} · {item.departure} → {item.destination}</option>)}
    </select></label>}
    <Status loading={stops.loading} error={stops.error} />
    {stops.data && <>
      <p className="footnote">資料取得時間：{time(stops.fetchedAt)}；預估到站依 TDX 即時資料。</p>
      {subRoutes.length > 0 && <label>選擇子路線<select value={activeSubRoute} onChange={e => { setSubRoute(e.target.value); setSelected(''); }}>
        {subRoutes.map(([id, name]) => <option value={id} key={id}>
          {name}{subRoutes.filter(([, otherName]) => otherName === name).length > 1 ? ` (${id})` : ''}
        </option>)}
      </select></label>}
      {visibleStops.some(stop => stop.etaScope === 'route') && <p className="footnote">部分到站資訊僅提供路線及方向，可能不是所選子路線的班車。</p>}
      {stops.data.length === 0 ? <p>沒有可用站序。</p> : <div className="table-wrap"><table>
        <thead><tr><th>方向</th><th>站序</th><th>站名</th><th>預估到站</th><th>雨量</th></tr></thead>
        <tbody>{visibleStops.map(stop => <tr key={`${stop.direction}:${stop.id}:${stop.sequence}`}>
          <td>{stop.direction === 0 ? '去程' : stop.direction === 1 ? '返程' : stop.direction}</td><td>{stop.sequence}</td>
          <td>{stop.name}</td><td>{busEta(stop)}</td>
          <td><button className="small" type="button" onClick={() => setSelected(`${stop.direction}:${stop.id}:${stop.sequence}`)}>查看</button></td>
        </tr>)}</tbody>
      </table></div>}
      <NearbyRain location={selectedStop} />
    </>}
  </div>;
}

export function Metro() {
  const [operator, setOperator] = useState('TRTC');
  const [station, setStation] = useState('');
  const stations = useApi<Location[]>(`/api/metro/stations?${params({ operator })}`);
  const live = useApi<MetroTrain[]>(station ? `/api/metro/live?${params({ operator })}` : null);
  const stationTrains = live.data?.filter(train => train.station === station.split('-').at(-1)?.toUpperCase());
  return <div className="panel">
    <h2>捷運看板</h2>
    <div className="controls"><label>業者<select value={operator} onChange={e => { setOperator(e.target.value); setStation(''); }}>
      <option value="TRTC">臺北捷運</option><option value="KRTC">高雄捷運</option>
    </select></label>
    <label>車站<select value={station} onChange={e => setStation(e.target.value)}>
      <option value="">選擇車站</option>{stations.data?.map((item, i) => <option key={`${item.id}-${i}`} value={item.id}>{item.name} ({item.id})</option>)}
    </select></label></div>
    <Status loading={stations.loading} error={stations.error} /><Status loading={live.loading} error={live.error} />
    {live.data && <><p className="footnote">資料取得時間：{time(live.fetchedAt)}</p>
      {stationTrains?.length ? <ul className="list">{stationTrains.map((train, i) => <li key={i}>
        {train.line} 往 <strong>{train.destination || '未知'}</strong> · {train.status === 1 || train.status === 2 ? '進站中' : train.minutes === null ? '時間未知' : `${train.minutes} 分`}
      </li>)}</ul> : <p>目前沒有即時班次。</p>}
      <NearbyRain location={stations.data?.find(item => item.id === station) ?? null} />
    </>}
  </div>;
}
