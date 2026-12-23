import { Router } from "express";
import { z } from "zod";
import { prisma } from "../db/prisma.js";
import { getTripForSession } from "../db/tripHistory.js";
import { describePlanFailure } from "../orchestrator/planFailure.js";
import { getMapboxAdapter, type PlanRouteDeps } from "./plan.js";

const tripIdSchema = z.uuid();

const coordinateSchema = z.strictObject({
  latitude: z.number().finite().gte(-90).lte(90),
  longitude: z.number().finite().gte(-180).lte(180),
});

const rerouteRequestSchema = z.strictObject({
  currentLocation: coordinateSchema,
  remaining: z.array(coordinateSchema).min(1).max(5),
});

function readTripId(value: string | string[] | undefined): string | undefined {
  return typeof value === "string" ? value : undefined;
}

function toMapboxPoint(point: { latitude: number; longitude: number }) {
  return {
    longitude: point.longitude,
    latitude: point.latitude,
  };
}

export function createRerouteRouter(deps: PlanRouteDeps = {}) {
  const router = Router();

  router.post("/api/trips/:id/reroute", async (req, res) => {
    if (!req.sessionId) {
      res.status(401).json({ error: "Session required" });
      return;
    }

    const parsedId = tripIdSchema.safeParse(readTripId(req.params.id));
    if (!parsedId.success) {
      res.status(404).json({ error: "Trip not found" });
      return;
    }

    const trip = await getTripForSession(req.sessionId, parsedId.data);
    if (!trip) {
      res.status(404).json({ error: "Trip not found" });
      return;
    }

    if (trip.status !== "confirmed") {
      res.status(409).json({ error: "Trip is not confirmed" });
      return;
    }

    const parsed = rerouteRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid reroute request" });
      return;
    }

    try {
      const mapboxAdapter = await getMapboxAdapter(deps);
      const route = await mapboxAdapter.computeRoute([
        toMapboxPoint(parsed.data.currentLocation),
        ...parsed.data.remaining.map(toMapboxPoint),
      ]);
      await prisma.tripEvent.create({
        data: {
          tripId: trip.id,
          type: "rerouted",
          detailJson: {},
        },
      });
      res.status(200).json({
        route: {
          geometry: route.geometry,
          distanceMeters: route.distanceMeters,
          durationSeconds: route.durationSeconds,
        },
      });
    } catch (error) {
      const failure = describePlanFailure(error);
      res.status(failure.status).json(failure.body);
    }
  });

  return router;
}
