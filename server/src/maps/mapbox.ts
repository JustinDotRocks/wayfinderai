import { normalizePlaceText } from "./choosePlace.js";
import {
  MapboxAdapterError,
  type Coordinates,
  type GeographicArea,
  type GeocodePlaceOptions,
  type MapboxAdapter,
  type Place,
  type Route,
  type RouteLeg,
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
      options?: GeocodePlaceOptions,
    ): Promise<Place[]> {
      requireQuery(query);
      const params: Record<string, string> = {
        q: query,
        limit: "5",
        auto_complete: "false",
      };
      if (options?.types) {
        params.types = options.types;
      }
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

    async reverseGeocode(
      coordinates: Coordinates,
    ): Promise<GeographicArea | null> {
      requireCoordinates(coordinates);
      const payload = await requestJson("/search/geocode/v6/reverse", {
        longitude: String(coordinates.longitude),
        latitude: String(coordinates.latitude),
        language: "en",
      });
      return parseReverseGeographicArea(payload);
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

function requireCoordinates(coordinates: Coordinates): void {
  if (
    !Number.isFinite(coordinates.longitude) ||
    !Number.isFinite(coordinates.latitude)
  ) {
    throw new MapboxAdapterError(
      "invalid_input",
      "Coordinates must be finite numbers",
    );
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

  const mapboxId = firstString(feature.properties.mapbox_id);
  if (mapboxId) {
    place.mapboxId = mapboxId;
  }

  const fullAddress = firstString(
    feature.properties.full_address,
    feature.properties.place_formatted,
  );
  if (fullAddress) {
    place.fullAddress = fullAddress;
  }

  assignContextFields(place, feature.properties);
  assignCategoryFields(place, feature.properties);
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
  if (isRecord(properties.context)) {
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
    assignOptional(place, "localityName", contextField(context.locality, "name"));
    assignOptional(
      place,
      "neighborhoodName",
      contextField(context.neighborhood, "name"),
    );
    assignOptional(place, "districtName", contextField(context.district, "name"));
  }
  if (featureType === "place" && !place.placeName) {
    place.placeName = place.name;
  }
  if (featureType === "locality" && !place.localityName && !place.placeName) {
    place.localityName = place.name;
  }
}

function assignCategoryFields(
  place: Place,
  properties: Record<string, unknown>,
): void {
  const categories = stringList(properties.poi_category);
  if (categories) {
    place.poiCategory = categories;
  }
  const categoryIds = stringList(properties.poi_category_ids);
  if (categoryIds) {
    place.poiCategoryIds = categoryIds;
  }
}

function stringList(value: unknown): string[] | undefined {
  if (typeof value === "string" && value.trim() !== "") {
    return [value];
  }
  if (!Array.isArray(value)) {
    return undefined;
  }
  const items = value.filter(
    (item): item is string => typeof item === "string" && item.trim() !== "",
  );
  return items.length > 0 ? items : undefined;
}

function parseReverseGeographicArea(payload: unknown): GeographicArea | null {
  if (!isRecord(payload) || !Array.isArray(payload.features)) {
    throw new MapboxAdapterError("mapbox_error", "Mapbox request failed");
  }

  const collected: Record<keyof GeographicArea, string[]> = {
    municipality: [],
    regionName: [],
    regionCode: [],
    regionCodeFull: [],
    countryName: [],
    countryCode: [],
  };
  const placeNames: string[] = [];
  const localityNames: string[] = [];

  for (const feature of payload.features) {
    collectReverseFeature(feature, collected, placeNames, localityNames);
  }

  if (placeNames.length > 0) {
    collected.municipality.push(...placeNames);
  } else {
    collected.municipality.push(...localityNames);
  }

  const area: GeographicArea = {};
  assignConsensus(area, "municipality", collected.municipality);
  assignConsensus(area, "regionName", collected.regionName);
  assignConsensus(area, "regionCode", collected.regionCode);
  assignConsensus(area, "regionCodeFull", collected.regionCodeFull);
  assignConsensus(area, "countryName", collected.countryName);
  assignConsensus(area, "countryCode", collected.countryCode);

  if (
    !area.municipality &&
    !area.regionName &&
    !area.regionCode &&
    !area.regionCodeFull &&
    !area.countryName &&
    !area.countryCode
  ) {
    return null;
  }
  return area;
}

function collectReverseFeature(
  feature: unknown,
  collected: Record<keyof GeographicArea, string[]>,
  placeNames: string[],
  localityNames: string[],
): void {
  if (!isRecord(feature) || !isRecord(feature.properties)) {
    return;
  }
  const properties = feature.properties;
  const featureType = firstString(properties.feature_type);
  const featureName = firstString(properties.name);
  if (featureType === "place" && featureName) {
    placeNames.push(featureName);
  }
  if (featureType === "locality" && featureName) {
    localityNames.push(featureName);
  }
  if (featureType === "region") {
    if (featureName) {
      collected.regionName.push(featureName);
    }
    pushIfPresent(collected.regionCode, firstString(properties.region_code));
    pushIfPresent(
      collected.regionCodeFull,
      firstString(properties.region_code_full),
    );
  }
  if (featureType === "country") {
    if (featureName) {
      collected.countryName.push(featureName);
    }
    pushIfPresent(collected.countryCode, firstString(properties.country_code));
  }

  if (!isRecord(properties.context)) {
    return;
  }
  const context = properties.context;
  pushIfPresent(placeNames, contextField(context.place, "name"));
  pushIfPresent(localityNames, contextField(context.locality, "name"));
  pushIfPresent(collected.regionName, contextField(context.region, "name"));
  pushIfPresent(
    collected.regionCode,
    contextField(context.region, "region_code"),
  );
  pushIfPresent(
    collected.regionCodeFull,
    contextField(context.region, "region_code_full"),
  );
  pushIfPresent(collected.countryName, contextField(context.country, "name"));
  pushIfPresent(
    collected.countryCode,
    contextField(context.country, "country_code"),
  );
}

function assignConsensus(
  area: GeographicArea,
  key: keyof GeographicArea,
  values: string[],
): void {
  const distinct = distinctNormalized(values);
  if (distinct.length === 1) {
    area[key] = distinct[0];
  }
}

function distinctNormalized(values: string[]): string[] {
  const seen = new Set<string>();
  const distinct: string[] = [];
  for (const value of values) {
    const normalized = normalizePlaceText(value);
    if (normalized === "" || seen.has(normalized)) {
      continue;
    }
    seen.add(normalized);
    distinct.push(value);
  }
  return distinct;
}

function pushIfPresent(target: string[], value: string | undefined): void {
  if (value) {
    target.push(value);
  }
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
    | "districtName",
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

  const mapped: Route = {
    distanceMeters: distance,
    durationSeconds: duration,
    geometry,
  };
  const legs = mapRouteLegs(route.legs);
  if (legs) {
    mapped.legs = legs;
  }
  return mapped;
}

function mapRouteLegs(value: unknown): RouteLeg[] | undefined {
  if (!Array.isArray(value)) {
    return undefined;
  }
  const legs: RouteLeg[] = [];
  for (const entry of value) {
    if (
      !isRecord(entry) ||
      typeof entry.distance !== "number" ||
      typeof entry.duration !== "number" ||
      !Number.isFinite(entry.distance) ||
      !Number.isFinite(entry.duration) ||
      entry.distance < 0 ||
      entry.duration < 0
    ) {
      return undefined;
    }
    legs.push({
      distanceMeters: entry.distance,
      durationSeconds: entry.duration,
    });
  }
  return legs;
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
