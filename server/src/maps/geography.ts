import {
  collapseDuplicatePlaces,
  nameMatchKind,
  normalizePlaceText,
  placePhrase,
  qualifierStatus,
  requiredQualifiers,
  uniquePlaceLabels,
} from "./choosePlace.js";
import {
  MapboxAdapterError,
  type Coordinates,
  type GeographicArea,
  type MapboxAdapter,
  type Place,
  type PlaceChoice,
} from "./types.js";

export const PLAN_REVERSE_BUDGET = 8;
export const DISPLAY_REVERSE_BUDGET = 1;
export const PLANNING_AREA_TYPES = "place,locality";

const TWO_LETTER_QUALIFIER = /^[a-z]{2}$/;
const GENERIC_PLACE_OPTION = "I will type the place name";
const ADMINISTRATIVE_FEATURE_TYPES = new Set([
  "place",
  "locality",
  "region",
  "country",
]);

export type QualifierStatus = "match" | "conflict" | "missing";

export type ReverseLookupResult =
  | { status: "ok"; area: GeographicArea | null }
  | { status: "exhausted" };

export type ReverseLookupSession = {
  lookup(coordinates: Coordinates): Promise<ReverseLookupResult>;
  remaining(): number;
};

export type NamedLookupContext = {
  reverse: ReverseLookupSession;
  activeArea?: GeographicArea;
  existingPlaces?: Place[];
};

export type ResolvedPlanningArea = {
  area: GeographicArea;
  coordinates: Coordinates;
};

export function createReverseLookupSession(
  adapter: MapboxAdapter,
  budget: number,
): ReverseLookupSession {
  const cache = new Map<string, GeographicArea | null>();
  let remaining = budget;

  return {
    remaining() {
      return remaining;
    },
    async lookup(coordinates: Coordinates): Promise<ReverseLookupResult> {
      const key = `${coordinates.longitude},${coordinates.latitude}`;
      if (cache.has(key)) {
        return { status: "ok", area: cache.get(key) ?? null };
      }
      if (remaining <= 0) {
        return { status: "exhausted" };
      }
      remaining -= 1;
      const area = await adapter.reverseGeocode(coordinates);
      cache.set(key, area);
      return { status: "ok", area };
    },
  };
}

export function areaFromPlace(place: Place): GeographicArea {
  const area: GeographicArea = {};
  const municipality = municipalityName(place);
  if (municipality) {
    area.municipality = municipality;
  }
  if (place.regionName) {
    area.regionName = place.regionName;
  }
  if (place.regionCode) {
    area.regionCode = place.regionCode;
  }
  if (place.regionCodeFull) {
    area.regionCodeFull = place.regionCodeFull;
  }
  if (place.countryName) {
    area.countryName = place.countryName;
  }
  if (place.countryCode) {
    area.countryCode = place.countryCode;
  }
  return area;
}

export function municipalityName(place: Place): string | undefined {
  if (place.placeName) {
    return place.placeName;
  }
  if (place.localityName) {
    return place.localityName;
  }
  if (place.featureType === "place" || place.featureType === "locality") {
    return place.name;
  }
  return undefined;
}

export function isAdministrativeFeature(place: Place): boolean {
  return Boolean(
    place.featureType && ADMINISTRATIVE_FEATURE_TYPES.has(place.featureType),
  );
}

export function isQualifiedQuery(queryText: string): boolean {
  return requiredQualifiers(queryText).length > 0;
}

export function isCurrentLocationQuery(queryText: string): boolean {
  return queryText.trim().toLowerCase() === "current location";
}

export function mergeReverseIntoPlace(
  place: Place,
  area: GeographicArea,
): Place | "conflict" {
  const merged: Place = { ...place };
  if (
    mergeField(merged, "placeName", area.municipality) === "conflict" ||
    mergeMunicipalityLocality(merged, area.municipality) === "conflict" ||
    mergeField(merged, "regionName", area.regionName) === "conflict" ||
    mergeField(merged, "regionCode", area.regionCode) === "conflict" ||
    mergeField(merged, "regionCodeFull", area.regionCodeFull) === "conflict" ||
    mergeField(merged, "countryName", area.countryName) === "conflict" ||
    mergeField(merged, "countryCode", area.countryCode) === "conflict"
  ) {
    return "conflict";
  }
  if (!merged.placeName && area.municipality) {
    merged.placeName = area.municipality;
  }
  return merged;
}

export function regionallyCompatible(
  candidate: GeographicArea,
  active: GeographicArea,
): boolean {
  const region = compareRegion(candidate, active);
  const country = compareCountry(candidate, active);
  if (region === "conflict" || country === "conflict") {
    return false;
  }
  return true;
}

export function namesMunicipality(
  placeText: string,
  municipality: string,
  responsePlaces: Place[],
): boolean {
  const normalizedText = normalizePlaceText(placePhrase(placeText));
  const normalizedMunicipality = normalizePlaceText(municipality);
  if (normalizedText === "" || normalizedMunicipality === "") {
    return false;
  }
  if (normalizedText === normalizedMunicipality) {
    return true;
  }
  if (!hasCompleteMunicipalityAffix(normalizedText, normalizedMunicipality)) {
    return false;
  }
  return !responsePlaces.some((place) => {
    if (place.featureType !== "place" && place.featureType !== "locality") {
      return false;
    }
    const normalizedName = normalizePlaceText(place.name);
    return (
      normalizedName === normalizedText &&
      normalizedName !== normalizedMunicipality &&
      hasCompleteMunicipalityAffix(normalizedName, normalizedMunicipality)
    );
  });
}

export function relativePlaceMatch(
  queryText: string,
  place: Place,
  activeMunicipality: string,
): boolean {
  const candidateMunicipality = municipalityName(place);
  if (
    !candidateMunicipality ||
    normalizePlaceText(candidateMunicipality) !==
      normalizePlaceText(activeMunicipality)
  ) {
    return false;
  }
  const query = normalizePlaceText(placePhrase(queryText));
  const name = normalizePlaceText(place.name);
  const municipality = normalizePlaceText(activeMunicipality);
  if (query === "" || name === "" || municipality === "") {
    return false;
  }
  return (
    name === query ||
    name === `${query} ${municipality}` ||
    name === `${municipality} ${query}`
  );
}

export type PlaceGeographyNeed = {
  qualifiers?: boolean;
  locality?: boolean;
  queryText?: string;
};

export type PlaceGeographyVerification =
  | { status: "verified"; place: Place }
  | { status: "rejected" }
  | { status: "unverified" }
  | { status: "exhausted" };

export async function verifyPlaceGeography(
  place: Place,
  reverse: ReverseLookupSession,
  needed: PlaceGeographyNeed,
): Promise<PlaceGeographyVerification> {
  const qualifierMissing = missingQualifier(place, needed);
  const localityMissing =
    needed.locality === true && municipalityName(place) === undefined;
  const regionMissing =
    needed.locality === true &&
    !place.regionName &&
    !place.regionCode &&
    !place.regionCodeFull;
  const countryMissing =
    needed.locality === true && !place.countryName && !place.countryCode;

  if (!qualifierMissing && !localityMissing && !regionMissing && !countryMissing) {
    return { status: "verified", place };
  }

  const reverseResult = await reverse.lookup({
    longitude: place.longitude,
    latitude: place.latitude,
  });
  if (reverseResult.status === "exhausted") {
    return { status: "exhausted" };
  }
  if (reverseResult.area === null) {
    return { status: "unverified" };
  }
  const merged = mergeReverseIntoPlace(place, reverseResult.area);
  if (merged === "conflict") {
    return { status: "rejected" };
  }
  return { status: "verified", place: merged };
}

export async function verifyPlaceGeographyOrKeep(
  place: Place,
  reverse: ReverseLookupSession,
  needed: PlaceGeographyNeed,
): Promise<PlaceGeographyVerification> {
  try {
    return await verifyPlaceGeography(place, reverse, needed);
  } catch (error) {
    if (
      error instanceof MapboxAdapterError &&
      optionalReverseFailureKeepsPlace(place, needed)
    ) {
      return { status: "verified", place };
    }
    throw error;
  }
}

function missingQualifier(place: Place, needed: PlaceGeographyNeed): boolean {
  return (
    needed.qualifiers === true &&
    needed.queryText !== undefined &&
    requiredQualifiers(needed.queryText).some(
      (qualifier) => qualifierStatus(place, qualifier) === "missing",
    )
  );
}

function optionalReverseFailureKeepsPlace(
  place: Place,
  needed: PlaceGeographyNeed,
): boolean {
  if (missingQualifier(place, needed)) {
    return false;
  }
  return isAdministrativeFeature(place) || municipalityName(place) !== undefined;
}

export type PlanningAreaChoice =
  | { status: "resolved"; place: Place; area: GeographicArea }
  | Extract<PlaceChoice, { status: "clarification" }>;

export async function resolvePlanningArea(
  adapter: MapboxAdapter,
  municipality: string,
  region: string | undefined,
  reverse: ReverseLookupSession,
): Promise<PlanningAreaChoice> {
  const queryText = region ? `${municipality}, ${region}` : municipality;
  const places = await adapter.geocodePlace(queryText, undefined, {
    types: PLANNING_AREA_TYPES,
  });
  const exact = places.filter(
    (place) =>
      nameMatchKind(municipality, { ...place, name: place.name }) === "exact" ||
      normalizePlaceText(place.name) === normalizePlaceText(municipality),
  );

  const verified: Place[] = [];
  let unverifiedExact = 0;
  for (const candidate of collapseDuplicatePlaces(exact)) {
    if (region) {
      const status = qualifierStatus(candidate, normalizePlaceText(region));
      if (status === "conflict") {
        continue;
      }
      if (status === "missing") {
        const verification = await verifyPlaceGeographyOrKeep(
          candidate,
          reverse,
          {
            qualifiers: true,
            queryText,
          },
        );
        if (verification.status === "exhausted") {
          unverifiedExact += 1;
          continue;
        }
        if (verification.status !== "verified") {
          continue;
        }
        if (
          qualifierStatus(verification.place, normalizePlaceText(region)) !==
          "match"
        ) {
          continue;
        }
        verified.push(verification.place);
        continue;
      }
    }
    verified.push(candidate);
  }

  if (unverifiedExact > 0 && verified.length + unverifiedExact > 1) {
    return planningAreaClarification(municipality, [...verified, ...exact]);
  }
  if (unverifiedExact > 0) {
    return planningAreaClarification(municipality, exact);
  }

  const distinct = collapseDuplicatePlaces(verified);
  if (distinct.length === 1) {
    const place = distinct[0]!;
    return {
      status: "resolved",
      place,
      area: areaFromPlace(place),
    };
  }
  return planningAreaClarification(municipality, distinct.length > 0 ? distinct : exact);
}

export function planningAreaClarification(
  municipality: string,
  places: Place[],
): Extract<PlaceChoice, { status: "clarification" }> {
  const labels = uniquePlanningAreaLabels(places);
  return {
    status: "clarification",
    question: `Which planning area did you mean by "${municipality}"?`,
    options: [...(labels ?? []), GENERIC_PLACE_OPTION],
  };
}

export function namedPlaceClarification(
  queryText: string,
  places: Place[],
  confirm: boolean,
  includeGeneric = true,
): PlaceChoice {
  const labels = uniquePlaceLabels(places);
  if (!labels && places.length > 0) {
    return {
      status: "clarification",
      question: "Please provide a more specific place name or address.",
      options: [GENERIC_PLACE_OPTION],
    };
  }
  return {
    status: "clarification",
    question: confirm
      ? `Please confirm the place for "${queryText}" or type a clearer name.`
      : `Which place did you mean for "${queryText}"?`,
    options: includeGeneric
      ? [...(labels ?? []), GENERIC_PLACE_OPTION]
      : (labels ?? [GENERIC_PLACE_OPTION]),
  };
}

export function namedPlaceWhichClarification(
  queryText: string,
  places: Place[],
): PlaceChoice {
  const labels = uniquePlaceLabels(places);
  return {
    status: "clarification",
    question: `Which place did you mean for "${queryText}"?`,
    options: labels ?? [GENERIC_PLACE_OPTION],
  };
}

export function nearbyClarification(
  queryText: string,
  nearQueryText: string,
): Extract<PlaceChoice, { status: "clarification" }> {
  return {
    status: "clarification",
    question: `Which nearby place did you mean for "${queryText}" near "${nearQueryText}"?`,
    options: [GENERIC_PLACE_OPTION],
  };
}

export function nearbyHitPassesLocality(
  hit: Place,
  anchor: Place,
  nearbyQueryText: string,
  anchorQueryText: string,
  responsePlaces: Place[],
  activeArea: GeographicArea | undefined,
): boolean {
  if (isAdministrativeFeature(hit)) {
    return false;
  }
  const hitArea = areaFromPlace(hit);
  const anchorArea = areaFromPlace(anchor);
  if (activeArea && !regionallyCompatible(hitArea, areaFromPlace(anchor))) {
    if (!regionallyCompatible(hitArea, activeArea) && hasRegionOrCountry(hitArea)) {
      return false;
    }
  }
  if (
    hasRegionOrCountry(hitArea) &&
    hasRegionOrCountry(anchorArea) &&
    !regionallyCompatible(hitArea, anchorArea)
  ) {
    return false;
  }

  const hitMunicipality = municipalityName(hit);
  const anchorMunicipality = municipalityName(anchor);
  if (!hitMunicipality) {
    return false;
  }
  if (
    anchorMunicipality &&
    normalizePlaceText(hitMunicipality) ===
      normalizePlaceText(anchorMunicipality)
  ) {
    return true;
  }
  return (
    namesMunicipality(nearbyQueryText, hitMunicipality, responsePlaces) ||
    namesMunicipality(anchorQueryText, hitMunicipality, responsePlaces) ||
    namesMunicipality(anchor.name, hitMunicipality, responsePlaces)
  );
}

export function applyLocalityRule(
  queryText: string,
  place: Place,
  activeArea: GeographicArea | undefined,
  responsePlaces: Place[],
): boolean {
  if (!activeArea?.municipality) {
    return true;
  }
  if (isQualifiedQuery(queryText)) {
    return true;
  }
  const candidateMunicipality = municipalityName(place);
  if (!candidateMunicipality) {
    return false;
  }
  if (
    normalizePlaceText(candidateMunicipality) ===
    normalizePlaceText(activeArea.municipality)
  ) {
    return regionallyCompatible(areaFromPlace(place), activeArea);
  }
  if (namesMunicipality(queryText, candidateMunicipality, responsePlaces)) {
    return true;
  }
  if (isAdministrativeFeature(place)) {
    return true;
  }
  return false;
}

export function matchesActiveRegion(
  place: Place,
  activeArea: GeographicArea | undefined,
): boolean {
  if (!activeArea?.municipality) {
    return false;
  }
  if (!municipalityName(place)) {
    return false;
  }
  return matchesActiveRegionCountry(place, activeArea);
}

export function matchesActiveRegionCountry(
  place: Place,
  activeArea: GeographicArea | undefined,
): boolean {
  if (!activeArea) {
    return false;
  }
  const candidate = areaFromPlace(place);
  if (!hasKnownRegion(candidate) || !hasKnownRegion(activeArea)) {
    return false;
  }
  if (compareRegion(candidate, activeArea) !== "match") {
    return false;
  }
  return compareCountry(candidate, activeArea) !== "conflict";
}

function mergeField(
  place: Place,
  key:
    | "placeName"
    | "regionName"
    | "regionCode"
    | "regionCodeFull"
    | "countryName"
    | "countryCode",
  incoming: string | undefined,
): "ok" | "conflict" {
  if (!incoming) {
    return "ok";
  }
  const current = place[key];
  if (!current) {
    place[key] = incoming;
    return "ok";
  }
  return normalizePlaceText(current) === normalizePlaceText(incoming)
    ? "ok"
    : "conflict";
}

function mergeMunicipalityLocality(
  place: Place,
  municipality: string | undefined,
): "ok" | "conflict" {
  if (!municipality || place.placeName || !place.localityName) {
    return "ok";
  }
  return normalizePlaceText(place.localityName) ===
    normalizePlaceText(municipality)
    ? "ok"
    : "conflict";
}

function compareRegion(
  left: GeographicArea,
  right: GeographicArea,
): QualifierStatus {
  const leftCodes = regionCodes(left);
  const rightCodes = regionCodes(right);
  if (leftCodes.length > 0 && rightCodes.length > 0) {
    return leftCodes.some((code) => rightCodes.includes(code))
      ? "match"
      : "conflict";
  }
  if (left.regionName && right.regionName) {
    return normalizePlaceText(left.regionName) ===
      normalizePlaceText(right.regionName)
      ? "match"
      : "conflict";
  }
  return "missing";
}

function compareCountry(
  left: GeographicArea,
  right: GeographicArea,
): QualifierStatus {
  if (left.countryCode && right.countryCode) {
    return normalizePlaceText(left.countryCode) ===
      normalizePlaceText(right.countryCode)
      ? "match"
      : "conflict";
  }
  if (left.countryName && right.countryName) {
    return normalizePlaceText(left.countryName) ===
      normalizePlaceText(right.countryName)
      ? "match"
      : "conflict";
  }
  return "missing";
}

function regionCodes(area: GeographicArea): string[] {
  const codes: string[] = [];
  if (area.regionCode) {
    codes.push(normalizePlaceText(area.regionCode));
  }
  if (area.regionCodeFull) {
    const parts = area.regionCodeFull.split("-");
    const regionPart = parts[parts.length - 1];
    if (regionPart) {
      codes.push(normalizePlaceText(regionPart));
    }
    codes.push(normalizePlaceText(area.regionCodeFull));
  }
  return codes;
}

function hasCompleteMunicipalityAffix(
  normalizedText: string,
  normalizedMunicipality: string,
): boolean {
  if (
    normalizedText === normalizedMunicipality ||
    normalizedMunicipality === "" ||
    normalizedText.length <= normalizedMunicipality.length
  ) {
    return false;
  }
  return (
    normalizedText.startsWith(`${normalizedMunicipality} `) ||
    normalizedText.endsWith(` ${normalizedMunicipality}`)
  );
}

function hasKnownRegion(area: GeographicArea): boolean {
  return Boolean(area.regionName || area.regionCode || area.regionCodeFull);
}

function hasRegionOrCountry(area: GeographicArea): boolean {
  return Boolean(
    area.regionName ||
      area.regionCode ||
      area.regionCodeFull ||
      area.countryName ||
      area.countryCode,
  );
}

function uniquePlanningAreaLabels(places: Place[]): string[] | undefined {
  const labels = places.map((place) => {
    const parts = [place.name];
    if (place.regionName) {
      parts.push(place.regionName);
    } else if (place.countryName) {
      parts.push(place.countryName);
    }
    return parts.join(", ");
  });
  if (new Set(labels.map((label) => label.trim())).size === labels.length) {
    return labels.filter((label) => label.trim() !== "");
  }
  return undefined;
}

export function isMapboxFailure(error: unknown): boolean {
  return error instanceof MapboxAdapterError;
}

export { TWO_LETTER_QUALIFIER };
