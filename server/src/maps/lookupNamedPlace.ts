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
  areaFromPlace,
  createReverseLookupSession,
  isQualifiedQuery,
  matchesActiveRegion,
  matchesActiveRegionCountry,
  municipalityName,
  namedPlaceClarification,
  namedPlaceWhichClarification,
  namesMunicipality,
  PLAN_REVERSE_BUDGET,
  regionallyCompatible,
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

type EvaluatedHits = {
  choice: PlaceChoice;
  verifiedExact: Place[];
  verifiedRelative: Place[];
};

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

  const firstPass = await evaluateNamedHits(
    places,
    queryText,
    reverse,
    lookupContext,
    qualified,
  );
  if (firstPass.choice.status === "resolved") {
    return firstPass.choice;
  }
  const firstPassForRetry = await withVerifiedRelativeMatches(
    firstPass,
    places,
    queryText,
    reverse,
    lookupContext,
    qualified,
  );
  if (
    !shouldRetryWithActiveArea(
      queryText,
      qualified,
      lookupContext.activeArea,
      places,
      firstPassForRetry,
    )
  ) {
    return firstPass.choice;
  }

  const activeArea = lookupContext.activeArea!;
  const retryQuery = activeAreaRetryQuery(queryText, activeArea);
  const retryPlaces = proximity
    ? await adapter.geocodePlace(retryQuery, proximity)
    : await adapter.geocodePlace(retryQuery);
  const retry = await withVerifiedRelativeMatches(
    await evaluateNamedHits(
      retryPlaces,
      queryText,
      reverse,
      lookupContext,
      qualified,
    ),
    retryPlaces,
    queryText,
    reverse,
    lookupContext,
    qualified,
  );
  const inArea = retryHitsInActiveArea(
    queryText,
    activeArea,
    retry.verifiedExact,
    retry.verifiedRelative,
  );
  if (inArea.length === 1) {
    return { status: "resolved", place: inArea[0]! };
  }
  if (inArea.length > 1) {
    return namedPlaceClarification(queryText, inArea, false, false);
  }
  return firstPass.choice;
}

async function evaluateNamedHits(
  places: Place[],
  queryText: string,
  reverse: ReverseLookupSession,
  lookupContext: NamedLookupContext,
  qualified: boolean,
): Promise<EvaluatedHits> {
  let verifiedExact: Place[] = [];
  let verifiedRelative: Place[] = [];
  const finish = (choice: PlaceChoice): EvaluatedHits => ({
    choice,
    verifiedExact,
    verifiedRelative,
  });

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

  const verifiedExactHits: Place[] = [];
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
    verifiedExactHits.push(verification.place);
  }

  if (exactBudgetExhausted && exactCandidates.length > 1) {
    return finish(namedPlaceClarification(queryText, exactCandidates, false));
  }
  if (unverifiedExact > 0 && verifiedExactHits.length + unverifiedExact > 1) {
    return finish(namedPlaceClarification(queryText, exactCandidates, false));
  }
  if (unverifiedExact > 0 && verifiedExactHits.length === 0) {
    return finish(namedPlaceClarification(queryText, exactCandidates, true));
  }
  if (exactBudgetExhausted && verifiedExactHits.length <= 1 && unverifiedExact > 0) {
    return finish(namedPlaceClarification(queryText, exactCandidates, true));
  }

  const distinctExact = collapseDuplicatePlaces(verifiedExactHits);
  verifiedExact = distinctExact;
  if (distinctExact.length > 1) {
    const activeMunicipality = lookupContext.activeArea?.municipality;
    if (!activeMunicipality) {
      return finish(namedPlaceClarification(queryText, distinctExact, false, false));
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
        return finish({ status: "resolved", place: survivor });
      }
      return finish(namedPlaceWhichClarification(queryText, distinctExact));
    }
    if (survivors.length === 0) {
      const clarification = namedPlaceWhichClarification(
        queryText,
        distinctExact,
      );
      if (clarification.status !== "clarification") {
        return finish(clarification);
      }
      return finish({
        ...clarification,
        noActiveMunicipalityMatch: true,
      });
    }
    return finish(namedPlaceClarification(queryText, survivors, false, false));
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
      return finish({ status: "resolved", place });
    }
    if (matchesActiveRegion(place, lookupContext.activeArea)) {
      return finish({ status: "resolved", place });
    }
    return finish(namedPlaceClarification(queryText, [place], true));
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
    verifiedRelative = distinctRelative;
    if (distinctRelative.length === 1) {
      return finish({ status: "resolved", place: distinctRelative[0]! });
    }
    if (distinctRelative.length > 1) {
      return finish(
        namedPlaceClarification(queryText, distinctRelative, false, false),
      );
    }
  }

  if (exactCandidates.length === 0 && partialCandidates.length === 0) {
    return finish(
      await offerVerifiedFallbackHits(
        queryText,
        places,
        reverse,
        lookupContext.activeArea,
        qualified,
      ),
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
      return finish(fallback);
    }
    return finish(namedPlaceClarification(queryText, [fallback.place], true));
  }
  return finish(
    namedPlaceClarification(
      queryText,
      labelPlaces,
      fallback.question.startsWith("Please confirm") || labelPlaces.length > 0,
    ),
  );
}

async function withVerifiedRelativeMatches(
  evaluated: EvaluatedHits,
  places: Place[],
  queryText: string,
  reverse: ReverseLookupSession,
  lookupContext: NamedLookupContext,
  qualified: boolean,
): Promise<EvaluatedHits> {
  const activeMunicipality = lookupContext.activeArea?.municipality;
  if (
    qualified ||
    !activeMunicipality ||
    evaluated.verifiedRelative.length > 0
  ) {
    return evaluated;
  }
  return {
    ...evaluated,
    verifiedRelative: await collectVerifiedRelativeMatches(
      places,
      queryText,
      reverse,
      activeMunicipality,
    ),
  };
}

async function collectVerifiedRelativeMatches(
  places: Place[],
  queryText: string,
  reverse: ReverseLookupSession,
  activeMunicipality: string,
): Promise<Place[]> {
  const relativeMatches: Place[] = [];
  for (const candidate of places) {
    const verification = await verifyPlaceGeographyOrKeep(candidate, reverse, {
      locality: true,
      queryText,
    });
    if (verification.status !== "verified") {
      continue;
    }
    if (relativePlaceMatch(queryText, verification.place, activeMunicipality)) {
      relativeMatches.push(verification.place);
    }
  }
  return collapseDuplicatePlaces(relativeMatches);
}

function shouldRetryWithActiveArea(
  queryText: string,
  qualified: boolean,
  activeArea: GeographicArea | undefined,
  firstPassPlaces: Place[],
  firstPass: EvaluatedHits,
): boolean {
  const activeMunicipality = activeArea?.municipality;
  if (qualified || !activeMunicipality) {
    return false;
  }
  if (namesMunicipality(queryText, activeMunicipality, firstPassPlaces)) {
    return false;
  }
  if (firstPass.choice.status === "resolved") {
    return false;
  }
  return !hasLocalExactOrRelativeMatch(
    queryText,
    activeMunicipality,
    firstPass.verifiedExact,
    firstPass.verifiedRelative,
  );
}

function hasLocalExactOrRelativeMatch(
  queryText: string,
  activeMunicipality: string,
  verifiedExact: Place[],
  verifiedRelative: Place[],
): boolean {
  const localExact = verifiedExact.some((place) => {
    const candidateMunicipality = municipalityName(place);
    return (
      nameMatchKind(queryText, place) === "exact" &&
      Boolean(candidateMunicipality) &&
      normalizePlaceText(candidateMunicipality!) ===
        normalizePlaceText(activeMunicipality)
    );
  });
  if (localExact) {
    return true;
  }
  return verifiedRelative.some((place) =>
    relativePlaceMatch(queryText, place, activeMunicipality),
  );
}

function activeAreaRetryQuery(
  queryText: string,
  activeArea: GeographicArea,
): string {
  const municipality = activeArea.municipality!;
  if (activeArea.regionName) {
    return `${queryText}, ${municipality}, ${activeArea.regionName}`;
  }
  return `${queryText}, ${municipality}`;
}

function retryHitsInActiveArea(
  queryText: string,
  activeArea: GeographicArea,
  verifiedExact: Place[],
  verifiedRelative: Place[],
): Place[] {
  const activeMunicipality = activeArea.municipality;
  if (!activeMunicipality) {
    return [];
  }
  const candidates = [
    ...verifiedExact.filter(
      (place) => nameMatchKind(queryText, place) === "exact",
    ),
    ...verifiedRelative.filter((place) =>
      relativePlaceMatch(queryText, place, activeMunicipality),
    ),
  ].filter((place) => retryHitInActiveArea(place, activeArea));
  return collapseDuplicatePlaces(candidates);
}

function retryHitInActiveArea(
  place: Place,
  activeArea: GeographicArea,
): boolean {
  const candidateMunicipality = municipalityName(place);
  if (
    !activeArea.municipality ||
    !candidateMunicipality ||
    normalizePlaceText(candidateMunicipality) !==
      normalizePlaceText(activeArea.municipality)
  ) {
    return false;
  }
  return regionallyCompatible(areaFromPlace(place), activeArea);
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
