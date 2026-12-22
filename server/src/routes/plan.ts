import { Router } from "express";
import { z } from "zod";
import {
  livePlanConfig,
  logEvaluationEvent,
} from "../db/logEvaluationEvent.js";
import { saveDraftTrip } from "../db/saveDraftTrip.js";
import {
  createReverseLookupSession,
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

      if (result.kind === "clarification") {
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
        result.plan,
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
        plan: result.plan,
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
      res.status(200).json({ ...draft, tripId });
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
      res.status(502).json({ error: "Plan request failed" });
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

async function getMapboxAdapter(deps: PlanRouteDeps): Promise<MapboxAdapter> {
  if (deps.mapboxAdapter) {
    return deps.mapboxAdapter;
  }
  const [{ createMapboxAdapter }, { env }] = await Promise.all([
    import("../maps/mapbox.js"),
    import("../config/env.js"),
  ]);
  return createMapboxAdapter({ token: env.MAPBOX_TOKEN });
}
