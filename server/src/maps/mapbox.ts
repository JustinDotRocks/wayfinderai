import {
  MapboxAdapterError,
  type Coordinates,
  type MapboxAdapter,
  type Place,
  type Route,
} from "./types.js";

const MAPBOX_ORIGIN = "https://api.mapbox.com";
const DEFAULT_TIMEOUT_MS = 8000;

type FetchFn = typeof fetch;

type CreateMapboxAdapterOptions = {
  token: string;
  fetchFn?: FetchFn;
  timeoutMs?: number;
};

export function createMapboxAdapter(
  options: CreateMapboxAdapterOptions,
): MapboxAdapter {
  const token = options.token;
  const fetchFn = options.fetchFn ?? fetch;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  async function requestJson(
    path: string,
    params: Record<string, string>,
  ): Promise<unknown> {
    const search = new URLSearchParams({ ...params, access_token: token });
    const url = `${MAPBOX_ORIGIN}${path}?${search.toString()}`;

    let response: Response;
    try {
      response = await fetchFn(url, {
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      if (isAbortOrTimeout(error)) {
        throw new MapboxAdapterError("timeout", "Mapbox request timed out");
      }
      throw new MapboxAdapterError("mapbox_error", "Mapbox request failed");
    }

    if (response.status < 200 || response.status > 299) {
      throw new MapboxAdapterError(
        "mapbox_error",
        "Mapbox request failed",
        response.status,
      );
    }

    try {
      return await response.json();
    } catch (error) {
      if (isAbortOrTimeout(error)) {
        throw new MapboxAdapterError("timeout", "Mapbox request timed out");
      }
      throw new MapboxAdapterError("mapbox_error", "Mapbox request failed");
    }
  }

  return {
    async geocodePlace(
      query: string,
      proximity?: Coordinates,
    ): Promise<Place[]> {
      requireQuery(query);
      const params: Record<string, string> = {
        q: query,
        limit: "5",
        auto_complete: "false",
      };
      if (proximity) {
        params.proximity = `${proximity.longitude},${proximity.latitude}`;
      } else {
        params.near = namedLookupNear(query);
      }
      const payload = await requestJson("/search/searchbox/v1/forward", params);
      return mapFeaturesToPlaces(payload);
    },

    async searchNearbyPlaces(input: {
      query: string;
      longitude: number;
      latitude: number;
    }): Promise<Place[]> {
      requireQuery(input.query);
      const payload = await requestJson("/search/searchbox/v1/forward", {
        q: input.query,
        proximity: `${input.longitude},${input.latitude}`,
        limit: "5",
      });
      return mapFeaturesToPlaces(payload);
    },

    async computeRoute(points: Coordinates[]): Promise<Route> {
      if (points.length < 2) {
        throw new MapboxAdapterError(
          "invalid_input",
          "computeRoute requires at least two points",
        );
      }

      const coordinates = points
        .map((point) => `${point.longitude},${point.latitude}`)
        .join(";");
      const payload = await requestJson(
        `/directions/v5/mapbox/driving/${coordinates}`,
        {
          geometries: "geojson",
          overview: "full",
        },
      );
      return mapDirectionsToRoute(payload);
    },
  };
}

function requireQuery(query: string): void {
  if (query.trim() === "") {
    throw new MapboxAdapterError("invalid_input", "Query must not be empty");
  }
}

function namedLookupNear(query: string): string {
  const commaIndex = query.indexOf(",");
  if (commaIndex === -1) {
    return query;
  }
  return query.slice(commaIndex + 1).trim();
}

function isAbortOrTimeout(error: unknown): boolean {
  if (!error || typeof error !== "object" || !("name" in error)) {
    return false;
  }
  return error.name === "AbortError" || error.name === "TimeoutError";
}

function mapFeaturesToPlaces(payload: unknown): Place[] {
  if (!isRecord(payload) || !Array.isArray(payload.features)) {
    throw new MapboxAdapterError("mapbox_error", "Mapbox request failed");
  }

  const places: Place[] = [];
  for (const feature of payload.features) {
    const place = mapFeatureToPlace(feature);
    if (place) {
      places.push(place);
    }
  }
  return places;
}

function mapFeatureToPlace(feature: unknown): Place | undefined {
  if (!isRecord(feature) || !isRecord(feature.properties) || !isRecord(feature.geometry)) {
    return undefined;
  }

  const name = feature.properties.name;
  const coordinates = feature.geometry.coordinates;
  if (typeof name !== "string" || name.trim() === "") {
    return undefined;
  }
  if (!isLngLat(coordinates)) {
    return undefined;
  }

  const place: Place = {
    name,
    longitude: coordinates[0],
    latitude: coordinates[1],
  };

  const fullAddress = firstString(
    feature.properties.full_address,
    feature.properties.place_formatted,
  );
  if (fullAddress) {
    place.fullAddress = fullAddress;
  }

  assignContextFields(place, feature.properties);
  return place;
}

function assignContextFields(
  place: Place,
  properties: Record<string, unknown>,
): void {
  const featureType = firstString(properties.feature_type);
  if (featureType) {
    place.featureType = featureType;
  }
  if (!isRecord(properties.context)) {
    return;
  }

  const context = properties.context;
  assignOptional(place, "regionName", contextField(context.region, "name"));
  assignOptional(place, "regionCode", contextField(context.region, "region_code"));
  assignOptional(
    place,
    "regionCodeFull",
    contextField(context.region, "region_code_full"),
  );
  assignOptional(place, "countryName", contextField(context.country, "name"));
  assignOptional(
    place,
    "countryCode",
    contextField(context.country, "country_code"),
  );
  assignOptional(place, "placeName", contextField(context.place, "name"));
  assignOptional(place, "placeId", contextField(context.place, "id"));
  assignOptional(place, "localityName", contextField(context.locality, "name"));
  assignOptional(place, "localityId", contextField(context.locality, "id"));
  assignOptional(
    place,
    "neighborhoodName",
    contextField(context.neighborhood, "name"),
  );
  assignOptional(place, "districtName", contextField(context.district, "name"));
}

function contextField(value: unknown, key: string): string | undefined {
  if (!isRecord(value)) {
    return undefined;
  }
  return firstString(value[key]);
}

function assignOptional(
  place: Place,
  key:
    | "regionName"
    | "regionCode"
    | "regionCodeFull"
    | "countryName"
    | "countryCode"
    | "placeName"
    | "localityName"
    | "neighborhoodName"
    | "districtName"
    | "placeId"
    | "localityId",
  value: string | undefined,
): void {
  if (value) {
    place[key] = value;
  }
}

function mapDirectionsToRoute(payload: unknown): Route {
  if (!isRecord(payload) || payload.code !== "Ok" || !Array.isArray(payload.routes)) {
    throw new MapboxAdapterError("mapbox_error", "Mapbox request failed");
  }

  const route = payload.routes[0];
  if (!isRecord(route) || !isRecord(route.geometry)) {
    throw new MapboxAdapterError("mapbox_error", "Mapbox request failed");
  }

  const distance = route.distance;
  const duration = route.duration;
  const coordinates = route.geometry.coordinates;
  if (
    typeof distance !== "number" ||
    typeof duration !== "number" ||
    !Array.isArray(coordinates)
  ) {
    throw new MapboxAdapterError("mapbox_error", "Mapbox request failed");
  }

  const geometry: Coordinates[] = [];
  for (const pair of coordinates) {
    if (!isLngLat(pair)) {
      throw new MapboxAdapterError("mapbox_error", "Mapbox request failed");
    }
    geometry.push({ longitude: pair[0], latitude: pair[1] });
  }

  return {
    distanceMeters: distance,
    durationSeconds: duration,
    geometry,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isLngLat(value: unknown): value is [number, number] {
  return (
    Array.isArray(value) &&
    value.length >= 2 &&
    typeof value[0] === "number" &&
    typeof value[1] === "number" &&
    Number.isFinite(value[0]) &&
    Number.isFinite(value[1])
  );
}

function firstString(...values: unknown[]): string | undefined {
  for (const value of values) {
    if (typeof value === "string" && value !== "") {
      return value;
    }
  }
  return undefined;
}
