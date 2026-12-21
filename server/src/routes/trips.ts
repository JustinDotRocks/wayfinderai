import { Router } from "express";
import { z } from "zod";
import {
  deleteTripForSession,
  deleteTripsForSession,
  getTripForSession,
  listTripsForSession,
} from "../db/tripHistory.js";

const tripIdSchema = z.uuid();

function readTripId(value: string | string[] | undefined): string | undefined {
  return typeof value === "string" ? value : undefined;
}

export const tripsRouter = Router();

tripsRouter.get("/api/trips", async (req, res) => {
  if (!req.sessionId) {
    res.status(401).json({ error: "Session required" });
    return;
  }

  const trips = await listTripsForSession(req.sessionId);
  res.status(200).json({ trips });
});

tripsRouter.delete("/api/trips", async (req, res) => {
  if (!req.sessionId) {
    res.status(401).json({ error: "Session required" });
    return;
  }

  await deleteTripsForSession(req.sessionId);
  res.status(204).end();
});

tripsRouter.get("/api/trips/:id", async (req, res) => {
  if (!req.sessionId) {
    res.status(401).json({ error: "Session required" });
    return;
  }

  const parsed = tripIdSchema.safeParse(readTripId(req.params.id));
  if (!parsed.success) {
    res.status(404).json({ error: "Trip not found" });
    return;
  }

  const trip = await getTripForSession(req.sessionId, parsed.data);
  if (!trip) {
    res.status(404).json({ error: "Trip not found" });
    return;
  }

  res.status(200).json(trip);
});

tripsRouter.delete("/api/trips/:id", async (req, res) => {
  if (!req.sessionId) {
    res.status(401).json({ error: "Session required" });
    return;
  }

  const parsed = tripIdSchema.safeParse(readTripId(req.params.id));
  if (!parsed.success) {
    res.status(404).json({ error: "Trip not found" });
    return;
  }

  const deleted = await deleteTripForSession(req.sessionId, parsed.data);
  if (!deleted) {
    res.status(404).json({ error: "Trip not found" });
    return;
  }

  res.status(204).end();
});
