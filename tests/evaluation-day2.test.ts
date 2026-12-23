import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  type GeographicArea,
  type MapboxAdapter,
  type Place,
  type Route,
} from "../server/src/maps/index.ts";
import type { ModelAdapter } from "../server/src/models/index.ts";
import type { createApp as CreateApp } from "../server/src/app.ts";
import {
  parseTripPlan,
  type TripPlan,
} from "../server/src/orchestrator/index.ts";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const coast = {
  regionName: "Coast Region",
  countryName: "Exampleland",
  countryCode: "EX",
};

const harborArea: GeographicArea = {
  municipality: "Harbor City",
  ...coast,
};

const gpsFix = { latitude: 20.1, longitude: 10.1 };

const downtown: Place = {
  name: "Downtown",
  longitude: 10.1,
  latitude: 20.1,
  featureType: "neighborhood",
  placeName: "Harbor City",
  ...coast,
};

const signalHill: Place = {
  name: "Signal Hill",
  longitude: 10.2,
  latitude: 20.2,
  featureType: "poi",
  placeName: "Harbor City",
  ...coast,
};

const fuelStop: Place = {
  name: "Harbor Fuel",
  longitude: 10.15,
  latitude: 20.15,
  featureType: "poi",
  placeName: "Harbor City",
  ...coast,
};

const coffeeStop: Place = {
  name: "Harbor Coffee",
  longitude: 10.18,
  latitude: 20.18,
  featureType: "poi",
  placeName: "Harbor City",
  ...coast,
};

const singleDestinationRoute: Route = {
  distanceMeters: 1200,
  durationSeconds: 180,
  geometry: [
    { longitude: gpsFix.longitude, latitude: gpsFix.latitude },
    { longitude: signalHill.longitude, latitude: signalHill.latitude },
  ],
};

const multiStopRoute: Route = {
  distanceMeters: 2400,
  durationSeconds: 360,
  geometry: [
    { longitude: downtown.longitude, latitude: downtown.latitude },
    { longitude: fuelStop.longitude, latitude: fuelStop.latitude },
    { longitude: coffeeStop.longitude, latitude: coffeeStop.latitude },
    { longitude: signalHill.longitude, latitude: signalHill.latitude },
  ],
};

function reverseKey(coordinates: { longitude: number; latitude: number }): string {
  return `${coordinates.longitude},${coordinates.latitude}`;
}

const reverseAreas = new Map<string, GeographicArea>([
  [reverseKey(gpsFix), harborArea],
  [reverseKey(downtown), harborArea],
  [reverseKey(signalHill), harborArea],
  [reverseKey(fuelStop), harborArea],
  [reverseKey(coffeeStop), harborArea],
]);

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

function case1Plan(): TripPlan {
  return parseTripPlan({
    objective: "fastest",
    origin: { queryText: "current location", category: null },
    destination: { queryText: "Signal Hill", category: "landmark" },
    stops: [],
    constraints: [],
    clarification: null,
    proposedToolCalls: [
      { name: "geocodePlace", arguments: { queryText: "Signal Hill" } },
      {
        name: "computeRoute",
        arguments: { queryTexts: ["current location", "Signal Hill"] },
      },
    ],
  });
}

function case2Plan(): TripPlan {
  return parseTripPlan({
    objective: "fastest",
    origin: { queryText: "downtown", category: null },
    destination: { queryText: "Signal Hill", category: "landmark" },
    stops: [
      {
        queryText: "fuel",
        category: "fuel",
        plannedDurationMin: null,
        kind: "waypoint",
      },
      {
        queryText: "coffee",
        category: "cafe",
        plannedDurationMin: null,
        kind: "waypoint",
      },
    ],
    constraints: [],
    clarification: null,
    proposedToolCalls: [
      { name: "geocodePlace", arguments: { queryText: "downtown" } },
      { name: "geocodePlace", arguments: { queryText: "Signal Hill" } },
      {
        name: "searchNearbyPlaces",
        arguments: { queryText: "fuel", nearQueryText: "downtown" },
      },
      {
        name: "searchNearbyPlaces",
        arguments: { queryText: "coffee", nearQueryText: "downtown" },
      },
      {
        name: "computeRoute",
        arguments: {
          queryTexts: ["downtown", "fuel", "coffee", "Signal Hill"],
        },
      },
    ],
  });
}

function case3Plan(): TripPlan {
  return parseTripPlan({
    objective: "fastest",
    origin: { queryText: "current location", category: null },
    destination: { queryText: "the mall", category: null },
    stops: [],
    constraints: [],
    clarification: {
      question: "Which mall should this trip use?",
      options: ["Harbor Mall", "I will type the mall name"],
    },
    proposedToolCalls: [],
  });
}

describe("Day 2 evaluation cases 1 to 3", () => {
  let prisma: typeof import("../server/src/db/prisma").prisma;
  let createApp: typeof CreateApp;
  let server: ReturnType<ReturnType<typeof CreateApp>["listen"]>;
  let baseUrl = "";
  let modelAdapter: ModelAdapter & {
    complete: ReturnType<typeof vi.fn<ModelAdapter["complete"]>>;
  };
  let mapboxAdapter: MapboxAdapter;
  const createdSessionIds: string[] = [];

  beforeAll(async () => {
    loadLocalEnv();
    ({ prisma } = await import("../server/src/db/prisma"));
    ({ createApp } = await import("../server/src/app.ts"));
    modelAdapter = {
      complete: vi.fn<ModelAdapter["complete"]>(async () =>
        JSON.stringify(case1Plan()),
      ),
    };
    mapboxAdapter = {
      geocodePlace: vi.fn(async () => []),
      searchNearbyPlaces: vi.fn(async () => []),
      reverseGeocode: vi.fn(async (coordinates) => {
        const area = reverseAreas.get(reverseKey(coordinates));
        if (!area) {
          throw new Error(`Unmapped reverse ${reverseKey(coordinates)}`);
        }
        return area;
      }),
      computeRoute: vi.fn(async () => singleDestinationRoute),
    };
    const app = createApp({ modelAdapter, mapboxAdapter });
    server = app.listen(0);
    await new Promise<void>((resolveListening, reject) => {
      server.once("listening", () => resolveListening());
      server.once("error", reject);
    });
    const address = server.address();
    if (!address || typeof address === "string") {
      throw new Error("Expected a TCP address");
    }
    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  beforeEach(() => {
    vi.mocked(mapboxAdapter.geocodePlace).mockReset();
    vi.mocked(mapboxAdapter.searchNearbyPlaces).mockReset();
    vi.mocked(mapboxAdapter.computeRoute).mockReset();
    vi.mocked(mapboxAdapter.reverseGeocode).mockReset();
    vi.mocked(mapboxAdapter.geocodePlace).mockImplementation(async () => []);
    vi.mocked(mapboxAdapter.searchNearbyPlaces).mockImplementation(async () => []);
    vi.mocked(mapboxAdapter.computeRoute).mockImplementation(
      async () => singleDestinationRoute,
    );
    vi.mocked(mapboxAdapter.reverseGeocode).mockImplementation(
      async (coordinates) => {
        const area = reverseAreas.get(reverseKey(coordinates));
        if (!area) {
          throw new Error(`Unmapped reverse ${reverseKey(coordinates)}`);
        }
        return area;
      },
    );
    modelAdapter.complete.mockReset();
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
    body: Record<string, unknown>,
  ): Promise<{ status: number; body: Record<string, unknown> }> {
    const response = await fetch(`${baseUrl}/api/trips/plan`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: `session_id=${sessionId}`,
      },
      body: JSON.stringify(body),
    });
    return {
      status: response.status,
      body: (await response.json()) as Record<string, unknown>,
    };
  }

  it("plans Case 1 as a single destination from current location", async () => {
    const plan = case1Plan();
    modelAdapter.complete.mockImplementation(async () => JSON.stringify(plan));
    vi.mocked(mapboxAdapter.geocodePlace).mockImplementation(async (query) => {
      if (query.trim().toLowerCase() === "signal hill") return [signalHill];
      return [];
    });
    const sessionId = await createSession();
    const result = await postPlan(sessionId, {
      tripRequest: "Take me to Signal Hill.",
      locationOn: true,
      currentLocation: gpsFix,
    });

    expect(result.status).toBe(200);
    expect(result.body.status).toBe("planned");
    expect(result.body.origin).toMatchObject({
      queryText: "current location",
      name: "Current location",
    });
    expect(result.body.destination).toMatchObject({
      queryText: "Signal Hill",
      name: "Signal Hill",
    });
    expect(result.body.stops).toEqual([]);
    expect(result.body).not.toHaveProperty("clarification");
    expect(result.body.route).toEqual(singleDestinationRoute);
    expect(plan.destination.queryText).toBe("Signal Hill");
    expect(JSON.stringify(plan)).not.toMatch(/latitude|longitude/);
    expect(mapboxAdapter.geocodePlace).toHaveBeenCalled();
    expect(
      vi.mocked(mapboxAdapter.geocodePlace).mock.calls.map((call) =>
        String(call[0] ?? "")
          .trim()
          .toLowerCase(),
      ),
    ).toContain("signal hill");
    expect(
      vi.mocked(mapboxAdapter.geocodePlace).mock.calls.map((call) =>
        String(call[0] ?? "")
          .trim()
          .toLowerCase(),
      ),
    ).not.toContain("current location");
  });

  it("plans Case 2 with fuel and coffee stops from mocked nearby search", async () => {
    const plan = case2Plan();
    modelAdapter.complete.mockImplementation(async () => JSON.stringify(plan));
    vi.mocked(mapboxAdapter.geocodePlace).mockImplementation(async (query) => {
      const key = query.trim().toLowerCase();
      if (key === "downtown") return [downtown];
      if (key === "signal hill") return [signalHill];
      return [];
    });
    vi.mocked(mapboxAdapter.searchNearbyPlaces).mockImplementation(
      async (input) => {
        const query = input.query.trim().toLowerCase();
        if (query === "fuel") return [fuelStop];
        if (query === "coffee") return [coffeeStop];
        return [];
      },
    );
    vi.mocked(mapboxAdapter.computeRoute).mockImplementation(
      async () => multiStopRoute,
    );
    const sessionId = await createSession();
    const result = await postPlan(sessionId, {
      tripRequest: "Drive from downtown to Signal Hill, stop for fuel and coffee.",
      locationOn: true,
      currentLocation: gpsFix,
    });

    expect(result.status).toBe(200);
    expect(result.body.status).toBe("planned");
    expect(result.body.origin).toMatchObject({
      queryText: "downtown",
      name: "Downtown",
    });
    expect(result.body.destination).toMatchObject({
      queryText: "Signal Hill",
      name: "Signal Hill",
    });
    expect(result.body.stops).toEqual([
      expect.objectContaining({
        queryText: "fuel",
        name: fuelStop.name,
        kind: "waypoint",
      }),
      expect.objectContaining({
        queryText: "coffee",
        name: coffeeStop.name,
        kind: "waypoint",
      }),
    ]);
    expect(result.body.route).toEqual(multiStopRoute);
    expect(plan.stops.map((stop) => stop.queryText)).toEqual(["fuel", "coffee"]);
    expect(JSON.stringify(plan)).not.toMatch(/latitude|longitude/);
    expect(mapboxAdapter.searchNearbyPlaces).toHaveBeenCalledWith(
      expect.objectContaining({ query: "fuel" }),
    );
    expect(mapboxAdapter.searchNearbyPlaces).toHaveBeenCalledWith(
      expect.objectContaining({ query: "coffee" }),
    );
    expect(mapboxAdapter.computeRoute).toHaveBeenCalled();
  });

  it("asks which mall for Case 3 and does not look up a guessed mall", async () => {
    const plan = case3Plan();
    modelAdapter.complete.mockImplementation(async () => JSON.stringify(plan));
    const sessionId = await createSession();
    const result = await postPlan(sessionId, {
      tripRequest: "Take me to the mall.",
      locationOn: true,
      currentLocation: gpsFix,
    });

    expect(result.status).toBe(200);
    expect(result.body).toEqual({
      status: "clarification",
      clarification: {
        question: "Which mall should this trip use?",
        options: ["Harbor Mall", "I will type the mall name"],
      },
    });
    expect(plan.destination.queryText).toBe("the mall");
    expect(plan.clarification?.question).toMatch(/mall/i);
    expect(result.body).not.toHaveProperty("destination");
    expect(JSON.stringify(result.body)).not.toMatch(/Avalon Mall|Village Mall/);
    expect(mapboxAdapter.geocodePlace).not.toHaveBeenCalled();
    expect(mapboxAdapter.searchNearbyPlaces).not.toHaveBeenCalled();
    expect(mapboxAdapter.computeRoute).not.toHaveBeenCalled();
  });
});
