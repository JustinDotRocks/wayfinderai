import type { TripPlan } from "../orchestrator/tripPlanSchema.js";
import { prisma } from "./prisma.js";

export async function saveDraftTrip(input: {
  sessionId: string;
  originalRequest: string;
  plan: TripPlan;
}): Promise<string> {
  const { sessionId, originalRequest, plan } = input;
  const stops = [
    {
      position: 0,
      kind: "origin" as const,
      queryText: plan.origin.queryText,
      category: plan.origin.category,
      plannedDurationMin: null,
    },
    ...plan.stops.map((stop, index) => ({
      position: index + 1,
      kind: "waypoint" as const,
      queryText: stop.queryText,
      category: stop.category,
      plannedDurationMin: stop.plannedDurationMin,
    })),
    {
      position: plan.stops.length + 1,
      kind: "destination" as const,
      queryText: plan.destination.queryText,
      category: plan.destination.category,
      plannedDurationMin: null,
    },
  ];

  const trip = await prisma.$transaction((tx) =>
    tx.trip.create({
      data: {
        sessionId,
        originalRequest,
        objective: plan.objective,
        status: "draft",
        stops: { create: stops },
        constraints: {
          create: plan.constraints.map((constraint) => ({
            type: constraint.type,
            strength: constraint.strength,
            valueText: constraint.valueText,
            status: "not_verified",
          })),
        },
        events: {
          create: {
            type: "created",
            detailJson: { status: "draft" },
          },
        },
      },
    }),
  );

  return trip.id;
}
