export type Coordinates = { longitude: number; latitude: number };

export type Place = {
  name: string;
  longitude: number;
  latitude: number;
  fullAddress?: string;
};

export type Route = {
  distanceMeters: number;
  durationSeconds: number;
  geometry: Coordinates[];
};

export type MapboxAdapterErrorCode = "mapbox_error" | "timeout" | "invalid_input";

export class MapboxAdapterError extends Error {
  readonly code: MapboxAdapterErrorCode;
  readonly status?: number;

  constructor(code: MapboxAdapterErrorCode, message: string, status?: number) {
    super(message);
    this.name = "MapboxAdapterError";
    this.code = code;
    if (status !== undefined) {
      this.status = status;
    }
  }
}

export interface MapboxAdapter {
  geocodePlace(query: string, proximity?: Coordinates): Promise<Place[]>;
  searchNearbyPlaces(input: {
    query: string;
    longitude: number;
    latitude: number;
  }): Promise<Place[]>;
  computeRoute(points: Coordinates[]): Promise<Route>;
}
