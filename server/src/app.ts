import express from "express";
import { sessionMiddleware } from "./middleware/session.js";
import { healthRouter } from "./routes/health.js";
import { createGeoRouter } from "./routes/geo.js";
import { createPlanRouter, type PlanRouteDeps } from "./routes/plan.js";
import { sessionRouter } from "./routes/session.js";
import { tripsRouter } from "./routes/trips.js";

export type CreateAppDeps = PlanRouteDeps;

export function createApp(deps: CreateAppDeps = {}) {
  const app = express();
  app.use(express.json());
  app.use(healthRouter);
  app.use(sessionMiddleware);
  app.use(sessionRouter);
  app.use(createGeoRouter(deps));
  app.use(createPlanRouter(deps));
  app.use(tripsRouter);
  return app;
}
