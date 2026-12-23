import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { MapboxAdapter, Place, Route } from "../server/src/maps/index.ts";
import type { ModelAdapter } from "../server/src/models/index.ts";
import type { createApp as CreateApp } from "../server/src/app.ts";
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

const shortRoute: Route = {
  distanceMeters: 1200,
  durationSeconds: 180,
  geometry: [
    { longitude: -52.71, latitude: 47.56 },
    { longitude: -52.6814, latitude: 47.5707 },
  ],
};

const longRoute: Route = {
  distanceMeters: 48000,
  durationSeconds: 7200,
  geometry: [
    { longitude: -52.71, latitude: 47.56 },
    { longitude: -52.6814, latitude: 47.5707 },
  ],
};

const CLEAR_REQUEST = "Drive from downtown to Signal Hill and be there by 4pm.";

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
    stops: [],
    constraints,
    clarification: null,
    proposedToolCalls: [
      { name: "geocodePlace", arguments: { queryText: "downtown" } },
      { name: "geocodePlace", arguments: { queryText: "Signal Hill" } },
      {
        name: "computeRoute",
        arguments: { queryTexts: ["downtown", "Signal Hill"] },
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
      if (query.trim().toLowerCase() === "downtown") return [downtown];
      if (query.trim().toLowerCase() === "signal hill") return [signalHill];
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

describe("check arrival deadlines on a saved plan", () => {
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

    modelAdapter = createMockModel(
      planWithConstraints([
        {
          type: "arrival_deadline",
          strength: "must",
          valueText: "arrive by 4pm",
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
      throw new Error("Expected the arrival-check test server to bind a TCP port");
    }

    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  afterEach(() => {
    vi.setSystemTime(DEPART_AT_3PM);
    vi.mocked(mapboxAdapter.computeRoute).mockImplementation(async () => shortRoute);
    modelAdapter.complete.mockImplementation(async () =>
      JSON.stringify(
        planWithConstraints([
          {
            type: "arrival_deadline",
            strength: "must",
            valueText: "arrive by 4pm",
          },
        ]),
      ),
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
  ): Promise<{ status: number; body: Record<string, unknown> }> {
    const response = await fetch(`${baseUrl}/api/trips/plan`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: `session_id=${sessionId}`,
      },
      body: JSON.stringify({
        tripRequest: CLEAR_REQUEST,
        locationOn: false,
      }),
    });
    return {
      status: response.status,
      body: (await response.json()) as Record<string, unknown>,
    };
  }

  async function savedConstraints(tripId: string) {
    const trip = await prisma.trip.findUniqueOrThrow({
      where: { id: tripId },
      include: { constraints: true },
    });
    return trip.constraints
      .map((constraint) => ({
        type: constraint.type,
        strength: constraint.strength,
        valueText: constraint.valueText,
        status: constraint.status,
      }))
      .sort((left, right) =>
        `${left.type}:${left.valueText}`.localeCompare(
          `${right.type}:${right.valueText}`,
        ),
      );
  }

  it("saves and returns met when the route arrives before the deadline", async () => {
    const sessionId = await createSession();
    const response = await postPlan(sessionId);

    expect(response.status).toBe(200);
    expect(response.body.status).toBe("planned");
    expect(response.body.constraints).toEqual([
      {
        type: "arrival_deadline",
        strength: "must",
        valueText: "arrive by 4pm",
        status: "met",
      },
    ]);
    expect(await savedConstraints(response.body.tripId as string)).toEqual([
      {
        type: "arrival_deadline",
        strength: "must",
        valueText: "arrive by 4pm",
        status: "met",
      },
    ]);
  });

  it("saves and returns not_met when the route arrives after the deadline", async () => {
    vi.mocked(mapboxAdapter.computeRoute).mockImplementation(async () => longRoute);
    const sessionId = await createSession();
    const response = await postPlan(sessionId);

    expect(response.status).toBe(200);
    expect(response.body.constraints).toEqual([
      {
        type: "arrival_deadline",
        strength: "must",
        valueText: "arrive by 4pm",
        status: "not_met",
      },
    ]);
    expect(await savedConstraints(response.body.tripId as string)).toEqual([
      {
        type: "arrival_deadline",
        strength: "must",
        valueText: "arrive by 4pm",
        status: "not_met",
      },
    ]);
  });

  it("leaves other constraint types not_verified", async () => {
    modelAdapter.complete.mockImplementation(async () =>
      JSON.stringify(
        planWithConstraints([
          {
            type: "arrival_deadline",
            strength: "must",
            valueText: "arrive by 4pm",
          },
          {
            type: "budget",
            strength: "prefer",
            valueText: "under 40 dollars",
          },
        ]),
      ),
    );
    const sessionId = await createSession();
    const response = await postPlan(sessionId);

    expect(response.status).toBe(200);
    expect(response.body.constraints).toEqual([
      {
        type: "arrival_deadline",
        strength: "must",
        valueText: "arrive by 4pm",
        status: "met",
      },
      {
        type: "budget",
        strength: "prefer",
        valueText: "under 40 dollars",
        status: "not_verified",
      },
    ]);
    expect(await savedConstraints(response.body.tripId as string)).toEqual([
      {
        type: "arrival_deadline",
        strength: "must",
        valueText: "arrive by 4pm",
        status: "met",
      },
      {
        type: "budget",
        strength: "prefer",
        valueText: "under 40 dollars",
        status: "not_verified",
      },
    ]);
  });

  it("stores not_verified when the deadline text cannot be parsed", async () => {
    modelAdapter.complete.mockImplementation(async () =>
      JSON.stringify(
        planWithConstraints([
          {
            type: "arrival_deadline",
            strength: "must",
            valueText: "sometime later",
          },
        ]),
      ),
    );
    const sessionId = await createSession();
    const response = await postPlan(sessionId);

    expect(response.status).toBe(200);
    expect(response.body.constraints).toEqual([
      {
        type: "arrival_deadline",
        strength: "must",
        valueText: "sometime later",
        status: "not_verified",
      },
    ]);
    expect(await savedConstraints(response.body.tripId as string)).toEqual([
      {
        type: "arrival_deadline",
        strength: "must",
        valueText: "sometime later",
        status: "not_verified",
      },
    ]);
  });

  it("ignores a model claim that a deadline is met and uses the checker", async () => {
    vi.mocked(mapboxAdapter.computeRoute).mockImplementation(async () => longRoute);
    const claimedPlan = {
      ...planWithConstraints([
        {
          type: "arrival_deadline",
          strength: "must",
          valueText: "arrive by 4pm",
        },
      ]),
      constraints: [
        {
          type: "arrival_deadline",
          strength: "must",
          valueText: "arrive by 4pm",
          status: "met",
        },
      ],
    };
    modelAdapter.complete.mockImplementation(async () =>
      JSON.stringify(claimedPlan),
    );
    const sessionId = await createSession();
    const rejected = await postPlan(sessionId);

    expect(rejected.status).toBe(502);
    expect(rejected.body).toEqual({
      error: "The planner returned a plan we could not use. Please try again.",
      code: "invalid_plan",
      retryable: true,
    });
    expect(await prisma.trip.count({ where: { sessionId } })).toBe(0);

    modelAdapter.complete.mockImplementation(async () =>
      JSON.stringify(
        planWithConstraints([
          {
            type: "arrival_deadline",
            strength: "must",
            valueText: "arrive by 4pm",
          },
        ]),
      ),
    );
    const accepted = await postPlan(sessionId);

    expect(accepted.status).toBe(200);
    expect(accepted.body.constraints).toEqual([
      {
        type: "arrival_deadline",
        strength: "must",
        valueText: "arrive by 4pm",
        status: "not_met",
      },
    ]);
    expect(await savedConstraints(accepted.body.tripId as string)).toEqual([
      {
        type: "arrival_deadline",
        strength: "must",
        valueText: "arrive by 4pm",
        status: "not_met",
      },
    ]);
  });

  it("returns an empty constraints list when the plan has none", async () => {
    modelAdapter.complete.mockImplementation(async () =>
      JSON.stringify(planWithConstraints([])),
    );
    const sessionId = await createSession();
    const response = await postPlan(sessionId);

    expect(response.status).toBe(200);
    expect(response.body.constraints).toEqual([]);
    expect(await savedConstraints(response.body.tripId as string)).toEqual([]);
  });
});
