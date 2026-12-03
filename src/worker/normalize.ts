import type { BusRoute, BusStop, LiveTrain, Location, MetroTrain, RainStation, Train } from '../shared/types';

type Obj = Record<string, unknown>;
export const obj = (value: unknown): Obj => value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Obj : {};
export const arr = (value: unknown): unknown[] => Array.isArray(value) ? value : [];
export const text = (value: unknown): string => typeof value === 'string' ? value : '';
export const number = (value: unknown): number | null => {
  if (typeof value !== 'number' && (typeof value !== 'string' || value.trim() === '')) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};
const name = (value: unknown): string => text(value) || text(obj(value).Zh_tw);

function coordinates(position: unknown): Pick<Location, 'lat' | 'lon'> {
  const p = obj(position);
  const lat = number(p.PositionLat ?? p.StationLatitude);
  const lon = number(p.PositionLon ?? p.StationLongitude);
  return lat !== null && lon !== null && lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180
    ? { lat, lon } : { lat: null, lon: null };
}

export function locations(data: unknown, kind: 'rail' | 'metro'): Location[] {
  const rows = Array.isArray(data) ? data : arr(obj(data).Stations);
  return rows.map(raw => {
    const row = obj(raw);
    return {
      id: text(row.StationID), name: name(row.StationName),
      ...coordinates(row.StationPosition),
    };
  }).filter(item => item.id && item.name && (kind === 'metro' || /^\d+$/.test(item.id)));
}

export function trains(data: unknown, from: string, to: string): Train[] {
  const rows = Array.isArray(data) ? data : arr(obj(data).TrainTimetables);
  return rows.flatMap(raw => {
    const row = obj(raw);
    const stops = arr(row.StopTimes).map(obj);
    const start = stops.findIndex(stop => text(stop.StationID) === from);
    const end = stops.findIndex(stop => text(stop.StationID) === to);
    if (start < 0 || end <= start) return [];
    const info = obj(row.TrainInfo);
    return [{
      number: text(info.TrainNo), type: name(info.TrainTypeName),
      departure: text(stops[start]?.DepartureTime), arrival: text(stops[end]?.ArrivalTime),
      destination: name(info.EndingStationName),
    }];
  }).filter(item => item.number).sort((a, b) => a.departure.localeCompare(b.departure));
}

export function liveTrains(data: unknown): LiveTrain[] {
  const rows = Array.isArray(data) ? data : arr(obj(data).TrainLiveBoards);
  return rows.map(raw => {
    const row = obj(raw);
    return {
      number: text(row.TrainNo), destination: name(row.EndingStationName),
      departure: text(row.ScheduledDepartureTime), delay: number(row.DelayTime),
    };
  }).filter(item => item.number);
}

export function busRoutes(data: unknown): BusRoute[] {
  return arr(data).map(raw => {
    const row = obj(raw);
    return { name: name(row.RouteName), departure: text(row.DepartureStopNameZh), destination: text(row.DestinationStopNameZh) };
  }).filter(route => route.name);
}

export function busStops(stopsData: unknown, etaData: unknown, routeName: string): BusStop[] {
  const eta = arr(etaData).map(obj).filter(item => name(item.RouteName) === routeName);
  return arr(stopsData).flatMap(raw => {
    const direction = obj(raw);
    if (name(direction.RouteName) !== routeName) return [];
    const dir = number(direction.Direction) ?? 0;
    const subRouteUid = text(direction.SubRouteUID);
    const rawSubRouteName = name(direction.SubRouteName);
    const subRouteName = rawSubRouteName || '未提供子路線';
    const subRouteId = subRouteUid ? `uid:${subRouteUid}` : `name:${subRouteName}`;
    const routeUid = text(direction.RouteUID);
    return arr(direction.Stops).map(rawStop => {
      const stop = obj(rawStop);
      const candidates = eta.filter(item => text(item.StopUID) === text(stop.StopUID)
        && number(item.Direction) === dir && (!routeUid || !text(item.RouteUID) || text(item.RouteUID) === routeUid));
      const specific = candidates.find(item => {
        const etaUid = text(item.SubRouteUID);
        if (subRouteUid && etaUid) return subRouteUid === etaUid;
        return !!rawSubRouteName && name(item.SubRouteName) === rawSubRouteName;
      });
      const match = specific || candidates.find(item => !text(item.SubRouteUID) && !name(item.SubRouteName));
      return {
        id: text(stop.StopUID), name: name(stop.StopName), sequence: number(stop.StopSequence) ?? 0,
        direction: dir, subRouteId, subRouteName, ...coordinates(stop.StopPosition),
        etaSeconds: number(match?.EstimateTime), status: number(match?.StopStatus),
        etaScope: match ? specific ? 'subroute' as const : 'route' as const : null,
      };
    });
  }).filter(stop => stop.id && stop.name).sort((a, b) => a.direction - b.direction || a.sequence - b.sequence);
}

export function metroTrains(data: unknown): MetroTrain[] {
  const rows = Array.isArray(data) ? data : arr(obj(data).LiveBoards);
  return rows.map(obj).map(row => ({
    station: text(row.StationID).split('-').at(-1)?.toUpperCase() ?? '',
    destination: name(row.DestinationStationName ?? row.DestinationStaionName),
    line: text(row.LineID), minutes: number(row.EstimateTime), status: number(row.ServiceStatus),
  })).filter(row => row.station);
}

export function rainStations(data: unknown): RainStation[] {
  const stations = arr(obj(obj(data).records).Station);
  const fields: Record<string, string> = {
    '10 分鐘': 'Past10Min', '1 小時': 'Past1hr', '3 小時': 'Past3hr',
    '6 小時': 'Past6Hr', '12 小時': 'Past12hr', '24 小時': 'Past24hr',
  };
  return stations.map(raw => {
    const station = obj(raw);
    const geo = obj(station.GeoInfo);
    const rain = obj(station.RainfallElement);
    const wgs = arr(geo.Coordinates).map(obj).find(item => text(item.CoordinateName).toUpperCase() === 'WGS84');
    const amounts = Object.fromEntries(Object.entries(fields).map(([label, field]) => {
      const value = number(obj(rain[field]).Precipitation);
      return [label, value !== null && value >= 0 ? value : null];
    }));
    return {
      id: text(station.StationId) || text(station.StationID), name: name(station.StationName),
      county: text(geo.CountyName), town: text(geo.TownName),
      observedAt: text(obj(station.ObsTime).DateTime), ...coordinates(wgs), amounts,
    };
  }).filter(station => station.id && station.name);
}

export function distanceKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const radians = (value: number) => value * Math.PI / 180;
  const dLat = radians(lat2 - lat1);
  const dLon = radians(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(radians(lat1)) * Math.cos(radians(lat2)) * Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}
