export interface Location {
  id: string;
  name: string;
  lat: number | null;
  lon: number | null;
}

export interface RainStation extends Location {
  county: string;
  town: string;
  observedAt: string;
  amounts: Record<string, number | null>;
}

export interface Train {
  number: string;
  type: string;
  departure: string;
  arrival: string;
  destination: string;
}

export interface LiveTrain {
  number: string;
  destination: string;
  departure: string;
  delay: number | null;
}

export interface BusRoute {
  name: string;
  departure: string;
  destination: string;
}

export interface BusStop extends Location {
  sequence: number;
  direction: number;
  subRouteId: string;
  subRouteName: string;
  etaSeconds: number | null;
  status: number | null;
  etaScope: 'subroute' | 'route' | null;
}

export interface MetroTrain {
  station: string;
  destination: string;
  line: string;
  minutes: number | null;
  status: number | null;
}

export interface ApiData<T> {
  data: T;
  fetchedAt: string;
}
