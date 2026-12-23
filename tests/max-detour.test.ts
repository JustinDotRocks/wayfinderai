import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { checkMaxDetour } from "../server/src/constraints/index.ts";
import type { MapboxAdapter, Place, Route } from "../server/src/maps/index.ts";
import type { ModelAdapter } from "../server/src/models/index.ts";
import type { createApp as CreateApp } from "../server/src/app.ts";
import {
  parseTripPlan,
  type TripPlan,
} from "../server/src/orchestrator/index.ts";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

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

const plannedRoute: Route = {
  distanceMeters: 2400,
  durationSeconds: 1800,
  geometry: [
    { longitude: -52.71, latitude: 47.56 },
    { longitude: -52.712, latitude: 47.561 },
    { longitude: -52.6814, latitude: 47.5707 },
  ],
};

const directRoute: Route = {
  distanceMeters: 1200,
  durationSeconds: 480,
  geometry: [
    { longitude: -52.71, latitude: 47.56 },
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

function planWithConstraints(
  constraints: TripPlan["constraints"],
): TripPlan {
  return parseTripPlan({
    objective: "fastest",
    origin: { queryText: "downtown", category: null },
    destination: { queryText: "Signal Hill", category: "landmark" },
    stops: [
      {
        queryText: "grocery",
        category: "grocery",
        plannedDurationMin: null,
        kind: "waypoint",
      },
    ],
    constraints,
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

function createMockModel(reply: unknown): ModelAdapter & {
  complete: ReturnType<typeof vi.fn<ModelAdapter["complete"]>>;
} {
  return {
    complete: vi.fn<ModelAdapter["complete"]>(async () =>
      typeof reply === "string" ? reply : JSON.stringify(reply),
    ),
  };
}

function createMockMapbox(): MapboxAdapter {
  return {
    geocodePlace: vi.fn(async (query: string) => {
      const key = query.trim().toLowerCase();
      if (key === "downtown") return [downtown];
      if (key === "signal hill") return [signalHill];
      if (key === "grocery") return [grocery];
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
    computeRoute: vi.fn(async (points) =>
      points.length === 2 ? directRoute : plannedRoute,
    ),
  };
}

describe("max detour checker", () => {
  it("returns met when the detour is within the limit", () => {
    expect(
      checkMaxDetour({ valueText: "at most 15 min", detourSeconds: 600 }),
    ).toBe("met");
  });

  it("returns not_met when the detour exceeds the limit", () => {
    expect(
      checkMaxDetour({ valueText: "at most 15 min", detourSeconds: 1320 }),
    ).toBe("not_met");
  });

  it("returns not_verified for an unparseable value", () => {
    expect(
      checkMaxDetour({ valueText: "a little extra", detourSeconds: 600 }),
    ).toBe("not_verified");
  });

  it("returns not_verified when the detour is null", () => {
    expect(
      checkMaxDetour({ valueText: "at most 15 min", detourSeconds: null }),
    ).toBe("not_verified");
  });
});

describe("max detour on a saved plan", () => {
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

    modelAdapter = createMockModel(
      planWithConstraints([
        {
          type: "max_detour",
          strength: "must",
          valueText: "at most 15 min",
        },
      ]),
    );
    mapboxAdapter = createMockMapbox();

    const app = createApp({ modelAdapter, mapboxAdapter });
    server = app.listen(0);
    await new Promise<void>((resolveListening, reject) => {
      server.once("listening", () => resolveListening());
      server.once("error", reject);
    });

    const address = server.address();
    if (!address || typeof address === "string") {
      throw new Error("Expected the max-detour test server to bind a TCP port");
    }

    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  afterEach(() => {
    vi.mocked(mapboxAdapter.computeRoute).mockImplementation(async (points) =>
      points.length === 2 ? directRoute : plannedRoute,
    );
    modelAdapter.complete.mockImplementation(async () =>
      JSON.stringify(
        planWithConstraints([
          {
            type: "max_detour",
            strength: "must",
            valueText: "at most 15 min",
          },
        ]),
      ),
    );
  });

  afterAll(async () => {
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
  ): Promise<{ status: number; body: Record<string, unknown> }> {
    const response = await fetch(`${baseUrl}/api/trips/plan`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: `session_id=${sessionId}`,
      },
      body: JSON.stringify({
        tripRequest:
          "Drive from downtown to Signal Hill, stop at grocery, detour at most 15 min.",
        locationOn: false,
      }),
    });
    return {
      status: response.status,
      body: (await response.json()) as Record<string, unknown>,
    };
  }

  it("calls computeRoute once extra with origin and destination when max_detour is present", async () => {
    vi.mocked(mapboxAdapter.computeRoute).mockClear();
    const sessionId = await createSession();
    const response = await postPlan(sessionId);

    expect(response.status).toBe(200);
    expect(mapboxAdapter.computeRoute).toHaveBeenCalledTimes(2);
    expect(vi.mocked(mapboxAdapter.computeRoute).mock.calls[1]?.[0]).toEqual([
      { longitude: downtown.longitude, latitude: downtown.latitude },
      { longitude: signalHill.longitude, latitude: signalHill.latitude },
    ]);
    expect(response.body.constraints).toEqual([
      {
        type: "max_detour",
        strength: "must",
        valueText: "at most 15 min",
        status: "not_met",
      },
    ]);
    expect(response.body.explanation).toContain(
      "Max detour (15 min): not met, the route adds 22 min over the direct route.",
    );
  });

  it("makes no extra computeRoute call when max_detour is absent", async () => {
    modelAdapter.complete.mockImplementation(async () =>
      JSON.stringify(planWithConstraints([])),
    );
    vi.mocked(mapboxAdapter.computeRoute).mockClear();
    const sessionId = await createSession();
    const response = await postPlan(sessionId);

    expect(response.status).toBe(200);
    expect(mapboxAdapter.computeRoute).toHaveBeenCalledTimes(1);
  });

  it("keeps the plan successful when the direct route throws", async () => {
    vi.mocked(mapboxAdapter.computeRoute).mockImplementation(async (points) => {
      if (points.length === 2) {
        throw new Error("direct route failed");
      }
      return plannedRoute;
    });
    const sessionId = await createSession();
    const response = await postPlan(sessionId);

    expect(response.status).toBe(200);
    expect(response.body.status).toBe("planned");
    expect(response.body.constraints).toEqual([
      {
        type: "max_detour",
        strength: "must",
        valueText: "at most 15 min",
        status: "not_verified",
      },
    ]);
    expect(String(response.body.explanation)).not.toContain("Max detour");
    const trip = await prisma.trip.findUniqueOrThrow({
      where: { id: response.body.tripId as string },
      include: { constraints: true },
    });
    expect(trip.constraints[0]?.status).toBe("not_verified");
  });

  it("does not store the direct route on the trip", async () => {
    const sessionId = await createSession();
    const response = await postPlan(sessionId);
    const trip = await prisma.trip.findUniqueOrThrow({
      where: { id: response.body.tripId as string },
      include: {
        stops: true,
        constraints: true,
        events: true,
        evaluationEvents: true,
      },
    });

    expect(response.status).toBe(200);
    expect(response.body.route).toEqual({
      geometry: plannedRoute.geometry,
      distanceMeters: plannedRoute.distanceMeters,
      durationSeconds: plannedRoute.durationSeconds,
    });
    expect(trip).not.toHaveProperty("route");
    expect(trip).not.toHaveProperty("geometry");
    expect(JSON.stringify(trip)).not.toContain("durationSeconds");
    expect(JSON.stringify(trip)).not.toContain("distanceMeters");
    expect(JSON.stringify(trip.events)).not.toContain(
      JSON.stringify(directRoute.geometry),
    );
  });
});
