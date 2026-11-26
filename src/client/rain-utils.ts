import type { Location, RainStation } from '../shared/types';
import { distanceKm } from '../worker/normalize';

export function isRecent(value: string, now = Date.now()): boolean {
  const age = now - Date.parse(value);
  return Number.isFinite(age) && age >= -300000 && age <= 3600000;
}

export function nearestRain(location: Location, stations: RainStation[], now = Date.now()) {
  if (location.lat === null || location.lon === null) return null;
  const lat = location.lat;
  const lon = location.lon;
  return stations.flatMap(station => {
    if (station.lat === null || station.lon === null || !isRecent(station.observedAt, now)) return [];
    const distance = distanceKm(lat, lon, station.lat, station.lon);
    return distance <= 10 ? [{ station, distance }] : [];
  }).sort((a, b) => a.distance - b.distance)[0] ?? null;
}
