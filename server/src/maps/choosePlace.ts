import type { Coordinates, Place } from "./types.js";

const EARTH_RADIUS_KM = 6371;
const TIE_DISTANCE_KM = 1;
const DISTANT_TIE_KM = 200;
const TWO_LETTER_QUALIFIER = /^[a-z]{2}$/;

export function choosePlace(
  queryText: string,
  places: Place[],
  proximity?: Coordinates,
): Place | undefined {
  if (places.length === 0) {
    return undefined;
  }

  const remaining = filterByQualifiers(queryText, places);
  if (remaining.length === 0) {
    return undefined;
  }
  if (remaining.length === 1) {
    return remaining[0];
  }

  let bestScore = -1;
  const scored = remaining.map((place) => {
    const score = scorePlace(queryText, place);
    if (score > bestScore) {
      bestScore = score;
    }
    return { place, score };
  });
  const tied = scored
    .filter((entry) => entry.score === bestScore)
    .map((entry) => entry.place);
  if (tied.length === 1) {
    return tied[0];
  }

  if (proximity) {
    return nearestTiedPlace(tied, proximity);
  }
  if (tiedAreDistant(tied)) {
    return undefined;
  }
  return tied[0];
}

export function normalizePlaceText(value: string): string {
  const stripped = value
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^\p{L}\p{N}\s]/gu, "")
    .replace(/\s+/g, " ")
    .trim();
  return tokens(stripped)
    .map((token) => (token === "st" ? "saint" : token))
    .join(" ");
}

function filterByQualifiers(queryText: string, places: Place[]): Place[] {
  let remaining = places;
  for (const qualifier of requiredQualifiers(queryText)) {
    remaining = filterByQualifier(remaining, qualifier);
    if (remaining.length === 0) {
      return remaining;
    }
  }
  return remaining;
}

function requiredQualifiers(queryText: string): string[] {
  if (!queryText.includes(",")) {
    return [];
  }

  const required: string[] = [];
  const seen = new Set<string>();
  for (const segment of queryText.split(",").slice(1)) {
    const qualifier = normalizePlaceText(segment);
    if (qualifier === "" || seen.has(qualifier)) {
      continue;
    }
    seen.add(qualifier);
    required.push(qualifier);
  }
  return required;
}

function filterByQualifier(places: Place[], qualifier: string): Place[] {
  if (TWO_LETTER_QUALIFIER.test(qualifier)) {
    const regionMatches = places.filter((place) =>
      regionCodeMatches(place, qualifier),
    );
    if (regionMatches.length > 0) {
      return regionMatches;
    }
    return places.filter((place) => countryCodeMatches(place, qualifier));
  }
  return places.filter((place) => contextNameMatches(place, qualifier));
}

function regionCodeMatches(place: Place, qualifier: string): boolean {
  if (place.regionCode && normalizePlaceText(place.regionCode) === qualifier) {
    return true;
  }
  if (!place.regionCodeFull) {
    return false;
  }
  const parts = place.regionCodeFull.split("-");
  const regionPart = parts[parts.length - 1];
  return Boolean(regionPart && normalizePlaceText(regionPart) === qualifier);
}

function countryCodeMatches(place: Place, qualifier: string): boolean {
  return Boolean(
    place.countryCode && normalizePlaceText(place.countryCode) === qualifier,
  );
}

function contextNameMatches(place: Place, qualifier: string): boolean {
  return [
    place.regionName,
    place.countryName,
    place.placeName,
    place.localityName,
    place.neighborhoodName,
  ].some(
    (value) =>
      value !== undefined && hasPhrase(normalizePlaceText(value), qualifier),
  );
}

function scorePlace(queryText: string, place: Place): number {
  const haystackTokens = new Set(tokens(placeHaystack(place)));
  const queryTokens = new Set(tokens(normalizePlaceText(queryText)));
  let score = 0;
  for (const token of queryTokens) {
    if (haystackTokens.has(token)) {
      score += 1;
    }
  }

  const firstSegment = queryText.includes(",")
    ? (queryText.split(",")[0] ?? queryText)
    : queryText;
  if (normalizePlaceText(place.name) === normalizePlaceText(firstSegment)) {
    score += 2;
  }
  return score;
}

function nearestTiedPlace(tied: Place[], proximity: Coordinates): Place {
  let nearestDistance = Number.POSITIVE_INFINITY;
  for (const place of tied) {
    const distance = distanceKm(proximity, place);
    if (distance < nearestDistance) {
      nearestDistance = distance;
    }
  }
  const close = tied.filter(
    (place) => distanceKm(proximity, place) <= nearestDistance + TIE_DISTANCE_KM,
  );
  return close[0] ?? tied[0]!;
}

function tiedAreDistant(tied: Place[]): boolean {
  for (let i = 0; i < tied.length; i += 1) {
    for (let j = i + 1; j < tied.length; j += 1) {
      const left = tied[i];
      const right = tied[j];
      if (left && right && distanceKm(left, right) > DISTANT_TIE_KM) {
        return true;
      }
    }
  }
  return false;
}

function placeHaystack(place: Place): string {
  const name = normalizePlaceText(place.name);
  if (!place.fullAddress) {
    return name;
  }
  return `${name} ${normalizePlaceText(place.fullAddress)}`;
}

function tokens(value: string): string[] {
  return value === "" ? [] : value.split(" ");
}

function hasPhrase(haystack: string, phrase: string): boolean {
  if (phrase === "") {
    return false;
  }
  return ` ${haystack} `.includes(` ${phrase} `);
}

function distanceKm(from: Coordinates, to: Coordinates): number {
  const fromLat = toRadians(from.latitude);
  const toLat = toRadians(to.latitude);
  const deltaLat = toRadians(to.latitude - from.latitude);
  const deltaLon = toRadians(to.longitude - from.longitude);
  const haversine =
    Math.sin(deltaLat / 2) ** 2 +
    Math.cos(fromLat) * Math.cos(toLat) * Math.sin(deltaLon / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(haversine)));
}

function toRadians(degrees: number): number {
  return (degrees * Math.PI) / 180;
}
