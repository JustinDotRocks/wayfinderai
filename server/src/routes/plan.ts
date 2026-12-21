import { Router } from "express";
import { z } from "zod";
import type { MapboxAdapter } from "../maps/index.js";
import type { ModelAdapter } from "../models/index.js";
import { OrchestratorError } from "../orchestrator/errors.js";
import { resolvePlan } from "../orchestrator/resolvePlan.js";

export type PlanRouteDeps = {
  modelAdapter?: ModelAdapter;
  mapboxAdapter?: MapboxAdapter;
};

// Same caps WF-26 applies in planTrip.
const TRIP_REQUEST_MAX_LENGTH = 2000;
const STARTING_ADDRESS_MAX_LENGTH = 500;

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

export const planRequestSchema = z.discriminatedUnion("locationOn", [
  z.strictObject({
    tripRequest: tripRequestSchema,
    startingAddress: startingAddressSchema,
    locationOn: z.literal(true),
    currentLocation: currentLocationSchema,
  }),
  z.strictObject({
    tripRequest: tripRequestSchema,
    startingAddress: startingAddressSchema,
    locationOn: z.literal(false),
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
      const draft = await resolvePlan(
        result.plan,
        await getMapboxAdapter(deps),
        currentLocation,
      );
      res.status(200).json(draft);
    } catch (error) {
      if (error instanceof OrchestratorError && error.code === "invalid_input") {
        res.status(400).json({ error: "Invalid plan request" });
        return;
      }
      res.status(502).json({ error: "Plan request failed" });
    }
  });

  return router;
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
