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
      };
      if (proximity) {
        params.proximity = `${proximity.longitude},${proximity.latitude}`;
      }
      const payload = await requestJson("/search/geocode/v6/forward", params);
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

  return place;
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
