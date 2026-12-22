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
    return clarification(
      "Which place did you mean?",
      distinctExact.map(displayLabel),
    );
  }

  return clarification(
    "Please confirm the place or type a clearer name.",
    [...partialMatches.map(displayLabel), GENERIC_PLACE_OPTION],
  );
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

function nameMatch(queryText: string, place: Place): NameMatch {
  const phrase = placePhrase(queryText);
  if (isStreetOrAddress(place)) {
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
  return [
    place.regionName,
    place.regionCode,
    place.regionCodeFull,
    place.countryName,
    place.countryCode,
    place.placeName,
    place.localityName,
    place.neighborhoodName,
    place.districtName,
  ].some(
    (value) =>
      value !== undefined && hasPhrase(normalizePlaceText(value), qualifier),
  );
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
  if (isStreetOrAddress(place)) {
    return normalizeStreetAddressText(place.name);
  }
  return normalizePlaceText(place.name);
}

function displayLabel(place: Place): string {
  const parts = [place.name];
  const locality = place.placeName ?? place.localityName;
  if (
    locality &&
    normalizePlaceText(locality) !== normalizePlaceText(place.name)
  ) {
    parts.push(locality);
  }
  if (place.regionName) {
    parts.push(place.regionName);
  } else if (place.countryName) {
    parts.push(place.countryName);
  }
  return parts.join(", ");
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
