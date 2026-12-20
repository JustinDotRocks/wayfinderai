import { z } from "zod";

const queryText = z.string().trim().min(1);

export const geocodePlaceArgsSchema = z
  .object({
    queryText,
  })
  .strict();

export const searchNearbyPlacesArgsSchema = z
  .object({
    queryText,
    nearQueryText: queryText,
  })
  .strict();

export const computeRouteArgsSchema = z
  .object({
    queryTexts: z.array(queryText).min(2),
  })
  .strict();
