import { Router } from "express";
import { z } from "zod";
import {
  createReverseLookupSession,
  DISPLAY_REVERSE_BUDGET,
  type MapboxAdapter,
} from "../maps/index.js";

export type GeoRouteDeps = {
  mapboxAdapter?: MapboxAdapter;
};

const currentLocationSchema = z.strictObject({
  latitude: z.number().finite().gte(-90).lte(90),
  longitude: z.number().finite().gte(-180).lte(180),
});

export const planningAreaDisplaySchema = z.strictObject({
  currentLocation: currentLocationSchema,
});

export function createGeoRouter(deps: GeoRouteDeps = {}) {
  const router = Router();

  router.post("/api/geo/planning-area", async (req, res) => {
    if (!req.sessionId) {
      res.status(401).json({ error: "Session required" });
      return;
    }

    const parsed = planningAreaDisplaySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid planning area request" });
      return;
    }

    try {
      const adapter = await getMapboxAdapter(deps);
      const reverse = createReverseLookupSession(
        adapter,
        DISPLAY_REVERSE_BUDGET,
      );
      const result = await reverse.lookup({
        longitude: parsed.data.currentLocation.longitude,
        latitude: parsed.data.currentLocation.latitude,
      });
      const area = result.status === "ok" ? result.area : null;
      res.status(200).json({
        status: "resolved",
        planningArea: {
          municipality: area?.municipality ?? null,
          region: area?.regionName ?? null,
          country: area?.countryName ?? null,
        },
      });
    } catch {
      res.status(502).json({ error: "Planning area request failed" });
    }
  });

  return router;
}

async function getMapboxAdapter(deps: GeoRouteDeps): Promise<MapboxAdapter> {
  if (deps.mapboxAdapter) {
    return deps.mapboxAdapter;
  }
  const [{ createMapboxAdapter }, { env }] = await Promise.all([
    import("../maps/mapbox.js"),
    import("../config/env.js"),
  ]);
  return createMapboxAdapter({ token: env.MAPBOX_TOKEN });
}
