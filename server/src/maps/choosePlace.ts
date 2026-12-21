import type { Coordinates, Place } from "./types.js";

const CANADIAN_CODE_NAMES: Record<string, string[]> = {
  nl: ["nl", "newfoundland", "labrador", "newfoundland and labrador"],
  ns: ["ns", "nova scotia"],
  nb: ["nb", "new brunswick"],
  pe: ["pe", "prince edward island"],
  qc: ["qc", "quebec"],
  on: ["on", "ontario"],
  mb: ["mb", "manitoba"],
  sk: ["sk", "saskatchewan"],
  ab: ["ab", "alberta"],
  bc: ["bc", "british columbia"],
  yt: ["yt", "yukon"],
  nt: ["nt", "northwest territories"],
  nu: ["nu", "nunavut"],
};

const US_CODE_NAMES: Record<string, string> = {
  al: "alabama",
  ak: "alaska",
  az: "arizona",
  ar: "arkansas",
  ca: "california",
  co: "colorado",
  ct: "connecticut",
  de: "delaware",
  fl: "florida",
  ga: "georgia",
  hi: "hawaii",
  id: "idaho",
  il: "illinois",
  in: "indiana",
  ia: "iowa",
  ks: "kansas",
  ky: "kentucky",
  la: "louisiana",
  me: "maine",
  md: "maryland",
  ma: "massachusetts",
  mi: "michigan",
  mn: "minnesota",
  ms: "mississippi",
  mo: "missouri",
  mt: "montana",
  ne: "nebraska",
  nv: "nevada",
  nh: "new hampshire",
  nj: "new jersey",
  nm: "new mexico",
  ny: "new york",
  nc: "north carolina",
  nd: "north dakota",
  oh: "ohio",
  ok: "oklahoma",
  or: "oregon",
  pa: "pennsylvania",
  ri: "rhode island",
  sc: "south carolina",
  sd: "south dakota",
  tn: "tennessee",
  tx: "texas",
  ut: "utah",
  vt: "vermont",
  va: "virginia",
  wa: "washington",
  wv: "west virginia",
  wi: "wisconsin",
  wy: "wyoming",
};

const REGION_NAMES = [
  "newfoundland and labrador",
  "newfoundland",
  "labrador",
  "nova scotia",
  "new brunswick",
  "prince edward island",
  "quebec",
  "ontario",
  "manitoba",
  "saskatchewan",
  "alberta",
  "british columbia",
  "yukon",
  "northwest territories",
  "nunavut",
  "canada",
  "alabama",
  "alaska",
  "arizona",
  "arkansas",
  "california",
  "colorado",
  "connecticut",
  "delaware",
  "florida",
  "georgia",
  "hawaii",
  "idaho",
  "illinois",
  "indiana",
  "iowa",
  "kansas",
  "kentucky",
  "louisiana",
  "maine",
  "maryland",
  "massachusetts",
  "michigan",
  "minnesota",
  "mississippi",
  "missouri",
  "montana",
  "nebraska",
  "nevada",
  "new hampshire",
  "new jersey",
  "new mexico",
  "new york",
  "north carolina",
  "north dakota",
  "ohio",
  "oklahoma",
  "oregon",
  "pennsylvania",
  "rhode island",
  "south carolina",
  "south dakota",
  "tennessee",
  "texas",
  "utah",
  "vermont",
  "virginia",
  "washington",
  "west virginia",
  "wisconsin",
  "wyoming",
];

const EARTH_RADIUS_KM = 6371;
const TIE_DISTANCE_KM = 1;
const DISTANT_TIE_KM = 200;

export function choosePlace(
  queryText: string,
  places: Place[],
  proximity?: Coordinates,
): Place | undefined {
  if (places.length === 0) {
    return undefined;
  }

  const required = requiredQualifiers(queryText);
  const remaining = places.filter((place) =>
    required.every((qualifier) => haystackHasQualifier(place, qualifier)),
  );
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

function requiredQualifiers(queryText: string): string[] {
  const required: string[] = [];
  const seen = new Set<string>();
  const add = (qualifier: string) => {
    if (qualifier === "" || seen.has(qualifier)) {
      return;
    }
    seen.add(qualifier);
    required.push(qualifier);
  };

  if (queryText.includes(",")) {
    const segments = queryText.split(",");
    for (const segment of segments.slice(1)) {
      add(normalizePlaceText(segment));
    }
  }

  const normalizedQuery = normalizePlaceText(queryText);
  for (const region of REGION_NAMES) {
    if (hasPhrase(normalizedQuery, region)) {
      add(region);
    }
  }
  return required;
}

function haystackHasQualifier(place: Place, qualifier: string): boolean {
  const haystack = placeHaystack(place);
  const codeNames = codeMatchNames(qualifier);
  if (codeNames) {
    return codeNames.some((name) => hasPhrase(haystack, name));
  }
  return hasPhrase(haystack, qualifier);
}

function codeMatchNames(qualifier: string): string[] | undefined {
  if (CANADIAN_CODE_NAMES[qualifier]) {
    return CANADIAN_CODE_NAMES[qualifier];
  }
  const stateName = US_CODE_NAMES[qualifier];
  if (stateName) {
    return [qualifier, stateName];
  }
  return undefined;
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
    ? queryText.split(",")[0] ?? queryText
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

function normalizePlaceText(value: string): string {
  const stripped = value
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
  return tokens(stripped)
    .map((token) => (token === "st" ? "saint" : token))
    .join(" ");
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
