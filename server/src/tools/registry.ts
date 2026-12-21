import type { ZodType } from "zod";
import type { Coordinates, MapboxAdapter } from "../maps/index.js";
import { ToolRegistryError } from "./errors.js";
import {
  computeRouteArgsSchema,
  geocodePlaceArgsSchema,
  searchNearbyPlacesArgsSchema,
} from "./schemas.js";

export type ToolContext = {
  currentLocation?: Coordinates;
  resolvedPlaces?: Record<string, Coordinates>;
};

const CURRENT_LOCATION = "current location";

export function createToolRegistry(adapter: MapboxAdapter) {
  return {
    async run(
      name: string,
      args: unknown,
      context?: ToolContext,
    ): Promise<unknown> {
      switch (name) {
        case "geocodePlace":
          return runGeocodePlace(adapter, args);
        case "searchNearbyPlaces":
          return runSearchNearbyPlaces(adapter, args, context);
        case "computeRoute":
          return runComputeRoute(adapter, args, context);
        default:
          throw new ToolRegistryError(
            "unknown_tool",
            `Unknown tool: ${name}`,
          );
      }
    },
  };
}

async function runGeocodePlace(
  adapter: MapboxAdapter,
  args: unknown,
): Promise<unknown> {
  const { queryText } = parseArgs(geocodePlaceArgsSchema, args);
  if (isCurrentLocation(queryText)) {
    throw new ToolRegistryError(
      "invalid_arguments",
      "geocodePlace cannot resolve current location",
    );
  }
  return adapter.geocodePlace(queryText);
}

async function runSearchNearbyPlaces(
  adapter: MapboxAdapter,
  args: unknown,
  context: ToolContext | undefined,
): Promise<unknown> {
  const { queryText, nearQueryText } = parseArgs(
    searchNearbyPlacesArgsSchema,
    args,
  );
  const proximity = await resolveCoordinates(adapter, nearQueryText, context);
  return adapter.searchNearbyPlaces({
    query: queryText,
    longitude: proximity.longitude,
    latitude: proximity.latitude,
  });
}

async function runComputeRoute(
  adapter: MapboxAdapter,
  args: unknown,
  context: ToolContext | undefined,
): Promise<unknown> {
  const { queryTexts } = parseArgs(computeRouteArgsSchema, args);
  if (queryTexts.some(isCurrentLocation) && !context?.currentLocation) {
    throw new ToolRegistryError(
      "missing_location",
      "Current location requires a GPS fix",
    );
  }
  const points: Coordinates[] = [];
  for (const queryText of queryTexts) {
    points.push(await resolveCoordinates(adapter, queryText, context));
  }
  return adapter.computeRoute(points);
}

async function resolveCoordinates(
  adapter: MapboxAdapter,
  queryText: string,
  context: ToolContext | undefined,
): Promise<Coordinates> {
  if (isCurrentLocation(queryText)) {
    const location = context?.currentLocation;
    if (!location) {
      throw new ToolRegistryError(
        "missing_location",
        "Current location requires a GPS fix",
      );
    }
    return {
      longitude: location.longitude,
      latitude: location.latitude,
    };
  }

  const resolved = lookupResolvedPlace(queryText, context);
  if (resolved) {
    return resolved;
  }
  if (context?.resolvedPlaces) {
    throw new ToolRegistryError(
      "place_not_found",
      "No place found for the given query",
    );
  }

  const places = await adapter.geocodePlace(queryText);
  const place = places[0];
  if (!place) {
    throw new ToolRegistryError(
      "place_not_found",
      "No place found for the given query",
    );
  }
  return { longitude: place.longitude, latitude: place.latitude };
}

function parseArgs<T>(schema: ZodType<T>, args: unknown): T {
  const parsed = schema.safeParse(args);
  if (!parsed.success) {
    throw new ToolRegistryError("invalid_arguments", "Invalid tool arguments");
  }
  return parsed.data;
}

function isCurrentLocation(queryText: string): boolean {
  return queryText.trim().toLowerCase() === CURRENT_LOCATION;
}

function lookupResolvedPlace(
  queryText: string,
  context: ToolContext | undefined,
): Coordinates | undefined {
  const places = context?.resolvedPlaces;
  if (!places) {
    return undefined;
  }

  const key = queryText.trim().toLowerCase();
  for (const [query, coordinates] of Object.entries(places)) {
    if (query.trim().toLowerCase() === key) {
      return {
        longitude: coordinates.longitude,
        latitude: coordinates.latitude,
      };
    }
  }
  return undefined;
}
