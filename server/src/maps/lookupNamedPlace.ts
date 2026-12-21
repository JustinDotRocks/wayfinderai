import { choosePlace, normalizePlaceText } from "./choosePlace.js";
import type { Coordinates, MapboxAdapter, Place } from "./types.js";

export async function lookupNamedPlace(
  adapter: MapboxAdapter,
  queryText: string,
  proximity?: Coordinates,
): Promise<Place | undefined> {
  const firstPlaces = await geocodeNamed(adapter, queryText, proximity);
  const firstChoice = firstSurvivingPlace(queryText, firstPlaces, proximity);
  if (firstChoice) {
    return firstChoice;
  }

  const localityQuery = localityQueryFrom(queryText);
  if (!localityQuery) {
    return undefined;
  }

  const localityPlaces = await geocodeNamed(adapter, localityQuery, proximity);
  const locality = choosePlace(localityQuery, localityPlaces, proximity);
  if (!locality?.countryCode) {
    return undefined;
  }

  const retryProximity = proximity ?? {
    longitude: locality.longitude,
    latitude: locality.latitude,
  };
  const retryPlaces = await adapter.geocodePlace(
    queryText,
    retryProximity,
    locality.countryCode,
  );
  return retrySurvivingPlace(queryText, retryPlaces, retryProximity);
}

function firstSurvivingPlace(
  queryText: string,
  places: Place[],
  proximity: Coordinates | undefined,
): Place | undefined {
  const chosen = choosePlace(queryText, places, proximity);
  if (!chosen) {
    return undefined;
  }
  if (asksDowntown(queryText) && isSignalHill(chosen)) {
    return undefined;
  }
  return chosen;
}

function retrySurvivingPlace(
  queryText: string,
  places: Place[],
  proximity: Coordinates,
): Place | undefined {
  const candidates = asksDowntown(queryText)
    ? places.filter((place) => !isSignalHill(place))
    : places;
  return choosePlace(queryText, candidates, proximity);
}

function localityQueryFrom(queryText: string): string | undefined {
  const normalized = normalizePlaceText(queryText);
  if (normalized !== "downtown" && !normalized.startsWith("downtown ")) {
    return undefined;
  }
  const remainder = queryText.trim().replace(/^downtown\b\s*/i, "").trim();
  if (remainder === "" || remainder.toLowerCase() === queryText.trim().toLowerCase()) {
    return undefined;
  }
  return remainder;
}

function asksDowntown(queryText: string): boolean {
  return tokens(normalizePlaceText(queryText)).includes("downtown");
}

function isSignalHill(place: Place): boolean {
  return normalizePlaceText(place.name) === "signal hill";
}

function geocodeNamed(
  adapter: MapboxAdapter,
  queryText: string,
  proximity: Coordinates | undefined,
): Promise<Place[]> {
  if (proximity) {
    return adapter.geocodePlace(queryText, proximity);
  }
  return adapter.geocodePlace(queryText);
}

function tokens(value: string): string[] {
  return value === "" ? [] : value.split(" ");
}
