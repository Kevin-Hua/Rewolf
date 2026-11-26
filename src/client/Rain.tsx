import { useState } from 'react';
import type { Location, RainStation } from '../shared/types';
import { time, useApi } from './api';
import { isRecent, nearestRain } from './rain-utils';

export function Status({ loading, error }: { loading: boolean; error: string | null }) {
  if (loading) return <p className="notice" role="status">資料載入中…</p>;
  if (error) return <p className="notice error" role="alert">{error}</p>;
  return null;
}

function RainDetail({ station, distance }: { station: RainStation; distance?: number }) {
  return <div className="rain-detail">
    <div><strong>{station.name}</strong> <span className="muted">{station.county} {station.town}</span></div>
    <p className="muted">觀測時間：{time(station.observedAt)}{distance !== undefined ? ` · 距離約 ${distance.toFixed(1)} 公里` : ''}
      {!isRecent(station.observedAt) && ' · 觀測時間已超過 1 小時或無效'}</p>
    <div className="rain-grid">{Object.entries(station.amounts).map(([label, amount]) =>
      <div key={label}><span>{label}</span><strong>{amount === null ? '—' : `${amount} mm`}</strong></div>)}</div>
  </div>;
}

export function NearbyRain({ location }: { location: Location | null }) {
  const rain = useApi<RainStation[]>(location?.lat != null && location.lon != null ? '/api/rain' : null);
  if (!location) return null;
  if (location.lat === null || location.lon === null) return <p className="notice">此站缺少可靠座標，無法查詢附近雨量。</p>;
  const nearest = rain.data ? nearestRain(location, rain.data) : null;
  return <section className="panel nested">
    <h3>{location.name}附近雨量</h3>
    <Status loading={rain.loading} error={rain.error} />
    {rain.data && (nearest ? <RainDetail station={nearest.station} distance={nearest.distance} />
      : <p className="muted">10 公里內沒有近期可用雨量資料。</p>)}
    <p className="footnote">來源：中央氣象署自動雨量站；附近測站觀測值不代表車站實測雨量。</p>
  </section>;
}

export function RainPage() {
  const rain = useApi<RainStation[]>('/api/rain');
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState('');
  const filtered = rain.data?.filter(station => `${station.name} ${station.id} ${station.county} ${station.town}`.includes(query)) ?? [];
  const station = rain.data?.find(item => item.id === selected);
  return <section className="page">
    <div className="eyebrow">CWA · RAINFALL</div><h1>雨量觀測</h1>
    <p className="lead">搜尋中央氣象署自動雨量站，查看觀測雨量。</p>
    <div className="panel">
      <label>搜尋測站、縣市或代碼<input value={query} onChange={event => setQuery(event.target.value)} placeholder="例如：臺北" /></label>
      <Status loading={rain.loading} error={rain.error} />
      {rain.data && <>
        <label>選擇雨量站<select value={selected} onChange={event => setSelected(event.target.value)}>
          <option value="">請選擇測站（{filtered.length}）</option>
          {filtered.map(item => <option value={item.id} key={item.id}>{item.county} {item.town} · {item.name} ({item.id})</option>)}
        </select></label>
        {station && <RainDetail station={station} />}
        <p className="footnote">資料取得時間：{time(rain.fetchedAt)} · 來源：中央氣象署</p>
      </>}
    </div>
  </section>;
}
