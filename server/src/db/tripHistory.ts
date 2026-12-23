import { prisma } from "./prisma.js";

const stopSelect = {
  position: true,
  kind: true,
  queryText: true,
  category: true,
  plannedDurationMin: true,
} as const;

const tripSelect = {
  id: true,
  originalRequest: true,
  status: true,
  objective: true,
  createdAt: true,
  updatedAt: true,
  stops: {
    select: stopSelect,
    orderBy: { position: "asc" as const },
  },
} as const;

function serializeStop(stop: {
  position: number;
  kind: string;
  queryText: string;
  category: string | null;
  plannedDurationMin: number | null;
}) {
  return {
    position: stop.position,
    kind: stop.kind,
    queryText: stop.queryText,
    category: stop.category,
    plannedDurationMin: stop.plannedDurationMin,
  };
}

function serializeTrip(trip: {
  id: string;
  originalRequest: string;
  status: string;
  objective: string;
  createdAt: Date;
  updatedAt: Date;
  stops: Array<{
    position: number;
    kind: string;
    queryText: string;
    category: string | null;
    plannedDurationMin: number | null;
  }>;
}) {
  return {
    id: trip.id,
    originalRequest: trip.originalRequest,
    status: trip.status,
    objective: trip.objective,
    createdAt: trip.createdAt.toISOString(),
    updatedAt: trip.updatedAt.toISOString(),
    stops: trip.stops.map(serializeStop),
  };
}

export async function listTripsForSession(sessionId: string) {
  const trips = await prisma.trip.findMany({
    where: { sessionId },
    select: tripSelect,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
  });
  return trips.map(serializeTrip);
}

export async function getTripForSession(sessionId: string, tripId: string) {
  const trip = await prisma.trip.findFirst({
    where: { id: tripId, sessionId },
    select: {
      ...tripSelect,
      feasible: true,
      constraints: {
        select: {
          type: true,
          strength: true,
          valueText: true,
          status: true,
        },
      },
    },
  });
  if (!trip) {
    return null;
  }
  return {
    ...serializeTrip(trip),
    feasible: trip.feasible,
    constraints: trip.constraints.map((constraint) => ({
      type: constraint.type,
      strength: constraint.strength,
      valueText: constraint.valueText,
      status: constraint.status,
    })),
  };
}

export async function deleteTripForSession(
  sessionId: string,
  tripId: string,
): Promise<boolean> {
  const result = await prisma.trip.deleteMany({
    where: { id: tripId, sessionId },
  });
  return result.count > 0;
}

export async function deleteTripsForSession(sessionId: string): Promise<void> {
  await prisma.trip.deleteMany({
    where: { sessionId },
  });
}
