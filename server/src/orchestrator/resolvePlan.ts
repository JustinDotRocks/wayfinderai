import type { Coordinates, MapboxAdapter, Place, Route } from "../maps/index.js";
import { createToolRegistry } from "../tools/index.js";
import { OrchestratorError } from "./errors.js";
import type { TripPlan } from "./tripPlanSchema.js";

export type ResolvedPlace = {
  queryText: string;
  name: string;
  longitude: number;
  latitude: number;
};

export type ResolvedStop = ResolvedPlace & { kind: "waypoint" };

export type PlannedDraft = {
  status: "planned";
  objective: TripPlan["objective"];
  origin: ResolvedPlace;
  destination: ResolvedPlace;
  stops: ResolvedStop[];
  route: Route;
};

type NearbyHit = { queryText: string; place: Place };

export async function resolvePlan(
  plan: TripPlan,
  adapter: MapboxAdapter,
  currentLocation?: Coordinates,
): Promise<PlannedDraft> {
  const registry = createToolRegistry(adapter);
  const context = currentLocation ? { currentLocation } : undefined;
  const geocoded = new Map<string, Place>();
  const nearby: NearbyHit[] = [];
  let route: Route | undefined;

  for (const call of plan.proposedToolCalls) {
    let result: unknown;
    try {
      result = await registry.run(call.name, call.arguments, context);
    } catch {
      throw new OrchestratorError("tool_failed", "A map tool failed");
    }

    if (call.name === "geocodePlace") {
      geocoded.set(normalize(call.arguments.queryText), requirePlace(result));
    } else if (call.name === "searchNearbyPlaces") {
      nearby.push({
        queryText: call.arguments.queryText,
        place: requirePlace(result),
      });
    } else {
      route = requireRoute(result);
    }
  }

  if (!route) {
    throw new OrchestratorError(
      "missing_route",
      "The plan did not include a route",
    );
  }

  const resolve = (queryText: string) =>
    resolveNamedPlace(queryText, geocoded, nearby, currentLocation);

  return {
    status: "planned",
    objective: plan.objective,
    origin: resolve(plan.origin.queryText),
    destination: resolve(plan.destination.queryText),
    stops: plan.stops.map((stop) => ({
      ...resolve(stop.queryText),
      kind: "waypoint",
    })),
    route,
  };
}

function resolveNamedPlace(
  queryText: string,
  geocoded: Map<string, Place>,
  nearby: NearbyHit[],
  currentLocation: Coordinates | undefined,
): ResolvedPlace {
  if (normalize(queryText) === "current location") {
    if (!currentLocation) throw unresolvedPlace();
    return {
      queryText,
      name: "Current location",
      ...currentLocation,
    };
  }

  const place = lookupPlace(queryText, geocoded, nearby);
  if (!place) throw unresolvedPlace();
  return {
    queryText,
    name: place.name,
    longitude: place.longitude,
    latitude: place.latitude,
  };
}

function lookupPlace(
  queryText: string,
  geocoded: Map<string, Place>,
  nearby: NearbyHit[],
): Place | undefined {
  const key = normalize(queryText);
  const geocodedPlace = geocoded.get(key);
  if (geocodedPlace) return geocodedPlace;

  const exact = nearby.filter((hit) => normalize(hit.queryText) === key);
  if (exact.length === 1) return exact[0]?.place;
  if (exact.length > 1) return undefined;

  const contained = nearby.filter((hit) =>
    key.includes(normalize(hit.queryText)),
  );
  return contained.length === 1 ? contained[0]?.place : undefined;
}

function requirePlace(result: unknown): Place {
  if (!Array.isArray(result) || result.length === 0 || !isPlace(result[0])) {
    throw unresolvedPlace();
  }
  return result[0];
}

function requireRoute(result: unknown): Route {
  if (!isRoute(result)) {
    throw new OrchestratorError("tool_failed", "A map tool failed");
  }
  return result;
}

function isPlace(value: unknown): value is Place {
  return (
    isRecord(value) &&
    typeof value.name === "string" &&
    value.name !== "" &&
    isFiniteNumber(value.longitude) &&
    isFiniteNumber(value.latitude)
  );
}

function isRoute(value: unknown): value is Route {
  return (
    isRecord(value) &&
    isFiniteNumber(value.distanceMeters) &&
    isFiniteNumber(value.durationSeconds) &&
    Array.isArray(value.geometry) &&
    value.geometry.every(
      (point) =>
        isRecord(point) &&
        isFiniteNumber(point.longitude) &&
        isFiniteNumber(point.latitude),
    )
  );
}

function unresolvedPlace(): OrchestratorError {
  return new OrchestratorError(
    "unresolved_place",
    "A needed place could not be resolved",
  );
}

function normalize(queryText: string): string {
  return queryText.trim().toLowerCase();
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}
