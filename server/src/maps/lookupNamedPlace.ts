import {
  choosePlace,
  collapseDuplicatePlaces,
  nameMatchKind,
  normalizePlaceText,
  placePhrase,
  qualifierStatus,
  requiredQualifiers,
  uniquePlaceLabels,
} from "./choosePlace.js";
import {
  applyLocalityRule,
  createReverseLookupSession,
  isQualifiedQuery,
  matchesActiveRegion,
  matchesActiveRegionCountry,
  municipalityName,
  namedPlaceClarification,
  namedPlaceWhichClarification,
  PLAN_REVERSE_BUDGET,
  relativePlaceMatch,
  verifyPlaceGeographyOrKeep,
  type NamedLookupContext,
  type ReverseLookupSession,
} from "./geography.js";
import type {
  Coordinates,
  GeographicArea,
  MapboxAdapter,
  Place,
  PlaceChoice,
} from "./types.js";

export async function lookupNamedPlace(
  adapter: MapboxAdapter,
  queryText: string,
  proximity?: Coordinates,
  context?: NamedLookupContext,
): Promise<PlaceChoice> {
  const reverse =
    context?.reverse ?? createReverseLookupSession(adapter, PLAN_REVERSE_BUDGET);
  const lookupContext: NamedLookupContext = {
    reverse,
    ...(context?.activeArea ? { activeArea: context.activeArea } : {}),
  };
  const qualified = isQualifiedQuery(queryText);
  const places =
    context?.existingPlaces ??
    (qualified
      ? await adapter.geocodePlace(queryText)
      : proximity
        ? await adapter.geocodePlace(queryText, proximity)
        : await adapter.geocodePlace(queryText));

  const verifiedPlaces: Place[] = [];
  const exactCandidates: Place[] = [];
  const partialCandidates: Place[] = [];

  for (const place of places) {
    const match = nameMatchKind(queryText, place);
    if (match === "exact") {
      exactCandidates.push(place);
    } else if (match === "partial") {
      partialCandidates.push(place);
    }
  }

  const verifiedExact: Place[] = [];
  let unverifiedExact = 0;
  let exactBudgetExhausted = false;

  for (const candidate of exactCandidates) {
    const qualifierConflict = requiredQualifiers(queryText).some(
      (qualifier) => qualifierStatus(candidate, qualifier) === "conflict",
    );
    if (qualifierConflict) {
      verifiedPlaces.push(candidate);
      continue;
    }

    const verification = await verifyPlaceGeographyOrKeep(candidate, reverse, {
      qualifiers: qualified,
      locality: Boolean(lookupContext.activeArea?.municipality) && !qualified,
      queryText,
    });
    if (verification.status === "exhausted") {
      exactBudgetExhausted = true;
      unverifiedExact += 1;
      continue;
    }
    if (verification.status === "rejected" || verification.status === "unverified") {
      if (
        requiredQualifiers(queryText).some(
          (qualifier) => qualifierStatus(candidate, qualifier) === "missing",
        ) ||
        (lookupContext.activeArea?.municipality &&
          !qualified &&
          !candidate.placeName &&
          !candidate.localityName)
      ) {
        unverifiedExact += 1;
        continue;
      }
      verifiedPlaces.push(candidate);
      continue;
    }

    verifiedPlaces.push(verification.place);
    const remainingConflict = requiredQualifiers(queryText).some(
      (qualifier) =>
        qualifierStatus(verification.place, qualifier) === "conflict",
    );
    const remainingMissing = requiredQualifiers(queryText).some(
      (qualifier) =>
        qualifierStatus(verification.place, qualifier) === "missing",
    );
    if (remainingConflict || remainingMissing) {
      continue;
    }
    verifiedExact.push(verification.place);
  }

  if (exactBudgetExhausted && exactCandidates.length > 1) {
    return namedPlaceClarification(queryText, exactCandidates, false);
  }
  if (unverifiedExact > 0 && verifiedExact.length + unverifiedExact > 1) {
    return namedPlaceClarification(queryText, exactCandidates, false);
  }
  if (unverifiedExact > 0 && verifiedExact.length === 0) {
    return namedPlaceClarification(queryText, exactCandidates, true);
  }
  if (exactBudgetExhausted && verifiedExact.length <= 1 && unverifiedExact > 0) {
    return namedPlaceClarification(queryText, exactCandidates, true);
  }

  const distinctExact = collapseDuplicatePlaces(verifiedExact);
  if (distinctExact.length > 1) {
    const activeMunicipality = lookupContext.activeArea?.municipality;
    if (!activeMunicipality) {
      return namedPlaceClarification(queryText, distinctExact, false, false);
    }
    const survivors = distinctExact.filter((place) =>
      applyLocalityRule(
        queryText,
        place,
        lookupContext.activeArea,
        places,
      ),
    );
    if (survivors.length === 1) {
      const survivor = survivors[0]!;
      const survivorMunicipality = municipalityName(survivor);
      if (
        survivorMunicipality &&
        normalizePlaceText(survivorMunicipality) ===
          normalizePlaceText(activeMunicipality)
      ) {
        return { status: "resolved", place: survivor };
      }
      return namedPlaceWhichClarification(queryText, distinctExact);
    }
    if (survivors.length === 0) {
      const clarification = namedPlaceWhichClarification(
        queryText,
        distinctExact,
      );
      if (clarification.status !== "clarification") {
        return clarification;
      }
      return {
        ...clarification,
        noActiveMunicipalityMatch: true,
      };
    }
    return namedPlaceClarification(queryText, survivors, false, false);
  }
  if (distinctExact.length === 1) {
    const place = distinctExact[0]!;
    if (
      applyLocalityRule(
        queryText,
        place,
        lookupContext.activeArea,
        places,
      )
    ) {
      return { status: "resolved", place };
    }
    if (matchesActiveRegion(place, lookupContext.activeArea)) {
      return { status: "resolved", place };
    }
    return namedPlaceClarification(queryText, [place], true);
  }

  const activeMunicipality = lookupContext.activeArea?.municipality;
  if (!qualified && activeMunicipality) {
    const relativeMatches: Place[] = [];
    for (const candidate of [...exactCandidates, ...partialCandidates, ...places]) {
      const verification = await verifyPlaceGeographyOrKeep(candidate, reverse, {
        locality: true,
        queryText,
      });
      if (verification.status !== "verified") {
        continue;
      }
      if (
        relativePlaceMatch(queryText, verification.place, activeMunicipality)
      ) {
        relativeMatches.push(verification.place);
      }
    }
    const distinctRelative = collapseDuplicatePlaces(relativeMatches);
    if (distinctRelative.length === 1) {
      return { status: "resolved", place: distinctRelative[0]! };
    }
    if (distinctRelative.length > 1) {
      return namedPlaceClarification(queryText, distinctRelative, false, false);
    }
  }

  if (exactCandidates.length === 0 && partialCandidates.length === 0) {
    return offerVerifiedFallbackHits(
      queryText,
      places,
      reverse,
      lookupContext.activeArea,
      qualified,
    );
  }

  for (const candidate of partialCandidates) {
    const verification = await verifyPlaceGeographyOrKeep(candidate, reverse, {
      qualifiers: qualified,
      queryText,
    });
    if (verification.status === "verified") {
      verifiedPlaces.push(verification.place);
    } else {
      verifiedPlaces.push(candidate);
    }
  }

  const labelPlaces =
    partialCandidates.length > 0
      ? partialCandidates
      : exactCandidates.length > 0
        ? exactCandidates
        : [];
  const fallback = choosePlace(
    queryText,
    verifiedPlaces.length > 0 ? verifiedPlaces : places,
  );
  if (fallback.status === "resolved") {
    if (
      applyLocalityRule(
        queryText,
        fallback.place,
        lookupContext.activeArea,
        places,
      )
    ) {
      return fallback;
    }
    return namedPlaceClarification(queryText, [fallback.place], true);
  }
  return namedPlaceClarification(
    queryText,
    labelPlaces,
    fallback.question.startsWith("Please confirm") || labelPlaces.length > 0,
  );
}

async function offerVerifiedFallbackHits(
  queryText: string,
  places: Place[],
  reverse: ReverseLookupSession,
  activeArea: GeographicArea | undefined,
  qualified: boolean,
): Promise<PlaceChoice> {
  if (normalizePlaceText(placePhrase(queryText)) === "the") {
    return namedPlaceClarification(queryText, [], true);
  }

  const kept: Place[] = [];
  for (const hit of places) {
    const verification = await verifyPlaceGeographyOrKeep(hit, reverse, {
      qualifiers: qualified,
      queryText,
    });
    if (verification.status === "exhausted") {
      break;
    }
    if (verification.status !== "verified") {
      continue;
    }
    const place = verification.place;
    if (
      qualified &&
      requiredQualifiers(queryText).some(
        (qualifier) => qualifierStatus(place, qualifier) !== "match",
      )
    ) {
      continue;
    }
    if (!fallbackHitInActiveArea(queryText, place, activeArea, places)) {
      continue;
    }
    kept.push(place);
  }

  const distinct = collapseDuplicatePlaces(kept);
  if (distinct.length === 0 || !uniquePlaceLabels(distinct)) {
    return namedPlaceClarification(queryText, [], true);
  }
  return namedPlaceClarification(queryText, distinct, true);
}

function fallbackHitInActiveArea(
  queryText: string,
  place: Place,
  activeArea: GeographicArea | undefined,
  responsePlaces: Place[],
): boolean {
  const activeMunicipality = activeArea?.municipality;
  if (activeMunicipality) {
    if (!applyLocalityRule(queryText, place, activeArea, responsePlaces)) {
      return false;
    }
    const candidateMunicipality = municipalityName(place);
    return Boolean(
      candidateMunicipality &&
        normalizePlaceText(candidateMunicipality) ===
          normalizePlaceText(activeMunicipality),
    );
  }
  if (activeArea) {
    return matchesActiveRegionCountry(place, activeArea);
  }
  return true;
}
