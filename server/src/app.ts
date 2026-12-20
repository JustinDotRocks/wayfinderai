import express from "express";
import { sessionMiddleware } from "./middleware/session.js";
import { healthRouter } from "./routes/health.js";
import { sessionRouter } from "./routes/session.js";

export function createApp() {
  const app = express();
  app.use(express.json());
  app.use(healthRouter);
  app.use(sessionMiddleware);
  app.use(sessionRouter);
  return app;
}
