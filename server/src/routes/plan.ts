import { Router } from "express";
import { z } from "zod";
import {
  buildAlternatives,
  estimateStopDurationMin,
  evaluateConstraints,
  explainRoute,
} from "../constraints/index.js";
import {
  livePlanConfig,
  logEvaluationEvent,
} from "../db/logEvaluationEvent.js";
import { saveDraftTrip } from "../db/saveDraftTrip.js";
import { updateTripConstraintStatuses } from "../db/updateTripConstraintStatuses.js";
import {
  createReverseLookupSession,
  isCurrentLocationQuery,
  normalizePlaceText,
  PlaceClarificationError,
  PLAN_REVERSE_BUDGET,
  resolvePlanningArea,
  type MapboxAdapter,
  type ResolvedPlanningArea,
  type ReverseLookupSession,
} from "../maps/index.js";
import type { ModelAdapter } from "../models/index.js";
import { OrchestratorError } from "../orchestrator/errors.js";
import {
  PLANNING_AREA_FIELD_MAX_LENGTH,
  STARTING_ADDRESS_MAX_LENGTH,
  TRIP_REQUEST_MAX_LENGTH,
} from "../orchestrator/limits.js";
import { describePlanFailure } from "../orchestrator/planFailure.js";
import { resolvePlan } from "../orchestrator/resolvePlan.js";
import type { TripPlan } from "../orchestrator/tripPlanSchema.js";

export type PlanRouteDeps = {
  modelAdapter?: ModelAdapter;
  mapboxAdapter?: MapboxAdapter;
};

const currentLocationSchema = z.strictObject({
  latitude: z.number().finite().gte(-90).lte(90),
  longitude: z.number().finite().gte(-180).lte(180),
});

const tripRequestSchema = z.string().trim().min(1).max(TRIP_REQUEST_MAX_LENGTH);

const startingAddressSchema = z
  .string()
  .trim()
  .max(STARTING_ADDRESS_MAX_LENGTH)
  .optional()
  .transform((value) => {
    if (value === undefined || value === "") {
      return undefined;
    }
    return value;
  });

const planningAreaFieldSchema = z
  .string()
  .trim()
  .min(1)
  .max(PLANNING_AREA_FIELD_MAX_LENGTH);

const planningAreaSchema = z
  .strictObject({
    municipality: planningAreaFieldSchema,
    region: planningAreaFieldSchema.optional(),
  })
  .optional();

export const planRequestSchema = z.discriminatedUnion("locationOn", [
  z.strictObject({
    tripRequest: tripRequestSchema,
    startingAddress: startingAddressSchema,
    locationOn: z.literal(true),
    currentLocation: currentLocationSchema,
    planningArea: planningAreaSchema,
  }),
  z.strictObject({
    tripRequest: tripRequestSchema,
    startingAddress: startingAddressSchema,
    locationOn: z.literal(false),
    planningArea: planningAreaSchema,
  }),
]);

export function createPlanRouter(deps: PlanRouteDeps = {}) {
  const router = Router();

  router.post("/api/trips/plan", async (req, res) => {
    if (!req.sessionId) {
      res.status(401).json({ error: "Session required" });
      return;
    }

    const parsed = planRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid plan request" });
      return;
    }

    const startedAt = Date.now();
    const toolCalls: TripPlan["proposedToolCalls"] = [];

    try {
      const { planTrip } = await import("../orchestrator/planTrip.js");
      const modelAdapter = await getModelAdapter(deps);
      const planInput = {
        tripRequest: parsed.data.tripRequest,
        locationOn: parsed.data.locationOn,
        ...(parsed.data.startingAddress !== undefined
          ? { startingAddress: parsed.data.startingAddress }
          : {}),
      };
      const result = await planTrip(planInput, modelAdapter);
      let plan: TripPlan | undefined =
        result.kind === "plan" ? result.plan : undefined;

      if (result.kind === "clarification") {
        if (
          shouldContinuePastCityQuestion(result.question, result.plan, parsed.data)
        ) {
          plan = completeBypassedPlan(result.plan);
        } else {
          try {
            await logLivePlan({
              startedAt,
              toolCalls: [],
              outcome: "clarification",
            });
          } catch {
            // Return the clarification even if evaluation logging fails.
          }
          res.status(200).json({
            status: "clarification",
            clarification: {
              question: result.question,
              options: result.options,
            },
          });
          return;
        }
      }

      if (!plan) {
        throw new OrchestratorError("invalid_model_plan", "Plan was missing");
      }

      const currentLocation = parsed.data.locationOn
        ? {
            longitude: parsed.data.currentLocation.longitude,
            latitude: parsed.data.currentLocation.latitude,
          }
        : undefined;
      const mapboxAdapter = await getMapboxAdapter(deps);
      const reverse: ReverseLookupSession = createReverseLookupSession(
        mapboxAdapter,
        PLAN_REVERSE_BUDGET,
      );
      let resolvedPlanningArea: ResolvedPlanningArea | undefined;
      if (parsed.data.planningArea) {
        const planningLookup = await resolvePlanningArea(
          mapboxAdapter,
          parsed.data.planningArea.municipality,
          parsed.data.planningArea.region,
          reverse,
        );
        if (planningLookup.status === "clarification") {
          try {
            await logLivePlan({
              startedAt,
              toolCalls,
              outcome: "clarification",
            });
          } catch {
            // Return the clarification even if evaluation logging fails.
          }
          res.status(200).json({
            status: "clarification",
            clarification: {
              question: planningLookup.question,
              options: planningLookup.options,
            },
          });
          return;
        }
        resolvedPlanningArea = {
          area: planningLookup.area,
          coordinates: {
            longitude: planningLookup.place.longitude,
            latitude: planningLookup.place.latitude,
          },
        };
      }
      const draft = await resolvePlan(
        plan,
        mapboxAdapter,
        currentLocation,
        toolCalls,
        parsed.data.startingAddress,
        resolvedPlanningArea,
        reverse,
      );
      if (draft.status === "clarification") {
        try {
          await logLivePlan({
            startedAt,
            toolCalls,
            outcome: "clarification",
          });
        } catch {
          // Return the clarification even if evaluation logging fails.
        }
        res.status(200).json({
          status: "clarification",
          clarification: draft.clarification,
        });
        return;
      }
      const tripId = await saveDraftTrip({
        sessionId: req.sessionId,
        originalRequest: parsed.data.tripRequest,
        plan,
      });
      const visitSeconds = plan.stops.reduce(
        (sum, stop) => sum + estimateStopDurationMin(stop.category) * 60,
        0,
      );
      const totalSeconds = draft.route.durationSeconds + visitSeconds;
      let detourSeconds: number | null = null;
      if (plan.constraints.some((constraint) => constraint.type === "max_detour")) {
        try {
          const direct = await mapboxAdapter.computeRoute([
            {
              longitude: draft.origin.longitude,
              latitude: draft.origin.latitude,
            },
            {
              longitude: draft.destination.longitude,
              latitude: draft.destination.latitude,
            },
          ]);
          detourSeconds = Math.max(
            0,
            draft.route.durationSeconds - direct.durationSeconds,
          );
        } catch {
          detourSeconds = null;
        }
      }
      const departAt = new Date();
      const evaluated = evaluateConstraints(
        plan.constraints,
        departAt,
        totalSeconds,
        detourSeconds,
      );
      const feasible = !evaluated.some(
        (constraint) =>
          constraint.strength === "must" && constraint.status === "not_met",
      );
      const constraints = await updateTripConstraintStatuses(
        tripId,
        evaluated,
        feasible,
      );
      const explanation = explainRoute({
        driveSeconds: draft.route.durationSeconds,
        visitSeconds,
        detourSeconds,
        constraints: evaluated,
      });
      const visitMinutes = visitSeconds / 60;
      const alternatives = buildAlternatives({
        constraints: evaluated,
        departAt,
        totalSeconds,
        stops: plan.stops.map(({ queryText, category }) => ({
          queryText,
          category,
        })),
      });
      try {
        await logLivePlan({
          startedAt,
          toolCalls,
          outcome: "planned",
          tripId,
        });
      } catch {
        // Return the saved draft even if evaluation logging fails.
      }
      res.status(200).json({
        ...draft,
        tripId,
        constraints,
        feasible,
        explanation,
        visitMinutes,
        alternatives,
      });
    } catch (error) {
      if (error instanceof PlaceClarificationError) {
        try {
          await logLivePlan({
            startedAt,
            toolCalls,
            outcome: "clarification",
          });
        } catch {
          // Return the clarification even if evaluation logging fails.
        }
        res.status(200).json({
          status: "clarification",
          clarification: {
            question: error.question,
            options: error.options,
          },
        });
        return;
      }
      try {
        await logLivePlan({
          startedAt,
          toolCalls,
          outcome: "error",
          errorType: errorTypeOf(error),
        });
      } catch {
        // Keep the original plan failure response if evaluation logging fails.
      }
      if (error instanceof OrchestratorError && error.code === "invalid_input") {
        res.status(400).json({ error: "Invalid plan request" });
        return;
      }
      const failure = describePlanFailure(error);
      res.status(failure.status).json(failure.body);
    }
  });

  return router;
}

async function logLivePlan(input: {
  startedAt: number;
  toolCalls: TripPlan["proposedToolCalls"];
  outcome: "planned" | "clarification" | "error";
  tripId?: string;
  errorType?: string | null;
}): Promise<void> {
  const config = livePlanConfig();
  await logEvaluationEvent({
    tripId: input.tripId ?? null,
    model: config.model,
    modelParameters: config.modelParameters,
    promptVersion: config.promptVersion,
    latencyMs: Date.now() - input.startedAt,
    toolCalls: input.toolCalls,
    outcome: input.outcome,
    errorType: input.errorType ?? null,
  });
}

function errorTypeOf(error: unknown): string | null {
  if (error instanceof OrchestratorError) {
    return error.code;
  }
  if (
    error &&
    typeof error === "object" &&
    "code" in error &&
    typeof error.code === "string"
  ) {
    return error.code;
  }
  return null;
}

async function getModelAdapter(deps: PlanRouteDeps): Promise<ModelAdapter> {
  if (deps.modelAdapter) {
    return deps.modelAdapter;
  }
  const { createModelAdapter } = await import("../models/adapter.js");
  return createModelAdapter();
}

const CITY_QUESTION_WORDS = new Set([
  "city",
  "town",
  "municipality",
  "region",
  "province",
  "state",
]);
const CITY_QUESTION_NEXT = new Set([
  "is",
  "are",
  "do",
  "does",
  "should",
  "was",
]);
const CITY_QUESTION_FOLLOW = new Set([
  "which",
  "what",
  "when",
  "where",
  "who",
  "how",
  "should",
  "do",
  "does",
  "would",
  "can",
  "could",
  "will",
]);

type PlanRequestData = {
  locationOn: boolean;
  startingAddress?: string;
  planningArea?: { municipality: string; region?: string };
};

function shouldContinuePastCityQuestion(
  question: string,
  plan: TripPlan,
  request: PlanRequestData,
): boolean {
  if (
    !request.locationOn &&
    request.planningArea === undefined &&
    request.startingAddress === undefined
  ) {
    return false;
  }
  const places = [plan.origin, plan.destination, ...plan.stops];
  if (
    !request.locationOn &&
    places.some((place) => isCurrentLocationQuery(place.queryText))
  ) {
    return false;
  }
  if (places.some((place) => isCategoryRequest(place.queryText, place.category))) {
    return false;
  }
  if (question.toLowerCase().includes("did you mean")) {
    return false;
  }
  if ((question.match(/\?/g) ?? []).length > 1) {
    return false;
  }
  const namedPhrases = places
    .map((place) => place.queryText.split(",")[0]?.trim() ?? "")
    .filter(
      (phrase) => phrase !== "" && !isCurrentLocationQuery(phrase),
    );
  const normalizedQuestion = normalizePlaceText(question);
  if (
    !namedPhrases.some((phrase) =>
      normalizedQuestion.includes(normalizePlaceText(phrase)),
    )
  ) {
    return false;
  }
  if (hasCompoundFollowUp(normalizedQuestion)) {
    return false;
  }
  return (
    matchesCityQuestionPattern(normalizedQuestion) ||
    namedPhrases.some((phrase) =>
      startsWithPlaceInQuestion(normalizedQuestion, phrase),
    )
  );
}

function isCategoryRequest(queryText: string, category: string | null): boolean {
  const text = queryText.trim();
  if (/^(a|an|any|some)\s/i.test(text)) {
    return true;
  }
  if (/\bnear\b/i.test(text)) {
    return true;
  }
  if (!category) {
    return false;
  }
  const normalizedText = text.toLowerCase();
  const normalizedCategory = category.trim().toLowerCase();
  return (
    normalizedText === normalizedCategory ||
    normalizedText === `the ${normalizedCategory}`
  );
}

function matchesCityQuestionPattern(normalizedQuestion: string): boolean {
  const tokens = normalizedQuestion.split(" ").filter((token) => token !== "");
  if (!tokens.includes("in")) {
    return false;
  }
  for (let index = 0; index < tokens.length; index += 1) {
    if (tokens[index] !== "which" && tokens[index] !== "what") {
      continue;
    }
    let cursor = index + 1;
    let geoCount = 0;
    while (cursor < tokens.length) {
      const token = tokens[cursor]!;
      if (CITY_QUESTION_WORDS.has(token)) {
        geoCount += 1;
        cursor += 1;
        continue;
      }
      if ((token === "or" || token === "and") && geoCount > 0) {
        cursor += 1;
        continue;
      }
      break;
    }
    if (geoCount === 0) {
      continue;
    }
    const next = tokens[cursor];
    if (next === undefined || CITY_QUESTION_NEXT.has(next)) {
      return true;
    }
  }
  return false;
}

function startsWithPlaceInQuestion(
  normalizedQuestion: string,
  phrase: string,
): boolean {
  const normalizedPhrase = normalizePlaceText(phrase);
  if (normalizedPhrase === "") {
    return false;
  }
  return (
    normalizedQuestion === `is ${normalizedPhrase} in` ||
    normalizedQuestion.startsWith(`is ${normalizedPhrase} in `) ||
    normalizedQuestion === `where is ${normalizedPhrase}` ||
    normalizedQuestion.startsWith(`where is ${normalizedPhrase} `)
  );
}

function hasCompoundFollowUp(normalizedQuestion: string): boolean {
  const tokens = normalizedQuestion.split(" ").filter((token) => token !== "");
  for (let index = 0; index < tokens.length; index += 1) {
    if (tokens[index] !== "and") {
      continue;
    }
    let cursor = index + 1;
    if (tokens[cursor] === "also") {
      cursor += 1;
    }
    for (let later = cursor; later < tokens.length; later += 1) {
      if (CITY_QUESTION_FOLLOW.has(tokens[later]!)) {
        return true;
      }
    }
  }
  return false;
}

function completeBypassedPlan(plan: TripPlan): TripPlan {
  const proposedToolCalls = [...plan.proposedToolCalls];
  const namedQueries = [plan.origin, plan.destination, ...plan.stops]
    .map((place) => place.queryText)
    .filter((queryText) => !isCurrentLocationQuery(queryText));
  for (const queryText of namedQueries) {
    const present = proposedToolCalls.some(
      (call) =>
        call.name === "geocodePlace" &&
        call.arguments.queryText.trim().toLowerCase() ===
          queryText.trim().toLowerCase(),
    );
    if (!present) {
      proposedToolCalls.push({
        name: "geocodePlace",
        arguments: { queryText },
      });
    }
  }
  const routeTexts = [
    plan.origin.queryText,
    ...plan.stops.map((stop) => stop.queryText),
    plan.destination.queryText,
  ];
  const routeIndex = proposedToolCalls.findIndex(
    (call) => call.name === "computeRoute",
  );
  if (routeIndex >= 0) {
    proposedToolCalls[routeIndex] = {
      name: "computeRoute",
      arguments: { queryTexts: routeTexts },
    };
  } else {
    proposedToolCalls.push({
      name: "computeRoute",
      arguments: { queryTexts: routeTexts },
    });
  }
  return {
    ...plan,
    clarification: null,
    proposedToolCalls,
  };
}

export async function getMapboxAdapter(deps: PlanRouteDeps): Promise<MapboxAdapter> {
  if (deps.mapboxAdapter) {
    return deps.mapboxAdapter;
  }
  const [{ createMapboxAdapter }, { env }] = await Promise.all([
    import("../maps/mapbox.js"),
    import("../config/env.js"),
  ]);
  return createMapboxAdapter({ token: env.MAPBOX_TOKEN });
}
