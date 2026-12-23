import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { MapboxAdapter, Place, Route } from "../server/src/maps/index.ts";
import type { ModelAdapter } from "../server/src/models/index.ts";
import type { createApp as CreateApp } from "../server/src/app.ts";
import {
  buildAlternatives,
  type AlternativeConstraint,
  type AlternativeStop,
} from "../server/src/constraints/index.ts";
import {
  parseTripPlan,
  type TripPlan,
} from "../server/src/orchestrator/index.ts";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const DEPART_AT_3PM = new Date(2026, 11, 22, 15, 0, 0);
const DRIVE_SECONDS = 3000;
const GROCERY_VISIT_SECONDS = 15 * 60;
const TOTAL_SECONDS = DRIVE_SECONDS + GROCERY_VISIT_SECONDS;

const groceryStop: AlternativeStop = {
  queryText: "grocery",
  category: "grocery",
};

const fuelStop: AlternativeStop = {
  queryText: "fuel",
  category: "fuel",
};

function failedDeadline(
  valueText: string,
  extra: AlternativeConstraint[] = [],
): AlternativeConstraint[] {
  return [
    {
      type: "arrival_deadline",
      strength: "must",
      valueText,
      status: "not_met",
    },
    ...extra,
  ];
}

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

const fiftyMinuteRoute: Route = {
  distanceMeters: 40000,
  durationSeconds: DRIVE_SECONDS,
  geometry: [
    { longitude: -52.71, latitude: 47.56 },
    { longitude: -52.712, latitude: 47.561 },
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

function groceryPlan(): TripPlan {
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

function createMockModel(reply: unknown): ModelAdapter & {
  complete: ReturnType<typeof vi.fn<ModelAdapter["complete"]>>;
} {
  return {
    complete: vi.fn<ModelAdapter["complete"]>(async () =>
      typeof reply === "string" ? reply : JSON.stringify(reply),
    ),
  };
}

function createMockMapbox(route: Route = fiftyMinuteRoute): MapboxAdapter {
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
    computeRoute: vi.fn(async () => route),
  };
}

describe("deadline conflict alternatives", () => {
  it("returns exact labels for a late clock deadline", () => {
    expect(
      buildAlternatives({
        constraints: failedDeadline("arrive by 4pm"),
        departAt: DEPART_AT_3PM,
        totalSeconds: TOTAL_SECONDS,
        stops: [groceryStop],
      }),
    ).toEqual([
      { kind: "depart_earlier", label: "Leave 5 min earlier" },
      {
        kind: "drop_stop",
        label:
          "Drop grocery (saves about 15 min of visit time; drive time is not recalculated)",
      },
      { kind: "later_deadline", label: "Arrive by 4:05 pm instead" },
    ]);
  });

  it("returns depart-earlier and eligible drops for a relative deadline", () => {
    expect(
      buildAlternatives({
        constraints: failedDeadline("in 50 minutes"),
        departAt: DEPART_AT_3PM,
        totalSeconds: TOTAL_SECONDS,
        stops: [groceryStop],
      }),
    ).toEqual([
      { kind: "depart_earlier", label: "Leave 15 min earlier" },
      {
        kind: "drop_stop",
        label:
          "Drop grocery (saves about 15 min of visit time; drive time is not recalculated)",
      },
    ]);
  });

  it("offers a stop whose visit time covers the overrun and skips one that does not", () => {
    expect(
      buildAlternatives({
        constraints: failedDeadline("in 50 minutes"),
        departAt: DEPART_AT_3PM,
        totalSeconds: TOTAL_SECONDS,
        stops: [groceryStop, fuelStop],
      }),
    ).toEqual([
      { kind: "depart_earlier", label: "Leave 15 min earlier" },
      {
        kind: "drop_stop",
        label:
          "Drop grocery (saves about 15 min of visit time; drive time is not recalculated)",
      },
    ]);
  });

  it("hides drop options when a must stop_order constraint is present", () => {
    expect(
      buildAlternatives({
        constraints: failedDeadline("arrive by 4pm", [
          {
            type: "stop_order",
            strength: "must",
            valueText: "grocery first",
            status: "not_verified",
          },
        ]),
        departAt: DEPART_AT_3PM,
        totalSeconds: TOTAL_SECONDS,
        stops: [groceryStop],
      }),
    ).toEqual([
      { kind: "depart_earlier", label: "Leave 5 min earlier" },
      { kind: "later_deadline", label: "Arrive by 4:05 pm instead" },
    ]);
  });

  it("returns an empty list when the trip is feasible", () => {
    expect(
      buildAlternatives({
        constraints: [
          {
            type: "arrival_deadline",
            strength: "must",
            valueText: "arrive by 4pm",
            status: "met",
          },
        ],
        departAt: DEPART_AT_3PM,
        totalSeconds: 1800,
        stops: [groceryStop],
      }),
    ).toEqual([]);
  });

  it("returns an empty list for an unparseable deadline", () => {
    expect(
      buildAlternatives({
        constraints: failedDeadline("sometime later"),
        departAt: DEPART_AT_3PM,
        totalSeconds: TOTAL_SECONDS,
        stops: [groceryStop],
      }),
    ).toEqual([]);
  });
});

describe("plan route deadline alternatives", () => {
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
    mapboxAdapter = createMockMapbox(fiftyMinuteRoute);

    const app = createApp({ modelAdapter, mapboxAdapter });
    server = app.listen(0);
    await new Promise<void>((resolveListening, reject) => {
      server.once("listening", () => resolveListening());
      server.once("error", reject);
    });

    const address = server.address();
    if (!address || typeof address === "string") {
      throw new Error("Expected the alternatives test server to bind a TCP port");
    }

    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  afterEach(() => {
    vi.setSystemTime(DEPART_AT_3PM);
    vi.mocked(mapboxAdapter.computeRoute).mockImplementation(
      async () => fiftyMinuteRoute,
    );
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

  it("returns alternatives for a failed must clock deadline without an extra computeRoute call", async () => {
    vi.mocked(mapboxAdapter.computeRoute).mockClear();
    const created = await fetch(`${baseUrl}/api/session`, { method: "POST" });
    const sessionId = sessionIdFromSetCookie(created.headers.get("set-cookie"));
    createdSessionIds.push(sessionId);

    const response = await fetch(`${baseUrl}/api/trips/plan`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: `session_id=${sessionId}`,
      },
      body: JSON.stringify({
        tripRequest:
          "Drive from downtown to Signal Hill, stop at grocery, and be there by 4pm.",
        locationOn: false,
      }),
    });
    const body = (await response.json()) as Record<string, unknown>;

    expect(response.status).toBe(200);
    expect(body.feasible).toBe(false);
    expect(body.alternatives).toEqual([
      { kind: "depart_earlier", label: "Leave 5 min earlier" },
      {
        kind: "drop_stop",
        label:
          "Drop grocery (saves about 15 min of visit time; drive time is not recalculated)",
      },
      { kind: "later_deadline", label: "Arrive by 4:05 pm instead" },
    ]);
    expect(mapboxAdapter.computeRoute).toHaveBeenCalledTimes(1);
  });
});
