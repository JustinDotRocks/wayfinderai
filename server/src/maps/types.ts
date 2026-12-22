export type Coordinates = { longitude: number; latitude: number };

export type GeographicArea = {
  municipality?: string;
  regionName?: string;
  regionCode?: string;
  regionCodeFull?: string;
  countryName?: string;
  countryCode?: string;
};

export type Place = {
  name: string;
  longitude: number;
  latitude: number;
  mapboxId?: string;
  fullAddress?: string;
  regionName?: string;
  regionCode?: string;
  regionCodeFull?: string;
  countryName?: string;
  countryCode?: string;
  placeName?: string;
  localityName?: string;
  neighborhoodName?: string;
  districtName?: string;
  featureType?: string;
  poiCategory?: string[];
  poiCategoryIds?: string[];
};

export type GeocodePlaceOptions = {
  types?: string;
};

export type RouteLeg = {
  distanceMeters: number;
  durationSeconds: number;
};

export type Route = {
  distanceMeters: number;
  durationSeconds: number;
  geometry: Coordinates[];
  legs?: RouteLeg[];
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

export type PlaceChoice =
  | { status: "resolved"; place: Place }
  | {
      status: "clarification";
      question: string;
      options: string[];
      noActiveMunicipalityMatch?: boolean;
    };

export class PlaceClarificationError extends Error {
  readonly question: string;
  readonly options: string[];

  constructor(question: string, options: string[]) {
    super(question);
    this.name = "PlaceClarificationError";
    this.question = question;
    this.options = options;
  }
}

export interface MapboxAdapter {
  geocodePlace(
    query: string,
    proximity?: Coordinates,
    options?: GeocodePlaceOptions,
  ): Promise<Place[]>;
  searchNearbyPlaces(input: {
    query: string;
    longitude: number;
    latitude: number;
  }): Promise<Place[]>;
  reverseGeocode(coordinates: Coordinates): Promise<GeographicArea | null>;
  computeRoute(points: Coordinates[]): Promise<Route>;
}
