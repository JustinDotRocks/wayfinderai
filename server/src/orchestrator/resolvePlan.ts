import {
  lookupNamedPlace,
  PlaceClarificationError,
  type Coordinates,
  type MapboxAdapter,
  type Place,
  type PlaceChoice,
  type Route,
} from "../maps/index.js";
import { createToolRegistry, type ToolContext } from "../tools/index.js";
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

export type PlanClarification = {
  status: "clarification";
  clarification: {
    question: string;
    options: string[];
  };
};

export type PlanResolution = PlannedDraft | PlanClarification;

type NearbyHit = {
  queryText: string;
  nearQueryText: string;
  place: Place;
};

export async function resolvePlan(
  plan: TripPlan,
  adapter: MapboxAdapter,
  currentLocation?: Coordinates,
  executedToolCalls: TripPlan["proposedToolCalls"] = [],
  startingAddress?: string,
): Promise<PlanResolution> {
  const registry = createToolRegistry(adapter);
  const placeCache: Record<string, Place> = {};
  const nearby: NearbyHit[] = [];
  let proposedRoute = false;
  let proximity = currentLocation;

  const context = (): ToolContext => ({
    placeCache,
    ...(currentLocation ? { currentLocation } : {}),
    ...(proximity ? { proximity } : {}),
  });

  const rememberPlace = (queryText: string, place: Place) => {
    placeCache[normalize(queryText)] = place;
  };

  if (!currentLocation) {
    const originIsCurrentLocation =
      normalize(plan.origin.queryText) === "current location";
    const seedQuery = startingAddress
      ? startingAddress
      : originIsCurrentLocation
        ? undefined
        : plan.origin.queryText;
    if (seedQuery) {
      const seedCall = {
        name: "geocodePlace" as const,
        arguments: { queryText: seedQuery },
      };
      executedToolCalls.push(seedCall);
      let seedLookup: PlaceChoice;
      try {
        seedLookup = await lookupNamedPlace(adapter, seedQuery);
      } catch (error) {
        return clarificationOrThrow(error);
      }
      if (seedLookup.status === "clarification") {
        return toPlanClarification(seedLookup);
      }
      rememberPlace(seedQuery, seedLookup.place);
      proximity = {
        longitude: seedLookup.place.longitude,
        latitude: seedLookup.place.latitude,
      };
    }
  }

  for (const call of plan.proposedToolCalls) {
    if (call.name === "computeRoute") {
      proposedRoute = true;
      continue;
    }

    executedToolCalls.push(call);

    if (call.name === "geocodePlace") {
      const cached = lookupCachedPlace(call.arguments.queryText, placeCache);
      if (cached) {
        continue;
      }

      let namedLookup: PlaceChoice;
      try {
        namedLookup = proximity
          ? await lookupNamedPlace(adapter, call.arguments.queryText, proximity)
          : await lookupNamedPlace(adapter, call.arguments.queryText);
      } catch (error) {
        return clarificationOrThrow(error);
      }
      if (namedLookup.status === "clarification") {
        return toPlanClarification(namedLookup);
      }
      rememberPlace(call.arguments.queryText, namedLookup.place);
      continue;
    }

    let result: unknown;
    try {
      result = await registry.run(call.name, call.arguments, context());
    } catch (error) {
      return clarificationOrThrow(error);
    }
    nearby.push({
      queryText: call.arguments.queryText,
      nearQueryText: call.arguments.nearQueryText,
      place: requirePlace(result),
    });
  }

  if (!proposedRoute) {
    throw new OrchestratorError(
      "missing_route",
      "The plan did not include a route",
    );
  }

  const origin = resolveNamedPlace(
    plan.origin.queryText,
    placeCache,
    nearby,
    currentLocation,
    false,
  );
  const destination = resolveNamedPlace(
    plan.destination.queryText,
    placeCache,
    nearby,
    currentLocation,
    false,
  );
  const stops = plan.stops.map((stop) => ({
    ...resolveNamedPlace(
      stop.queryText,
      placeCache,
      nearby,
      currentLocation,
      true,
    ),
    kind: "waypoint" as const,
  }));

  const resolvedPlaces: Record<string, Coordinates> = {};
  for (const place of [origin, ...stops, destination]) {
    resolvedPlaces[place.queryText] = {
      longitude: place.longitude,
      latitude: place.latitude,
    };
  }

  const routeCall = {
    name: "computeRoute" as const,
    arguments: {
      queryTexts: [
        origin.queryText,
        ...stops.map((stop) => stop.queryText),
        destination.queryText,
      ],
    },
  };
  executedToolCalls.push(routeCall);

  let routeResult: unknown;
  try {
    routeResult = await registry.run(routeCall.name, routeCall.arguments, {
      ...context(),
      resolvedPlaces,
    });
  } catch (error) {
    return clarificationOrThrow(error);
  }

  return {
    status: "planned",
    objective: plan.objective,
    origin,
    destination,
    stops,
    route: requireRoute(routeResult),
  };
}

function clarificationOrThrow(error: unknown): PlanClarification {
  if (error instanceof PlaceClarificationError) {
    return {
      status: "clarification",
      clarification: {
        question: error.question,
        options: error.options,
      },
    };
  }
  throw new OrchestratorError("tool_failed", "A map tool failed");
}

function toPlanClarification(
  lookup: Extract<PlaceChoice, { status: "clarification" }>,
): PlanClarification {
  return {
    status: "clarification",
    clarification: {
      question: lookup.question,
      options: lookup.options,
    },
  };
}

function resolveNamedPlace(
  queryText: string,
  placeCache: Record<string, Place>,
  nearby: NearbyHit[],
  currentLocation: Coordinates | undefined,
  preferNearby: boolean,
): ResolvedPlace {
  if (normalize(queryText) === "current location") {
    if (!currentLocation) throw unresolvedPlace();
    return {
      queryText,
      name: "Current location",
      ...currentLocation,
    };
  }

  const place = lookupPlace(queryText, placeCache, nearby, preferNearby);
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
  placeCache: Record<string, Place>,
  nearby: NearbyHit[],
  preferNearby: boolean,
): Place | undefined {
  const nearbyMatch = matchNearbyPlace(queryText, nearby);
  if (nearbyMatch === "ambiguous") {
    return undefined;
  }

  const cachedPlace = lookupCachedPlace(queryText, placeCache);
  if (preferNearby) {
    return nearbyMatch ?? cachedPlace;
  }
  return cachedPlace ?? nearbyMatch;
}

function lookupCachedPlace(
  queryText: string,
  placeCache: Record<string, Place>,
): Place | undefined {
  const key = normalize(queryText);
  for (const [query, place] of Object.entries(placeCache)) {
    if (normalize(query) === key) {
      return place;
    }
  }
  return undefined;
}

function matchNearbyPlace(
  queryText: string,
  nearby: NearbyHit[],
): Place | "ambiguous" | undefined {
  const key = normalize(queryText);
  const matches = nearby.filter((hit) => {
    const pair = `${normalize(hit.queryText)} near ${normalize(hit.nearQueryText)}`;
    return normalize(hit.queryText) === key || pair === key;
  });
  if (matches.length > 1) {
    return "ambiguous";
  }
  return matches[0]?.place;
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
