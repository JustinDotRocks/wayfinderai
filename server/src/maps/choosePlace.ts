import type { Place, PlaceChoice } from "./types.js";

const TWO_LETTER_QUALIFIER = /^[a-z]{2}$/;
const GENERIC_PLACE_OPTION = "I will type the place name";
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

type NameMatch = "exact" | "partial" | "none";

export function choosePlace(queryText: string, places: Place[]): PlaceChoice {
  const exactMatches: Place[] = [];
  const partialMatches: Place[] = [];

  for (const place of places) {
    if (!regionMatches(queryText, place)) {
      continue;
    }
    const match = nameMatch(queryText, place);
    if (match === "exact") {
      exactMatches.push(place);
    } else if (match === "partial") {
      partialMatches.push(place);
    }
  }

  const distinctExact = collapseDuplicates(exactMatches);
  if (distinctExact.length === 1) {
    return { status: "resolved", place: distinctExact[0]! };
  }
  if (distinctExact.length > 1) {
    return distinctClarification(
      "Which place did you mean?",
      distinctExact,
    );
  }

  const partialLabels = uniquePlaceLabels(partialMatches);
  if (partialMatches.length > 0 && !partialLabels) {
    return clarification("Please provide a more specific place name or address.", [
      GENERIC_PLACE_OPTION,
    ]);
  }
  return clarification(
    "Please confirm the place or type a clearer name.",
    [...(partialLabels ?? []), GENERIC_PLACE_OPTION],
  );
}

export function normalizePlaceText(value: string): string {
  const stripped = preserveNumericSeparators(value)
    .replace(/['’]/g, "")
    .replace(/[^\p{L}\p{N}\s-]/gu, "")
    .replace(/(^|[^\d])-+|-+(?=[^\d]|$)/g, "$1 ")
    .replace(/\s+/g, " ")
    .trim();
  return tokens(stripped)
    .map((token) => (token === "st" ? "saint" : token))
    .join(" ");
}

function normalizeStreetAddressText(value: string): string {
  const stripped = preserveNumericSeparators(value)
    .replace(/['’]/g, "")
    .replace(/[^\p{L}\p{N}\s-]/gu, "")
    .replace(/(^|[^\d])-+|-+(?=[^\d]|$)/g, "$1 ")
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

function nameMatch(queryText: string, place: Place): NameMatch {
  const phrase = placePhrase(queryText);
  if (usesStreetIdentity(phrase, place)) {
    return normalizeStreetAddressText(place.name) ===
      normalizeStreetAddressText(phrase)
      ? "exact"
      : "none";
  }

  const normalizedPhrase = normalizePlaceText(phrase);
  const normalizedName = normalizePlaceText(place.name);
  if (normalizedName === normalizedPhrase) {
    return "exact";
  }
  if (hasPhrase(normalizedName, normalizedPhrase)) {
    return "partial";
  }
  return "none";
}

function regionMatches(queryText: string, place: Place): boolean {
  for (const qualifier of requiredQualifiers(queryText)) {
    if (!qualifierMatches(place, qualifier)) {
      return false;
    }
  }
  return true;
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

function qualifierMatches(place: Place, qualifier: string): boolean {
  if (TWO_LETTER_QUALIFIER.test(qualifier)) {
    return (
      regionCodeMatches(place, qualifier) || countryCodeMatches(place, qualifier)
    );
  }
  return contextNameMatches(place, qualifier);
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
  if (
    equalsNormalized(place.placeName, qualifier) ||
    equalsNormalized(place.localityName, qualifier)
  ) {
    return true;
  }
  if (regionNameMatches(place.regionName, qualifier)) {
    return true;
  }
  return [
    place.regionCode,
    place.regionCodeFull,
    place.countryName,
    place.countryCode,
    place.neighborhoodName,
    place.districtName,
  ].some((value) => equalsNormalized(value, qualifier));
}

function equalsNormalized(value: string | undefined, qualifier: string): boolean {
  return value !== undefined && normalizePlaceText(value) === qualifier;
}

function regionNameMatches(
  regionName: string | undefined,
  qualifier: string,
): boolean {
  if (!regionName) {
    return false;
  }
  const normalized = normalizePlaceText(regionName);
  if (normalized === qualifier) {
    return true;
  }
  const parts = normalized
    .split(" and ")
    .map((part) => part.trim())
    .filter((part) => part !== "");
  return parts.length > 1 && parts.includes(qualifier);
}

function collapseDuplicates(places: Place[]): Place[] {
  const distinct: Place[] = [];
  for (const place of places) {
    if (distinct.some((kept) => sameResult(kept, place))) {
      continue;
    }
    distinct.push(place);
  }
  return distinct;
}

function sameResult(left: Place, right: Place): boolean {
  const leftId = featureId(left);
  const rightId = featureId(right);
  if (leftId && rightId) {
    return leftId === rightId;
  }
  if (leftId || rightId) {
    return false;
  }
  return (
    identityName(left) === identityName(right) &&
    left.featureType === right.featureType &&
    left.longitude === right.longitude &&
    left.latitude === right.latitude
  );
}

function featureId(place: Place): string | undefined {
  const id = place.mapboxId?.trim();
  return id ? id : undefined;
}

function identityName(place: Place): string {
  if (isStreetOrAddress(place) || looksLikeStreetAddress(place.name)) {
    return normalizeStreetAddressText(place.name);
  }
  return normalizePlaceText(place.name);
}

function displayLabel(place: Place, includeAddress = false): string {
  const parts = [place.name];
  pushDistinct(parts, place.neighborhoodName);
  pushDistinct(parts, place.localityName);
  pushDistinct(parts, place.placeName);
  if (place.regionName) {
    pushDistinct(parts, place.regionName);
  } else {
    pushDistinct(parts, place.countryName);
  }
  if (includeAddress) {
    pushDistinct(parts, place.fullAddress);
  }
  return parts.join(", ");
}

function pushDistinct(parts: string[], value: string | undefined): void {
  if (!value) {
    return;
  }
  const normalized = normalizePlaceText(value);
  if (normalized === "" || parts.some((part) => normalizePlaceText(part) === normalized)) {
    return;
  }
  parts.push(value);
}

function distinctClarification(question: string, places: Place[]): PlaceChoice {
  const labels = uniquePlaceLabels(places);
  if (!labels) {
    return clarification("Please provide a more specific place name or address.", [
      GENERIC_PLACE_OPTION,
    ]);
  }
  return clarification(question, labels);
}

function uniquePlaceLabels(places: Place[]): string[] | undefined {
  const base = places.map((place) => displayLabel(place));
  if (allUnique(base)) {
    return base;
  }
  const withAddress = places.map((place) => displayLabel(place, true));
  if (allUnique(withAddress)) {
    return withAddress;
  }
  return undefined;
}

function allUnique(values: string[]): boolean {
  return new Set(values.map((value) => value.trim())).size === values.length;
}

function clarification(question: string, options: string[]): PlaceChoice {
  const uniqueOptions = uniqueNonEmpty(options);
  return {
    status: "clarification",
    question,
    options:
      uniqueOptions.length > 0 ? uniqueOptions : [GENERIC_PLACE_OPTION],
  };
}

function uniqueNonEmpty(values: string[]): string[] {
  const seen = new Set<string>();
  const unique: string[] = [];
  for (const value of values) {
    const trimmed = value.trim();
    if (trimmed === "" || seen.has(trimmed)) {
      continue;
    }
    seen.add(trimmed);
    unique.push(trimmed);
  }
  return unique;
}

function placePhrase(queryText: string): string {
  return queryText.includes(",")
    ? (queryText.split(",")[0] ?? queryText)
    : queryText;
}

function preserveNumericSeparators(value: string): string {
  return value.toLowerCase().replace(/(\d)\s*[-–—/]\s*(\d)/g, "$1-$2");
}

function usesStreetIdentity(phrase: string, place: Place): boolean {
  return (
    isStreetOrAddress(place) ||
    looksLikeStreetAddress(phrase) ||
    looksLikeStreetAddress(place.name)
  );
}

function looksLikeStreetAddress(value: string): boolean {
  return /^\s*\d/.test(value);
}

function isStreetOrAddress(place: Place): boolean {
  return place.featureType === "street" || place.featureType === "address";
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
