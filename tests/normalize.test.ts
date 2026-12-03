import { describe, expect, it } from 'vitest';
import { busStops, distanceKm, locations, metroTrains, rainStations, trains } from '../src/worker/normalize';
import { nearestRain } from '../src/client/rain-utils';

describe('交通資料轉換', () => {
  it('only returns trains stopping at origin before destination', () => {
    const data = { TrainTimetables: [
      { TrainInfo: { TrainNo: '101', TrainTypeName: { Zh_tw: '自強' } }, StopTimes: [
        { StationID: '1000', DepartureTime: '09:00' }, { StationID: '2000', ArrivalTime: '10:00' },
      ] },
      { TrainInfo: { TrainNo: '102' }, StopTimes: [{ StationID: '2000' }, { StationID: '1000' }] },
    ] };
    expect(trains(data, '1000', '2000')).toEqual([
      { number: '101', type: '自強', departure: '09:00', arrival: '10:00', destination: '' },
    ]);
  });

  it('separates exact bus routes and subroutes and matches the most specific ETA', () => {
    const stop = { StopUID: 'A', StopName: { Zh_tw: '車站' }, StopSequence: 1 };
    const group = (route: string, sub: string, direction: number) => ({
      RouteName: { Zh_tw: route }, RouteUID: 'route-5', SubRouteUID: sub,
      SubRouteName: { Zh_tw: sub }, Direction: direction, Stops: [stop],
    });
    const stops = [group('紅50', 'other', 0), group('紅5', 'main', 0), group('紅5', 'branch', 0), group('紅5', 'main', 1)];
    const eta = [
      { RouteName: { Zh_tw: '紅50' }, Direction: 0, StopUID: 'A', EstimateTime: 5 },
      { RouteName: { Zh_tw: '紅5' }, RouteUID: 'another-route', Direction: 0, StopUID: 'A', EstimateTime: 10 },
      { RouteName: { Zh_tw: '紅5' }, RouteUID: 'route-5', Direction: 0, StopUID: 'A', EstimateTime: 120 },
      { RouteName: { Zh_tw: '紅5' }, RouteUID: 'route-5', SubRouteUID: 'branch', Direction: 0, StopUID: 'A', EstimateTime: 30 },
    ];
    expect(busStops(stops, eta, '紅5')).toMatchObject([
      { subRouteId: 'uid:main', name: '車站', direction: 0, etaSeconds: 120, etaScope: 'route', lat: null, lon: null },
      { subRouteId: 'uid:branch', direction: 0, etaSeconds: 30, etaScope: 'subroute' },
      { subRouteId: 'uid:main', direction: 1, etaSeconds: null, etaScope: null },
    ]);
  });

  it('does not use another subroute ETA and retains a named subroute without an ID', () => {
    const stops = [{ RouteName: { Zh_tw: '紅5' }, SubRouteName: { Zh_tw: '支線' }, Direction: 0,
      Stops: [{ StopUID: 'A', StopName: { Zh_tw: '車站' }, StopSequence: 1 }] }];
    const eta = [{ RouteName: { Zh_tw: '紅5' }, SubRouteUID: 'other', Direction: 0, StopUID: 'A', EstimateTime: 30 }];
    expect(busStops(stops, eta, '紅5')).toMatchObject([{ subRouteId: 'name:支線', etaSeconds: null, etaScope: null }]);
    const namedEta = [...eta, { RouteName: { Zh_tw: '紅5' }, SubRouteName: { Zh_tw: '支線' }, Direction: 0, StopUID: 'A', EstimateTime: 60 }];
    expect(busStops(stops, namedEta, '紅5')).toMatchObject([{ etaSeconds: 60, etaScope: 'subroute' }]);
  });

  it('matches metro stations with or without operator prefix', () => {
    expect(metroTrains([{ StationID: 'TRTC-G19', EstimateTime: 2 }])).toMatchObject([{ station: 'G19', minutes: 2 }]);
    expect(locations([{ StationID: 'G19', StationName: { Zh_tw: '站' }, StationPosition: { PositionLat: 25, PositionLon: 121 } }], 'metro')[0])
      .toMatchObject({ lat: 25, lon: 121 });
  });
});

describe('雨量資料與距離', () => {
  it('uses WGS84 and treats invalid or negative precipitation as missing', () => {
    const data = { records: { Station: [{
      StationId: 'A', StationName: '測站', ObsTime: { DateTime: '2026-01-01T10:00:00+08:00' },
      GeoInfo: { Coordinates: [
        { CoordinateName: 'TWD67', StationLatitude: 30, StationLongitude: 120 },
        { CoordinateName: 'WGS84', StationLatitude: 25, StationLongitude: 121 },
      ] },
      RainfallElement: { Past10Min: { Precipitation: -99 }, Past1hr: { Precipitation: '1.2' } },
    }] } };
    expect(rainStations(data)[0]).toMatchObject({ lat: 25, lon: 121, amounts: { '10 分鐘': null, '1 小時': 1.2 } });
  });

  it('does not use a non-WGS84 location and calculates distance in kilometres', () => {
    const data = { records: { Station: [{ StationId: 'A', StationName: '測站', GeoInfo: {
      Coordinates: [{ CoordinateName: 'TWD67', StationLatitude: 25, StationLongitude: 121 }],
    } }] } };
    expect(rainStations(data)[0]).toMatchObject({ lat: null, lon: null });
    expect(distanceKm(25, 121, 25.09, 121)).toBeGreaterThan(10);
    expect(distanceKm(25, 121, 25.01, 121)).toBeLessThan(10);
  });

  it('only selects recent stations within the confirmed 10 km limit', () => {
    const now = Date.parse('2026-01-01T04:00:00Z');
    const station = { id: 'A', name: '近站', lat: 25.01, lon: 121, county: '', town: '', amounts: {} };
    const location = { id: 'X', name: '車站', lat: 25, lon: 121 };
    expect(nearestRain(location, [
      { ...station, id: 'old', observedAt: '2026-01-01T02:00:00Z' },
      { ...station, id: 'far', lat: 25.1, observedAt: '2026-01-01T03:59:00Z' },
      { ...station, observedAt: '2026-01-01T03:59:00Z' },
    ], now)?.station.id).toBe('A');
    expect(nearestRain(location, [{ ...station, lat: 25.1, observedAt: '2026-01-01T03:59:00Z' }], now)).toBeNull();
    expect(nearestRain({ ...location, lat: null }, [{ ...station, observedAt: '2026-01-01T03:59:00Z' }], now)).toBeNull();
  });
});
