import type { Coordinates, Place } from "./types.js";

const EARTH_RADIUS_KM = 6371;
const TIE_DISTANCE_KM = 1;
const DISTANT_TIE_KM = 200;
const TWO_LETTER_QUALIFIER = /^[a-z]{2}$/;
const GEOGRAPHIC_FEATURE_TYPES = new Set([
  "place",
  "city",
  "locality",
  "neighborhood",
]);
const EXTRA_WORD_FEATURE_TYPES = new Set([
  "poi",
  "place",
  "locality",
  "neighborhood",
]);
const STREET_SUFFIXES: Record<string, string> = {
  st: "street",
  street: "street",
  rd: "road",
  road: "road",
  ave: "avenue",
  avenue: "avenue",
  blvd: "boulevard",
  boulevard: "boulevard",
  dr: "drive",
  drive: "drive",
  ln: "lane",
  lane: "lane",
  hwy: "highway",
  highway: "highway",
};

export function choosePlace(
  queryText: string,
  places: Place[],
  proximity?: Coordinates,
): Place | undefined {
  if (places.length === 0) {
    return undefined;
  }

  let remaining = filterByQualifiers(queryText, places);
  remaining = filterByNameAndFeature(queryText, remaining, proximity);
  if (remaining.length === 0) {
    return undefined;
  }

  remaining = preferExactOrdinaryName(queryText, remaining);

  if (isBareDowntown(queryText) && proximity) {
    remaining = remaining.filter(
      (place) => distanceKm(proximity, place) <= DISTANT_TIE_KM,
    );
  }

  if (isDowntownQuery(queryText)) {
    const clustered = clusterDowntownCandidates(remaining, proximity);
    if (!clustered) {
      return undefined;
    }
    remaining = preferExplicitDowntown(queryText, clustered);
  }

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

function normalizeStreetAddressText(value: string): string {
  const stripped = value
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^\p{L}\p{N}\s]/gu, "")
    .replace(/\s+/g, " ")
    .trim();
  const parts = tokens(stripped);
  return parts
    .map((token, index) => {
      const isSuffix = index === parts.length - 1 && parts.length > 1;
      if (token === "st") {
        return isSuffix ? "street" : "saint";
      }
      if (isSuffix && STREET_SUFFIXES[token]) {
        return STREET_SUFFIXES[token];
      }
      return token;
    })
    .join(" ");
}

function filterByQualifiers(queryText: string, places: Place[]): Place[] {
  let remaining = places;
  for (const qualifier of requiredQualifiers(queryText)) {
    remaining = filterByQualifier(remaining, qualifier, places);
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

function filterByQualifier(
  places: Place[],
  qualifier: string,
  responsePlaces: Place[],
): Place[] {
  if (TWO_LETTER_QUALIFIER.test(qualifier)) {
    const regionMatches = places.filter((place) =>
      regionCodeMatches(place, qualifier),
    );
    const corroborated = places.filter((place) =>
      missingRegionCorroborated(place, qualifier, responsePlaces),
    );
    if (regionMatches.length > 0) {
      return uniquePlaces([...regionMatches, ...corroborated]);
    }
    return places.filter(
      (place) =>
        countryCodeMatches(place, qualifier) ||
        missingRegionCorroborated(place, qualifier, responsePlaces),
    );
  }
  return places.filter(
    (place) =>
      contextNameMatches(place, qualifier) ||
      missingRegionCorroborated(place, qualifier, responsePlaces),
  );
}

function uniquePlaces(places: Place[]): Place[] {
  const seen = new Set<Place>();
  const unique: Place[] = [];
  for (const place of places) {
    if (seen.has(place)) {
      continue;
    }
    seen.add(place);
    unique.push(place);
  }
  return unique;
}

function hasRegionMetadata(place: Place): boolean {
  return Boolean(place.regionName || place.regionCode || place.regionCodeFull);
}

function missingRegionCorroborated(
  place: Place,
  qualifier: string,
  responsePlaces: Place[],
): boolean {
  if (hasRegionMetadata(place)) {
    return false;
  }
  if (!place.placeName && !place.localityName) {
    return false;
  }
  return responsePlaces.some(
    (sibling) =>
      sibling !== place &&
      sharesMunicipalityId(place, sibling) &&
      siblingHasRegionQualifier(sibling, qualifier),
  );
}

function sharesMunicipalityId(place: Place, sibling: Place): boolean {
  return Boolean(
    (place.placeId && sibling.placeId && place.placeId === sibling.placeId) ||
      (place.localityId &&
        sibling.localityId &&
        place.localityId === sibling.localityId),
  );
}

function siblingHasRegionQualifier(sibling: Place, qualifier: string): boolean {
  if (TWO_LETTER_QUALIFIER.test(qualifier)) {
    return regionCodeMatches(sibling, qualifier);
  }
  return Boolean(
    sibling.regionName &&
      hasPhrase(normalizePlaceText(sibling.regionName), qualifier),
  );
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
    place.districtName,
  ].some(
    (value) =>
      value !== undefined && hasPhrase(normalizePlaceText(value), qualifier),
  );
}

function filterByNameAndFeature(
  queryText: string,
  places: Place[],
  proximity: Coordinates | undefined,
): Place[] {
  if (isBareDowntown(queryText)) {
    return places.filter((place) => isBareDowntownHit(place, proximity));
  }
  const cityPhrase = downtownCityPhrase(queryText);
  if (cityPhrase) {
    return places.filter((place) => isDowntownCityHit(place, cityPhrase));
  }
  return places.filter((place) => isOrdinaryNamedHit(queryText, place));
}

function preferExactOrdinaryName(queryText: string, places: Place[]): Place[] {
  if (isDowntownQuery(queryText)) {
    return places;
  }
  const phrase = normalizePlaceText(placePhrase(queryText));
  const exact = places.filter(
    (place) => normalizePlaceText(place.name) === phrase,
  );
  return exact.length > 0 ? exact : places;
}

function isDowntownQuery(queryText: string): boolean {
  return isBareDowntown(queryText) || downtownCityPhrase(queryText) !== undefined;
}

function isBareDowntown(queryText: string): boolean {
  return normalizePlaceText(placePhrase(queryText)) === "downtown";
}

function downtownCityPhrase(queryText: string): string | undefined {
  const phrase = normalizePlaceText(placePhrase(queryText));
  if (phrase === "downtown" || !phrase.startsWith("downtown ")) {
    return undefined;
  }
  const cityPhrase = phrase.slice("downtown ".length).trim();
  return cityPhrase === "" ? undefined : cityPhrase;
}

function placePhrase(queryText: string): string {
  return queryText.includes(",")
    ? (queryText.split(",")[0] ?? queryText)
    : queryText;
}

function isGeographicFeature(place: Place): boolean {
  return Boolean(
    place.featureType && GEOGRAPHIC_FEATURE_TYPES.has(place.featureType),
  );
}

function isBareDowntownHit(
  place: Place,
  proximity: Coordinates | undefined,
): boolean {
  const name = normalizePlaceText(place.name);
  if (isGeographicFeature(place) && name === "downtown") {
    return true;
  }
  if (place.featureType !== "poi" || !proximity || !name.startsWith("downtown ")) {
    return false;
  }
  const cityPhrase = name.slice("downtown ".length).trim();
  return (
    cityPhrase !== "" &&
    cityContextMatches(place, cityPhrase) &&
    distanceKm(proximity, place) <= DISTANT_TIE_KM
  );
}

function isDowntownCityHit(place: Place, cityPhrase: string): boolean {
  const name = normalizePlaceText(place.name);
  if (place.featureType === "poi") {
    return (
      name === `downtown ${cityPhrase}` && cityContextMatches(place, cityPhrase)
    );
  }
  if (!isGeographicFeature(place)) {
    return false;
  }
  if (name === "downtown") {
    return cityContextMatches(place, cityPhrase);
  }
  return name === `downtown ${cityPhrase}` || name === cityPhrase;
}

function cityContextMatches(place: Place, cityPhrase: string): boolean {
  return [place.placeName, place.localityName].some(
    (value) =>
      value !== undefined && normalizePlaceText(value) === cityPhrase,
  );
}

function isOrdinaryNamedHit(queryText: string, place: Place): boolean {
  if (place.featureType === "street" || place.featureType === "address") {
    return (
      normalizeStreetAddressText(place.name) ===
      normalizeStreetAddressText(placePhrase(queryText))
    );
  }

  const phrase = normalizePlaceText(placePhrase(queryText));
  const name = normalizePlaceText(place.name);
  if (!hasPhrase(name, phrase)) {
    return false;
  }
  if (name === phrase) {
    return true;
  }
  if (!place.featureType) {
    return true;
  }
  return EXTRA_WORD_FEATURE_TYPES.has(place.featureType);
}

function clusterDowntownCandidates(
  candidates: Place[],
  proximity: Coordinates | undefined,
): Place[] | undefined {
  if (!tiedAreDistant(candidates)) {
    return candidates;
  }
  if (!proximity) {
    return undefined;
  }
  const nearest = nearestPlace(candidates, proximity);
  return candidates.filter(
    (place) => distanceKm(nearest, place) <= DISTANT_TIE_KM,
  );
}

function preferExplicitDowntown(queryText: string, places: Place[]): Place[] {
  const explicit = places.filter((place) =>
    isExplicitDowntownHit(queryText, place),
  );
  return explicit.length > 0 ? explicit : places;
}

function isExplicitDowntownHit(queryText: string, place: Place): boolean {
  const name = normalizePlaceText(place.name);
  if (name === "downtown") {
    return true;
  }
  const cityPhrase = downtownCityPhrase(queryText);
  if (cityPhrase && name === `downtown ${cityPhrase}`) {
    return true;
  }
  return Boolean(
    isBareDowntown(queryText) &&
      place.featureType === "poi" &&
      name.startsWith("downtown "),
  );
}

function nearestPlace(places: Place[], proximity: Coordinates): Place {
  let nearest = places[0]!;
  let nearestDistance = distanceKm(proximity, nearest);
  for (const place of places.slice(1)) {
    const distance = distanceKm(proximity, place);
    if (distance < nearestDistance) {
      nearest = place;
      nearestDistance = distance;
    }
  }
  return nearest;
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
