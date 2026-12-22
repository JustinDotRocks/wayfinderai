import {
  areaFromPlace,
  createReverseLookupSession,
  isAdministrativeFeature,
  isCurrentLocationQuery,
  isQualifiedQuery,
  lookupNamedPlace,
  MapboxAdapterError,
  municipalityName,
  namesMunicipality,
  normalizePlaceText,
  PLAN_REVERSE_BUDGET,
  PlaceClarificationError,
  verifyPlaceGeographyOrKeep,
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
  gpsLookupDone: boolean;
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
  reverse?: ReverseLookupSession,
): Promise<PlanResolution> {
  const registry = createToolRegistry(adapter);
  const placeCache: Record<string, Place> = {};
  const nearby: NearbyHit[] = [];
  let proposedRoute = false;

  const state: GeographicState = {
    reverse: reverse ?? createReverseLookupSession(adapter, PLAN_REVERSE_BUDGET),
    gpsLookupDone: false,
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

  const lookupContext = (
    queryText: string,
    originLookup: boolean,
    existingPlaces?: Place[],
    includeGpsArea = true,
  ): NamedLookupContext => ({
    reverse: state.reverse,
    ...(existingPlaces ? { existingPlaces } : {}),
    ...activeAreaFor(
      queryText,
      originLookup,
      state,
      currentLocation,
      includeGpsArea,
    ),
  });

  const ensureGpsGeography = async (): Promise<void> => {
    if (
      !currentLocation ||
      planningArea ||
      startingAddress ||
      state.gpsLookupDone
    ) {
      return;
    }
    state.gpsLookupDone = true;
    state.gpsRequired = true;
    const gpsLookup = await state.reverse.lookup(currentLocation);
    if (gpsLookup.status === "ok" && gpsLookup.area) {
      state.gpsArea = gpsLookup.area;
      if (isCurrentLocationQuery(plan.origin.queryText)) {
        state.originArea = gpsLookup.area;
      }
    }
  };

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
    const proximity = proximityFor(queryText, originLookup);
    const places = await fetchNamedPlaces(adapter, queryText, proximity);
    const needsGps = gpsContextNeeded(
      queryText,
      originLookup,
      state,
      currentLocation,
    );
    const fallbackToGpsMunicipality = async (
      lookup: PlaceChoice,
    ): Promise<PlaceChoice> => {
      if (
        originLookup ||
        lookup.status !== "clarification" ||
        lookup.noActiveMunicipalityMatch !== true ||
        !currentLocation ||
        state.manualArea ||
        state.startingAddressArea ||
        isQualifiedQuery(queryText) ||
        !state.originArea?.municipality
      ) {
        return lookup;
      }
      try {
        await ensureGpsGeography();
      } catch {
        return lookup;
      }
      const gpsMunicipality = state.gpsArea?.municipality;
      const originMunicipality = state.originArea?.municipality;
      if (
        !gpsMunicipality ||
        !originMunicipality ||
        gpsMunicipality.trim().toLowerCase() ===
          originMunicipality.trim().toLowerCase()
      ) {
        return lookup;
      }
      const retry = await lookupNamedPlace(adapter, queryText, proximity, {
        reverse: state.reverse,
        existingPlaces: places,
        activeArea: state.gpsArea,
      });
      if (retry.status !== "resolved") {
        return lookup;
      }
      const retryMunicipality = municipalityName(retry.place);
      if (
        !retryMunicipality ||
        normalizePlaceText(retryMunicipality) !==
          normalizePlaceText(gpsMunicipality)
      ) {
        return lookup;
      }
      return retry;
    };
    let namedLookup: PlaceChoice;
    if (needsGps && state.gpsLookupDone) {
      namedLookup = await lookupNamedPlace(
        adapter,
        queryText,
        proximity,
        lookupContext(queryText, originLookup, places, true),
      );
    } else {
      namedLookup = await lookupNamedPlace(
        adapter,
        queryText,
        proximity,
        lookupContext(queryText, originLookup, places, false),
      );
      if (needsGps && !decidedWithoutGps(queryText, namedLookup)) {
        await ensureGpsGeography();
        namedLookup = await lookupNamedPlace(
          adapter,
          queryText,
          proximity,
          lookupContext(queryText, originLookup, places, true),
        );
      }
    }
    namedLookup = await fallbackToGpsMunicipality(namedLookup);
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
      if (
        !isCurrentLocationQuery(call.arguments.nearQueryText) &&
        !lookupCachedPlace(call.arguments.nearQueryText, placeCache)
      ) {
        const anchorLookup = await resolveNamed(
          call.arguments.nearQueryText,
          false,
        );
        if (isClarification(anchorLookup)) {
          return anchorLookup;
        }
      }
      if (
        gpsContextNeeded(
          call.arguments.nearQueryText,
          false,
          state,
          currentLocation,
        )
      ) {
        await ensureGpsGeography();
      }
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

function gpsContextNeeded(
  queryText: string,
  originLookup: boolean,
  state: GeographicState,
  currentLocation: Coordinates | undefined,
): boolean {
  if (!currentLocation) {
    return false;
  }
  if (state.manualArea || state.startingAddressArea) {
    return false;
  }
  if (isQualifiedQuery(queryText) || isCurrentLocationQuery(queryText)) {
    return false;
  }
  if (originLookup) {
    return true;
  }
  if (state.originArea && state.originArea !== state.gpsArea) {
    return false;
  }
  return true;
}

function decidedWithoutGps(queryText: string, lookup: PlaceChoice): boolean {
  if (lookup.status !== "resolved") {
    return false;
  }
  if (isAdministrativeFeature(lookup.place)) {
    return true;
  }
  const municipality = municipalityName(lookup.place);
  if (!municipality) {
    return false;
  }
  return namesMunicipality(queryText, municipality, [lookup.place]);
}

async function fetchNamedPlaces(
  adapter: MapboxAdapter,
  queryText: string,
  proximity: Coordinates | undefined,
): Promise<Place[]> {
  if (isQualifiedQuery(queryText)) {
    return adapter.geocodePlace(queryText);
  }
  if (proximity) {
    return adapter.geocodePlace(queryText, proximity);
  }
  return adapter.geocodePlace(queryText);
}

function activeAreaFor(
  queryText: string,
  originLookup: boolean,
  state: GeographicState,
  currentLocation: Coordinates | undefined,
  includeGpsArea = true,
): { activeArea?: GeographicArea } {
  if (isQualifiedQuery(queryText)) {
    return {};
  }
  if (state.manualArea) {
    return { activeArea: state.manualArea };
  }
  if (originLookup) {
    if (state.startingAddressArea) {
      return { activeArea: state.startingAddressArea };
    }
    if (includeGpsArea && state.gpsArea) {
      return { activeArea: state.gpsArea };
    }
    return {};
  }
  if (state.startingAddressArea) {
    return { activeArea: state.startingAddressArea };
  }
  if (
    state.originArea &&
    (includeGpsArea || state.originArea !== state.gpsArea)
  ) {
    return { activeArea: state.originArea };
  }
  if (includeGpsArea && state.gpsArea) {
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
  const verification = await verifyPlaceGeographyOrKeep(place, reverse, {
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
    ) &&
    (value.legs === undefined ||
      (Array.isArray(value.legs) &&
        value.legs.every(
          (leg) =>
            isRecord(leg) &&
            isFiniteNumber(leg.distanceMeters) &&
            leg.distanceMeters >= 0 &&
            isFiniteNumber(leg.durationSeconds) &&
            leg.durationSeconds >= 0,
        )))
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
