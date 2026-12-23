import express from "express";
import { createRateLimit } from "./middleware/rateLimit.js";
import { sessionMiddleware } from "./middleware/session.js";
import { healthRouter } from "./routes/health.js";
import { createGeoRouter } from "./routes/geo.js";
import { createPlanRouter, type PlanRouteDeps } from "./routes/plan.js";
import { createRerouteRouter } from "./routes/reroute.js";
import { sessionRouter } from "./routes/session.js";
import { tripsRouter } from "./routes/trips.js";

export type CreateAppDeps = PlanRouteDeps & {
  planRateLimit?: { limit: number; windowMs: number };
};

export function createApp(deps: CreateAppDeps = {}) {
  const app = express();
  app.use(express.json());
  app.use(healthRouter);
  app.use(sessionMiddleware);
  app.use(sessionRouter);
  app.use(createGeoRouter(deps));
  app.post(
    "/api/trips/plan",
    createRateLimit(deps.planRateLimit ?? { limit: 10, windowMs: 60000 }),
  );
  app.use(createPlanRouter(deps));
  app.use(createRerouteRouter(deps));
  app.use(tripsRouter);
  return app;
}
