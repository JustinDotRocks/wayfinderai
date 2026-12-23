import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { MapboxAdapter, Place, Route } from "../server/src/maps/index.ts";
import type { ModelAdapter } from "../server/src/models/index.ts";
import type { createApp as CreateApp } from "../server/src/app.ts";
import { estimateStopDurationMin } from "../server/src/constraints/index.ts";
import {
  parseTripPlan,
  type TripPlan,
} from "../server/src/orchestrator/index.ts";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const DEPART_AT_3PM = new Date(2026, 11, 22, 15, 0, 0);

const downtown: Place = {
  name: "Downtown",
  longitude: -52.71,
  latitude: 47.56,
  featureType: "neighborhood",
};

const signalHill: Place = {
  name: "Signal Hill",
  longitude: -52.6814,
  latitude: 47.5707,
};

const grocery: Place = {
  name: "Grocery",
  longitude: -52.712,
  latitude: 47.561,
};

const gas: Place = {
  name: "Gas",
  longitude: -52.713,
  latitude: 47.562,
};

const pharmacy: Place = {
  name: "Pharmacy",
  longitude: -52.714,
  latitude: 47.563,
};

const coffee: Place = {
  name: "Coffee",
  longitude: -52.715,
  latitude: 47.564,
};

const shortRoute: Route = {
  distanceMeters: 1200,
  durationSeconds: 180,
  geometry: [
    { longitude: -52.71, latitude: 47.56 },
    { longitude: -52.6814, latitude: 47.5707 },
  ],
};

const groceryRoute: Route = {
  distanceMeters: 1200,
  durationSeconds: 180,
  geometry: [
    { longitude: -52.71, latitude: 47.56 },
    { longitude: -52.712, latitude: 47.561 },
    { longitude: -52.6814, latitude: 47.5707 },
  ],
};

const fiftyMinuteRoute: Route = {
  distanceMeters: 40000,
  durationSeconds: 3000,
  geometry: [
    { longitude: -52.71, latitude: 47.56 },
    { longitude: -52.712, latitude: 47.561 },
    { longitude: -52.6814, latitude: 47.5707 },
  ],
};

const threeStopRoute: Route = {
  distanceMeters: 2400,
  durationSeconds: 180,
  geometry: [
    { longitude: -52.71, latitude: 47.56 },
    { longitude: -52.713, latitude: 47.562 },
    { longitude: -52.714, latitude: 47.563 },
    { longitude: -52.715, latitude: 47.564 },
    { longitude: -52.6814, latitude: 47.5707 },
  ],
};

function loadLocalEnv() {
  const envPath = resolve(process.cwd(), ".env");
  if (!existsSync(envPath)) return;
  const text = readFileSync(envPath, "utf8");
  for (const line of text.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq);
    if (!(key in process.env)) process.env[key] = trimmed.slice(eq + 1);
  }
}

function sessionIdFromSetCookie(header: string | null): string {
  expect(header).toBeTruthy();
  const match = header?.match(/(?:^|,\s*)session_id=([^;]+)/);
  expect(match?.[1]).toMatch(UUID_PATTERN);
  return match![1];
}

function groceryPlan(plannedDurationMin: number | null = null): TripPlan {
  return parseTripPlan({
    objective: "fastest",
    origin: { queryText: "downtown", category: null },
    destination: { queryText: "Signal Hill", category: "landmark" },
    stops: [
      {
        queryText: "grocery",
        category: "grocery",
        plannedDurationMin,
        kind: "waypoint",
      },
    ],
    constraints: [
      {
        type: "arrival_deadline",
        strength: "must",
        valueText: "arrive by 4pm",
      },
    ],
    clarification: null,
    proposedToolCalls: [
      { name: "geocodePlace", arguments: { queryText: "downtown" } },
      { name: "geocodePlace", arguments: { queryText: "Signal Hill" } },
      { name: "geocodePlace", arguments: { queryText: "grocery" } },
      {
        name: "computeRoute",
        arguments: { queryTexts: ["downtown", "grocery", "Signal Hill"] },
      },
    ],
  });
}

function relativePlan(
  stops: TripPlan["stops"],
  valueText = "in 20 minutes",
): TripPlan {
  return parseTripPlan({
    objective: "fastest",
    origin: { queryText: "downtown", category: null },
    destination: { queryText: "Signal Hill", category: "landmark" },
    stops,
    constraints: [
      {
        type: "arrival_deadline",
        strength: "must",
        valueText,
      },
    ],
    clarification: null,
    proposedToolCalls: [
      { name: "geocodePlace", arguments: { queryText: "downtown" } },
      { name: "geocodePlace", arguments: { queryText: "Signal Hill" } },
      ...stops.map((stop) => ({
        name: "geocodePlace" as const,
        arguments: { queryText: stop.queryText },
      })),
      {
        name: "computeRoute",
        arguments: {
          queryTexts: [
            "downtown",
            ...stops.map((stop) => stop.queryText),
            "Signal Hill",
          ],
        },
      },
    ],
  });
}

function createMockModel(reply: unknown): ModelAdapter & {
  complete: ReturnType<typeof vi.fn<ModelAdapter["complete"]>>;
} {
  return {
    complete: vi.fn<ModelAdapter["complete"]>(async () =>
      typeof reply === "string" ? reply : JSON.stringify(reply),
    ),
  };
}

function createMockMapbox(route: Route = shortRoute): MapboxAdapter {
  return {
    geocodePlace: vi.fn(async (query: string) => {
      const key = query.trim().toLowerCase();
      if (key === "downtown") return [downtown];
      if (key === "signal hill") return [signalHill];
      if (key === "grocery") return [grocery];
      if (key === "gas") return [gas];
      if (key === "pharmacy") return [pharmacy];
      if (key === "coffee") return [coffee];
      return [];
    }),
    searchNearbyPlaces: vi.fn(async () => []),
    reverseGeocode: vi.fn(async () => ({
      municipality: "St. John's",
      regionName: "Newfoundland and Labrador",
      regionCode: "NL",
      regionCodeFull: "CA-NL",
      countryName: "Canada",
      countryCode: "CA",
    })),
    computeRoute: vi.fn(async () => route),
  };
}

describe("stop duration table", () => {
  it("returns the default 5 for prototype keys", () => {
    expect(estimateStopDurationMin("constructor")).toBe(5);
    expect(estimateStopDurationMin("__proto__")).toBe(5);
    expect(estimateStopDurationMin("toString")).toBe(5);
  });
});

describe("route explanation and visit-aware deadlines", () => {
  let prisma: typeof import("../server/src/db/prisma").prisma;
  let createApp: typeof CreateApp;
  let server: ReturnType<ReturnType<typeof CreateApp>["listen"]>;
  let baseUrl = "";
  let modelAdapter: ReturnType<typeof createMockModel>;
  let mapboxAdapter: MapboxAdapter;
  const createdSessionIds: string[] = [];

  beforeAll(async () => {
    loadLocalEnv();
    ({ prisma } = await import("../server/src/db/prisma"));
    ({ createApp } = await import("../server/src/app.ts"));

    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(DEPART_AT_3PM);

    modelAdapter = createMockModel(groceryPlan());
    mapboxAdapter = createMockMapbox(groceryRoute);

    const app = createApp({ modelAdapter, mapboxAdapter });
    server = app.listen(0);
    await new Promise<void>((resolveListening, reject) => {
      server.once("listening", () => resolveListening());
      server.once("error", reject);
    });

    const address = server.address();
    if (!address || typeof address === "string") {
      throw new Error("Expected the route-explanation test server to bind a TCP port");
    }

    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  afterEach(() => {
    vi.setSystemTime(DEPART_AT_3PM);
    vi.mocked(mapboxAdapter.computeRoute).mockImplementation(async () => groceryRoute);
    modelAdapter.complete.mockImplementation(async () =>
      JSON.stringify(groceryPlan()),
    );
  });

  afterAll(async () => {
    vi.useRealTimers();
    if (createdSessionIds.length > 0) {
      await prisma.evaluationEvent.deleteMany({
        where: { trip: { sessionId: { in: createdSessionIds } } },
      });
      await prisma.session.deleteMany({
        where: { id: { in: createdSessionIds } },
      });
    }
    await new Promise<void>((resolveClose, reject) => {
      server.close((error) => {
        if (error) {
          reject(error);
          return;
        }
        resolveClose();
      });
    });
    await prisma.$disconnect();
  });

  async function createSession(): Promise<string> {
    const created = await fetch(`${baseUrl}/api/session`, { method: "POST" });
    const sessionId = sessionIdFromSetCookie(created.headers.get("set-cookie"));
    createdSessionIds.push(sessionId);
    return sessionId;
  }

  async function postPlan(
    sessionId: string,
    tripRequest: string,
  ): Promise<{ status: number; body: Record<string, unknown> }> {
    const response = await fetch(`${baseUrl}/api/trips/plan`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: `session_id=${sessionId}`,
      },
      body: JSON.stringify({
        tripRequest,
        locationOn: false,
      }),
    });
    return {
      status: response.status,
      body: (await response.json()) as Record<string, unknown>,
    };
  }

  it("adds grocery visit time to the deadline check and ignores plannedDurationMin", async () => {
    vi.mocked(mapboxAdapter.computeRoute).mockImplementation(
      async () => fiftyMinuteRoute,
    );
    modelAdapter.complete.mockImplementation(async () =>
      JSON.stringify(groceryPlan(99)),
    );
    const sessionId = await createSession();
    const response = await postPlan(
      sessionId,
      "Drive from downtown to Signal Hill, stop at grocery, and be there by 4pm.",
    );

    expect(response.status).toBe(200);
    expect(response.body.visitMinutes).toBe(15);
    expect(response.body.constraints).toEqual([
      {
        type: "arrival_deadline",
        strength: "must",
        valueText: "arrive by 4pm",
        status: "not_met",
      },
    ]);
    expect(response.body.feasible).toBe(false);
  });

  it("marks a relative deadline met when drive plus visits fit the limit", async () => {
    modelAdapter.complete.mockImplementation(async () =>
      JSON.stringify(relativePlan([])),
    );
    vi.mocked(mapboxAdapter.computeRoute).mockImplementation(async () => shortRoute);
    const sessionId = await createSession();
    const response = await postPlan(
      sessionId,
      "Drive from downtown to Signal Hill, arrive in 20 minutes.",
    );

    expect(response.status).toBe(200);
    expect(response.body.constraints).toEqual([
      {
        type: "arrival_deadline",
        strength: "must",
        valueText: "in 20 minutes",
        status: "met",
      },
    ]);
    expect(response.body.feasible).toBe(true);
    const trip = await prisma.trip.findUniqueOrThrow({
      where: { id: response.body.tripId as string },
    });
    expect(trip.feasible).toBe(true);
  });

  it("marks a relative deadline not met when the total exceeds the limit", async () => {
    modelAdapter.complete.mockImplementation(async () =>
      JSON.stringify(relativePlan([])),
    );
    vi.mocked(mapboxAdapter.computeRoute).mockImplementation(async () => ({
      ...shortRoute,
      durationSeconds: 1500,
    }));
    const sessionId = await createSession();
    const response = await postPlan(
      sessionId,
      "Drive from downtown to Signal Hill, arrive in 20 minutes.",
    );

    expect(response.status).toBe(200);
    expect(response.body.constraints).toEqual([
      {
        type: "arrival_deadline",
        strength: "must",
        valueText: "in 20 minutes",
        status: "not_met",
      },
    ]);
    expect(response.body.feasible).toBe(false);
  });

  it("marks visit gas, pharmacy and coffee, arrive in 20 minutes as not_met and infeasible", async () => {
    modelAdapter.complete.mockImplementation(async () =>
      JSON.stringify(
        relativePlan(
          [
            {
              queryText: "gas",
              category: "gas",
              plannedDurationMin: null,
              kind: "waypoint",
            },
            {
              queryText: "pharmacy",
              category: "pharmacy",
              plannedDurationMin: null,
              kind: "waypoint",
            },
            {
              queryText: "coffee",
              category: "coffee",
              plannedDurationMin: null,
              kind: "waypoint",
            },
          ],
          "arrive in 20 minutes",
        ),
      ),
    );
    vi.mocked(mapboxAdapter.computeRoute).mockImplementation(
      async () => threeStopRoute,
    );
    const sessionId = await createSession();
    const response = await postPlan(
      sessionId,
      "visit gas, pharmacy and coffee, arrive in 20 minutes",
    );

    expect(response.status).toBe(200);
    expect(response.body.stops).toHaveLength(3);
    expect(response.body.visitMinutes).toBe(25);
    expect(response.body.constraints).toEqual([
      {
        type: "arrival_deadline",
        strength: "must",
        valueText: "arrive in 20 minutes",
        status: "not_met",
      },
    ]);
    expect(response.body.feasible).toBe(false);
    const trip = await prisma.trip.findUniqueOrThrow({
      where: { id: response.body.tripId as string },
    });
    expect(trip.feasible).toBe(false);
  });

  it("returns the template explanation and visitMinutes", async () => {
    const sessionId = await createSession();
    const response = await postPlan(
      sessionId,
      "Drive from downtown to Signal Hill, stop at grocery, and be there by 4pm.",
    );

    expect(response.status).toBe(200);
    expect(response.body.visitMinutes).toBe(15);
    expect(response.body.explanation).toBe(
      "Driving takes 3 min and stops add 15 min, 18 min in total. Arrival deadline (by 4 pm): met.",
    );
    expect(response.body.feasible).toBe(true);
  });

  it("still checks a clock deadline against drive plus visits", async () => {
    const sessionId = await createSession();
    const response = await postPlan(
      sessionId,
      "Drive from downtown to Signal Hill, stop at grocery, and be there by 4pm.",
    );

    expect(response.status).toBe(200);
    expect(response.body.constraints).toEqual([
      {
        type: "arrival_deadline",
        strength: "must",
        valueText: "arrive by 4pm",
        status: "met",
      },
    ]);
    expect(response.body.visitMinutes).toBe(15);
  });
});
