import {
  areaFromPlace,
  createReverseLookupSession,
  isCurrentLocationQuery,
  isQualifiedQuery,
  lookupNamedPlace,
  MapboxAdapterError,
  PLAN_REVERSE_BUDGET,
  PlaceClarificationError,
  verifyPlaceGeography,
  type Coordinates,
  type GeographicArea,
  type MapboxAdapter,
  type NamedLookupContext,
  type Place,
  type PlaceChoice,
  type ResolvedPlanningArea,
  type ReverseLookupSession,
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

type GeographicState = {
  reverse: ReverseLookupSession;
  gpsArea?: GeographicArea;
  gpsRequired: boolean;
  manualArea?: GeographicArea;
  manualPoint?: Coordinates;
  startingAddressArea?: GeographicArea;
  startingAddressPoint?: Coordinates;
  originArea?: GeographicArea;
  originPoint?: Coordinates;
};

export async function resolvePlan(
  plan: TripPlan,
  adapter: MapboxAdapter,
  currentLocation?: Coordinates,
  executedToolCalls: TripPlan["proposedToolCalls"] = [],
  startingAddress?: string,
  planningArea?: ResolvedPlanningArea,
): Promise<PlanResolution> {
  const registry = createToolRegistry(adapter);
  const placeCache: Record<string, Place> = {};
  const nearby: NearbyHit[] = [];
  let proposedRoute = false;

  const state: GeographicState = {
    reverse: createReverseLookupSession(adapter, PLAN_REVERSE_BUDGET),
    gpsRequired: false,
    ...(planningArea
      ? { manualArea: planningArea.area, manualPoint: planningArea.coordinates }
      : {}),
  };

  const rememberPlace = (queryText: string, place: Place) => {
    placeCache[normalize(queryText)] = place;
  };

  proposedRoute = plan.proposedToolCalls.some(
    (call) => call.name === "computeRoute",
  );

  try {
    state.gpsRequired = gpsGeographyNeeded(
      plan,
      currentLocation,
      startingAddress,
      planningArea,
    );
    if (state.gpsRequired && currentLocation) {
      const gpsLookup = await state.reverse.lookup(currentLocation);
      if (gpsLookup.status === "exhausted" || gpsLookup.area === null) {
        state.gpsArea = gpsLookup.status === "ok" ? gpsLookup.area ?? undefined : undefined;
      } else {
        state.gpsArea = gpsLookup.area;
      }
    }
  } catch (error) {
    if (error instanceof MapboxAdapterError && state.gpsRequired) {
      throw error;
    }
    if (state.gpsRequired) {
      throw error;
    }
  }

  const lookupContext = (queryText: string, originLookup: boolean): NamedLookupContext => ({
    reverse: state.reverse,
    ...activeAreaFor(queryText, originLookup, state, currentLocation),
  });

    const proximityFor = (
    queryText: string,
    originLookup: boolean,
  ): Coordinates | undefined => {
    if (isQualifiedQuery(queryText) || isCurrentLocationQuery(queryText)) {
      return undefined;
    }
    if (
      state.startingAddressPoint &&
      normalize(queryText) !== normalize(startingAddress ?? "")
    ) {
      return state.startingAddressPoint;
    }
    if (
      !originLookup &&
      state.originPoint &&
      !isCurrentLocationQuery(plan.origin.queryText) &&
      normalize(queryText) !== normalize(plan.origin.queryText)
    ) {
      return state.originPoint;
    }
    if (state.manualPoint) {
      return state.manualPoint;
    }
    return currentLocation;
  };

  const resolveNamed = async (
    queryText: string,
    originLookup: boolean,
  ): Promise<PlanClarification | Place> => {
    if (isCurrentLocationQuery(queryText)) {
      if (!currentLocation) {
        throw unresolvedPlace();
      }
      return {
        name: "Current location",
        longitude: currentLocation.longitude,
        latitude: currentLocation.latitude,
      };
    }
    const cached = lookupCachedPlace(queryText, placeCache);
    if (cached) {
      return cached;
    }
    const namedLookup = await lookupNamedPlace(
      adapter,
      queryText,
      proximityFor(queryText, originLookup),
      lookupContext(queryText, originLookup),
    );
    if (namedLookup.status === "clarification") {
      return toPlanClarification(namedLookup);
    }
    rememberPlace(queryText, namedLookup.place);
    return namedLookup.place;
  };

  try {
    if (!currentLocation) {
      const originIsCurrentLocation = isCurrentLocationQuery(plan.origin.queryText);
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
        const seedLookup = await resolveNamed(seedQuery, true);
        if (isClarification(seedLookup)) {
          return seedLookup;
        }
        const area = await areaForResolvedPlace(seedLookup, state.reverse);
        if (startingAddress) {
          state.startingAddressArea = area;
          state.startingAddressPoint = {
            longitude: seedLookup.longitude,
            latitude: seedLookup.latitude,
          };
        } else {
          state.originArea = area;
          state.originPoint = {
            longitude: seedLookup.longitude,
            latitude: seedLookup.latitude,
          };
        }
      }
    } else if (!isCurrentLocationQuery(plan.origin.queryText)) {
      const originResult = await resolveNamed(plan.origin.queryText, true);
      if (isClarification(originResult)) {
        return originResult;
      }
      state.originArea = await areaForResolvedPlace(originResult, state.reverse);
      state.originPoint = {
        longitude: originResult.longitude,
        latitude: originResult.latitude,
      };
    } else if (currentLocation) {
      state.originPoint = currentLocation;
      if (state.gpsArea) {
        state.originArea = state.gpsArea;
      }
    }

    for (const call of plan.proposedToolCalls) {
      if (call.name === "computeRoute") {
        continue;
      }
      if (call.name === "geocodePlace") {
        const queryText = call.arguments.queryText;
        executedToolCalls.push(call);
        if (lookupCachedPlace(queryText, placeCache)) {
          continue;
        }
        const originLookup =
          normalize(queryText) === normalize(plan.origin.queryText);
        const namedLookup = await resolveNamed(queryText, originLookup);
        if (isClarification(namedLookup)) {
          return namedLookup;
        }
        if (originLookup && !state.originArea) {
          state.originArea = await areaForResolvedPlace(
            namedLookup,
            state.reverse,
          );
          state.originPoint = {
            longitude: namedLookup.longitude,
            latitude: namedLookup.latitude,
          };
        }
        continue;
      }

      executedToolCalls.push(call);
      const context: ToolContext = {
        placeCache,
        reverse: state.reverse,
        lookupContext: lookupContext(call.arguments.nearQueryText, false),
        ...(currentLocation ? { currentLocation } : {}),
        ...(proximityFor(call.arguments.nearQueryText, false)
          ? { proximity: proximityFor(call.arguments.nearQueryText, false) }
          : {}),
        ...activeAreaFor(
          call.arguments.nearQueryText,
          false,
          state,
          currentLocation,
        ),
      };
      const result = await registry.run(call.name, call.arguments, context);
      nearby.push({
        queryText: call.arguments.queryText,
        nearQueryText: call.arguments.nearQueryText,
        place: requirePlace(result),
      });
    }
  } catch (error) {
    return clarificationOrThrow(error);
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
      placeCache,
      resolvedPlaces,
      reverse: state.reverse,
      ...(currentLocation ? { currentLocation } : {}),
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

function gpsGeographyNeeded(
  plan: TripPlan,
  currentLocation: Coordinates | undefined,
  startingAddress: string | undefined,
  planningArea: ResolvedPlanningArea | undefined,
): boolean {
  if (!currentLocation) {
    return false;
  }
  if (planningArea) {
    return false;
  }
  if (startingAddress) {
    return false;
  }

  const queries = [
    plan.origin.queryText,
    plan.destination.queryText,
    ...plan.stops.map((stop) => stop.queryText),
    ...plan.proposedToolCalls.flatMap((call) => {
      if (call.name === "geocodePlace") {
        return [call.arguments.queryText];
      }
      if (call.name === "searchNearbyPlaces") {
        return [call.arguments.queryText, call.arguments.nearQueryText];
      }
      return [];
    }),
  ];

  const unqualified = queries.filter(
    (query) =>
      !isCurrentLocationQuery(query) && !isQualifiedQuery(query),
  );
  if (unqualified.length === 0) {
    return false;
  }
  if (
    !isCurrentLocationQuery(plan.origin.queryText) &&
    unqualified.every(
      (query) => normalize(query) === normalize(plan.origin.queryText),
    )
  ) {
    return true;
  }
  return true;
}

function activeAreaFor(
  queryText: string,
  originLookup: boolean,
  state: GeographicState,
  currentLocation: Coordinates | undefined,
): { activeArea?: GeographicArea } {
  if (isQualifiedQuery(queryText)) {
    return {};
  }
  if (originLookup) {
    if (state.manualArea) {
      return { activeArea: state.manualArea };
    }
    if (state.gpsArea) {
      return { activeArea: state.gpsArea };
    }
    return {};
  }
  if (state.startingAddressArea) {
    return { activeArea: state.startingAddressArea };
  }
  if (state.originArea) {
    return { activeArea: state.originArea };
  }
  if (state.manualArea) {
    return { activeArea: state.manualArea };
  }
  if (state.gpsArea) {
    return { activeArea: state.gpsArea };
  }
  if (currentLocation && state.gpsRequired && !state.gpsArea) {
    return {};
  }
  return {};
}

async function areaForResolvedPlace(
  place: Place,
  reverse: ReverseLookupSession,
): Promise<GeographicArea> {
  const verification = await verifyPlaceGeography(place, reverse, {
    locality: true,
  });
  if (verification.status === "verified") {
    return areaFromPlace(verification.place);
  }
  return areaFromPlace(place);
}

function isClarification(
  value: PlanClarification | Place,
): value is PlanClarification {
  return "status" in value && value.status === "clarification";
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
  if (error instanceof MapboxAdapterError) {
    throw error;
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
