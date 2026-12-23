import { z } from "zod";

const queryTextSchema = z.string().min(1);

const placeSchema = z.strictObject({
  queryText: queryTextSchema,
  category: z.string().nullable(),
});

const stopSchema = z.strictObject({
  queryText: queryTextSchema,
  category: z.string().nullable(),
  plannedDurationMin: z.number().int().nonnegative().nullable(),
  kind: z.literal("waypoint"),
});

const constraintSchema = z.strictObject({
  type: z.enum([
    "arrival_deadline",
    "stop_order",
    "max_detour",
    "budget",
    "accessibility",
    "fuel_type",
    "opening_hours",
    "visit_duration",
  ]),
  strength: z.enum(["must", "prefer"]),
  valueText: z.string().min(1),
});

const clarificationSchema = z
  .strictObject({
    question: z.string().min(1),
    options: z.array(z.string().min(1)),
  })
  .nullable();

const proposedToolCallSchema = z.discriminatedUnion("name", [
  z.strictObject({
    name: z.literal("geocodePlace"),
    arguments: z.strictObject({
      queryText: queryTextSchema,
    }),
  }),
  z.strictObject({
    name: z.literal("searchNearbyPlaces"),
    arguments: z.strictObject({
      queryText: queryTextSchema,
      nearQueryText: queryTextSchema,
    }),
  }),
  z.strictObject({
    name: z.literal("computeRoute"),
    arguments: z.strictObject({
      queryTexts: z.array(queryTextSchema),
    }),
  }),
]);

export const tripPlanSchema = z.strictObject({
  objective: z.enum(["fastest", "fewest_stops", "accessible"]),
  origin: placeSchema,
  destination: placeSchema,
  stops: z.array(stopSchema),
  constraints: z.array(constraintSchema),
  clarification: clarificationSchema,
  proposedToolCalls: z.array(proposedToolCallSchema),
});

export type TripPlan = z.infer<typeof tripPlanSchema>;

export function parseTripPlan(input: unknown): TripPlan {
  return tripPlanSchema.parse(input);
}
