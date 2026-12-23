import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  MapboxAdapterError,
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

const otherGrocery: Place = {
  name: "Other Grocery",
  longitude: -52.72,
  latitude: 47.55,
};

const hillPlace: Place = {
  name: "Hill O Beans",
  longitude: -52.7,
  latitude: 47.57,
};

const route: Route = {
  distanceMeters: 1200,
  durationSeconds: 180,
  geometry: [
    { longitude: -52.71, latitude: 47.56 },
    { longitude: -52.712, latitude: 47.561 },
    { longitude: -52.6814, latitude: 47.5707 },
  ],
};

const gpsFix = { latitude: 47.5615, longitude: -52.7126 };
const gpsProximity = {
  longitude: gpsFix.longitude,
  latitude: gpsFix.latitude,
};

const newfoundlandContext = {
  regionName: "Newfoundland and Labrador",
  regionCode: "NL",
  regionCodeFull: "CA-NL",
  countryName: "Canada",
  countryCode: "CA",
  placeName: "St. John's",
};

const downtownStJohnsNl: Place = {
  name: "St. John's",
  longitude: -52.7126,
  latitude: 47.5615,
  fullAddress: "St. John's, Newfoundland and Labrador, Canada",
  featureType: "place",
  ...newfoundlandContext,
};

const downtownNeighborhoodNl: Place = {
  name: "Downtown",
  longitude: -52.712,
  latitude: 47.561,
  featureType: "neighborhood",
  ...newfoundlandContext,
};

const downtownNamedCityNl: Place = {
  name: "Downtown St. John's",
  longitude: -52.711,
  latitude: 47.562,
  featureType: "neighborhood",
  ...newfoundlandContext,
};

const saintJohnsPlaceNy: Place = {
  name: "Saint Johns Place",
  longitude: -73.95,
  latitude: 40.67,
  fullAddress: "Saint Johns Place, New York, United States",
  regionName: "New York",
  regionCode: "NY",
  regionCodeFull: "US-NY",
  countryName: "United States",
  countryCode: "US",
};

const signalHillNl: Place = {
  name: "Signal Hill",
  longitude: -52.6814,
  latitude: 47.5707,
  fullAddress: "Signal Hill, St. John's, Newfoundland and Labrador, Canada",
  featureType: "poi",
  ...newfoundlandContext,
};

const signalHillCa: Place = {
  name: "Signal Hill",
  longitude: -118.167,
  latitude: 33.804,
  fullAddress: "Signal Hill, California, United States",
  regionName: "California",
  regionCode: "CA",
  regionCodeFull: "US-CA",
  countryName: "United States",
  countryCode: "US",
};

const downtownStJohnsMi: Place = {
  name: "Downtown",
  longitude: -84.55,
  latitude: 43.0,
  featureType: "neighborhood",
  regionName: "Michigan",
  regionCode: "MI",
  regionCodeFull: "US-MI",
  countryName: "United States",
  countryCode: "US",
  placeName: "St. Johns",
};

const manuelsRiverPoi: Place = {
  name: "Manuels River",
  longitude: -52.948,
  latitude: 47.527,
  featureType: "poi",
  regionName: "Newfoundland and Labrador",
  regionCode: "NL",
  regionCodeFull: "CA-NL",
  countryName: "Canada",
  countryCode: "CA",
  placeName: "Conception Bay South",
};

const manuelsRiverLinearPark: Place = {
  name: "Manuels River Linear Park",
  longitude: -52.946,
  latitude: 47.521,
  featureType: "poi",
  regionName: "Newfoundland and Labrador",
  regionCode: "NL",
  regionCodeFull: "CA-NL",
  countryName: "Canada",
  countryCode: "CA",
  placeName: "Conception Bay South",
};

const riversideAvenue: Place = {
  name: "Riverside Avenue",
  longitude: -66.06,
  latitude: 45.96,
  featureType: "street",
  regionName: "New Brunswick",
  countryName: "Canada",
  countryCode: "CA",
};

const saintJohnsStreet: Place = {
  name: "Saint Johns Street",
  longitude: -52.7,
  latitude: 47.55,
  featureType: "street",
  ...newfoundlandContext,
};

const stJohnsAirport: Place = {
  name: "St. John's Airport",
  longitude: -52.7519,
  latitude: 47.6186,
  featureType: "poi",
  ...newfoundlandContext,
};

const manuelsRiverRoute: Route = {
  distanceMeters: 21000,
  durationSeconds: 1500,
  geometry: [
    { longitude: manuelsRiverPoi.longitude, latitude: manuelsRiverPoi.latitude },
    {
      longitude: downtownNamedCityNl.longitude,
      latitude: downtownNamedCityNl.latitude,
    },
  ],
};

const newfoundlandArea: GeographicArea = {
  municipality: "St. John's",
  regionName: "Newfoundland and Labrador",
  regionCode: "NL",
  regionCodeFull: "CA-NL",
  countryName: "Canada",
  countryCode: "CA",
};

const conceptionBaySouthArea: GeographicArea = {
  municipality: "Conception Bay South",
  regionName: "Newfoundland and Labrador",
  regionCode: "NL",
  regionCodeFull: "CA-NL",
  countryName: "Canada",
  countryCode: "CA",
};

const torontoArea: GeographicArea = {
  municipality: "Toronto",
  regionName: "Ontario",
  regionCode: "ON",
  regionCodeFull: "CA-ON",
  countryName: "Canada",
  countryCode: "CA",
};

const niagaraFallsArea: GeographicArea = {
  municipality: "Niagara Falls",
  regionName: "Ontario",
  regionCode: "ON",
  regionCodeFull: "CA-ON",
  countryName: "Canada",
  countryCode: "CA",
};

const lakesideArea: GeographicArea = {
  municipality: "Lakeside",
  regionName: "Hill Region",
  countryName: "Exampleland",
};

const californiaArea: GeographicArea = {
  municipality: "Signal Hill",
  regionName: "California",
  regionCode: "CA",
  regionCodeFull: "US-CA",
  countryName: "United States",
  countryCode: "US",
};

const maineArea: GeographicArea = {
  municipality: "South Portland",
  regionName: "Maine",
  regionCode: "ME",
  regionCodeFull: "US-ME",
  countryName: "United States",
  countryCode: "US",
};

const newYorkArea: GeographicArea = {
  municipality: "New York",
  regionName: "New York",
  regionCode: "NY",
  regionCodeFull: "US-NY",
  countryName: "United States",
  countryCode: "US",
};

const michiganArea: GeographicArea = {
  municipality: "St. Johns",
  regionName: "Michigan",
  regionCode: "MI",
  regionCodeFull: "US-MI",
  countryName: "United States",
  countryCode: "US",
};

const newBrunswickArea: GeographicArea = {
  regionName: "New Brunswick",
  countryName: "Canada",
  countryCode: "CA",
};

function reverseCoordinateKey(coordinates: {
  longitude: number;
  latitude: number;
}): string {
  return `${coordinates.longitude},${coordinates.latitude}`;
}

const reverseAreasByCoordinate = new Map<string, GeographicArea>([
  [reverseCoordinateKey(gpsFix), newfoundlandArea],
  [reverseCoordinateKey(downtown), newfoundlandArea],
  [reverseCoordinateKey(signalHill), newfoundlandArea],
  [reverseCoordinateKey(grocery), newfoundlandArea],
  [reverseCoordinateKey(otherGrocery), newfoundlandArea],
  [reverseCoordinateKey(hillPlace), newfoundlandArea],
  [reverseCoordinateKey(downtownStJohnsNl), newfoundlandArea],
  [reverseCoordinateKey(downtownNeighborhoodNl), newfoundlandArea],
  [reverseCoordinateKey(downtownNamedCityNl), newfoundlandArea],
  [reverseCoordinateKey(signalHillNl), newfoundlandArea],
  [reverseCoordinateKey(saintJohnsStreet), newfoundlandArea],
  [reverseCoordinateKey(stJohnsAirport), newfoundlandArea],
  [reverseCoordinateKey({ longitude: -52.7081, latitude: 47.5615 }), newfoundlandArea],
  [reverseCoordinateKey({ longitude: -52.708, latitude: 47.568 }), newfoundlandArea],
  [reverseCoordinateKey({ longitude: -52.71, latitude: 47.567 }), newfoundlandArea],
  [reverseCoordinateKey({ longitude: -52.7, latitude: 47.56 }), newfoundlandArea],
  [reverseCoordinateKey({ longitude: -52.7, latitude: 47.58 }), newfoundlandArea],
  [reverseCoordinateKey(manuelsRiverPoi), conceptionBaySouthArea],
  [reverseCoordinateKey(manuelsRiverLinearPark), conceptionBaySouthArea],
  [reverseCoordinateKey(signalHillCa), californiaArea],
  [reverseCoordinateKey(downtownStJohnsMi), michiganArea],
  [reverseCoordinateKey(riversideAvenue), newBrunswickArea],
  [reverseCoordinateKey(saintJohnsPlaceNy), newYorkArea],
  [reverseCoordinateKey({ longitude: -70.29, latitude: 43.64 }), maineArea],
  [reverseCoordinateKey({ longitude: -73.99, latitude: 40.71 }), newYorkArea],
  [reverseCoordinateKey({ longitude: -79.38, latitude: 43.65 }), torontoArea],
  [reverseCoordinateKey({ longitude: -79.381, latitude: 43.651 }), torontoArea],
  [reverseCoordinateKey({ longitude: -79.39, latitude: 43.66 }), torontoArea],
  [reverseCoordinateKey({ longitude: -79.387, latitude: 43.643 }), torontoArea],
  [reverseCoordinateKey({ longitude: -79.08, latitude: 43.08 }), niagaraFallsArea],
  [reverseCoordinateKey({ longitude: 30.1, latitude: 40.2 }), lakesideArea],
  [reverseCoordinateKey({ longitude: 30.11, latitude: 40.21 }), lakesideArea],
  [reverseCoordinateKey({ longitude: 30.12, latitude: 40.22 }), lakesideArea],
  [reverseCoordinateKey({ longitude: 30.13, latitude: 40.23 }), lakesideArea],
  [reverseCoordinateKey({ longitude: 30.14, latitude: 40.24 }), lakesideArea],
]);

async function reverseGeocodeForPlanTests(coordinates: {
  longitude: number;
  latitude: number;
}): Promise<GeographicArea> {
  const area = reverseAreasByCoordinate.get(reverseCoordinateKey(coordinates));
  if (!area) {
    throw new Error(
      `Unmapped reverse coordinate ${reverseCoordinateKey(coordinates)}`,
    );
  }
  return area;
}

function reverseFailure(): MapboxAdapterError {
  return new MapboxAdapterError("mapbox_error", "Mapbox request failed");
}

function geocodeFirstArgs(adapter: MapboxAdapter): string[] {
  return vi.mocked(adapter.geocodePlace).mock.calls.map((call) =>
    String(call[0] ?? "")
      .trim()
      .toLowerCase(),
  );
}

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

function completePlan(): TripPlan {
  return parseTripPlan({
    objective: "fastest",
    origin: { queryText: "downtown", category: null },
    destination: { queryText: "Signal Hill", category: "landmark" },
    stops: [
      {
        queryText: "a grocery store near Harbourview Hotel",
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
      {
        name: "searchNearbyPlaces",
        arguments: {
          queryText: "a grocery store",
          nearQueryText: "Harbourview Hotel",
        },
      },
      {
        name: "computeRoute",
        arguments: {
          queryTexts: [
            "downtown",
            "a grocery store near Harbourview Hotel",
            "Signal Hill",
          ],
        },
      },
    ],
  });
}

function currentLocationPlan(): TripPlan {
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
        arguments: {
          queryTexts: ["current location", "Signal Hill"],
        },
      },
    ],
  });
}

function hillNearbyPlan(): TripPlan {
  return parseTripPlan({
    objective: "fastest",
    origin: { queryText: "downtown", category: null },
    destination: { queryText: "Signal Hill", category: "landmark" },
    stops: [],
    constraints: [],
    clarification: null,
    proposedToolCalls: [
      { name: "geocodePlace", arguments: { queryText: "downtown" } },
      {
        name: "searchNearbyPlaces",
        arguments: {
          queryText: "Hill",
          nearQueryText: "downtown",
        },
      },
      {
        name: "computeRoute",
        arguments: {
          queryTexts: ["downtown", "Signal Hill"],
        },
      },
    ],
  });
}

function clarificationPlan(): TripPlan {
  return parseTripPlan({
    objective: "fastest",
    origin: { queryText: "current location", category: null },
    destination: { queryText: "Signal Hill", category: "landmark" },
    stops: [
      {
        queryText: "the museum",
        category: "museum",
        plannedDurationMin: null,
        kind: "waypoint",
      },
    ],
    constraints: [],
    clarification: {
      question: "Which museum should this stop use?",
      options: ["A museum near Signal Hill", "I will type the museum name"],
    },
    proposedToolCalls: [],
  });
}

function createMockModel(reply: TripPlan): ModelAdapter & {
  complete: ReturnType<typeof vi.fn<ModelAdapter["complete"]>>;
} {
  return {
    complete: vi.fn<ModelAdapter["complete"]>(async () => JSON.stringify(reply)),
  };
}

function createMockMapbox(): MapboxAdapter {
  return {
    geocodePlace: vi.fn(async (query: string) => {
      if (query.trim().toLowerCase() === "downtown") return [downtown];
      if (query.trim().toLowerCase() === "signal hill") return [signalHill];
      if (query.trim().toLowerCase() === "harbourview hotel") {
        return [
          {
            name: "Harbourview Hotel",
            longitude: -52.7081,
            latitude: 47.5615,
          },
        ];
      }
      if (query.trim().toLowerCase() === "a grocery store near harbourview hotel") {
        return [grocery];
      }
      return [];
    }),
    searchNearbyPlaces: vi.fn(async () => [grocery]),
    reverseGeocode: vi.fn(reverseGeocodeForPlanTests),
    computeRoute: vi.fn(async () => route),
  };
}

describe("POST /api/trips/plan", () => {
  let prisma: typeof import("../server/src/db/prisma").prisma;
  let createApp: typeof CreateApp;
  let server: ReturnType<ReturnType<typeof CreateApp>["listen"]>;
  let baseUrl = "";
  let modelAdapter: ReturnType<typeof createMockModel>;
  let mapboxAdapter: MapboxAdapter;
  const createdSessionIds: string[] = [];
  const createdEvaluationIds: string[] = [];
  let restoreEvaluationCreate: (() => void) | undefined;

  beforeAll(async () => {
    loadLocalEnv();
    ({ prisma } = await import("../server/src/db/prisma"));
    ({ createApp } = await import("../server/src/app.ts"));

    const originalCreate = prisma.evaluationEvent.create.bind(
      prisma.evaluationEvent,
    );
    const createSpy = vi
      .spyOn(prisma.evaluationEvent, "create")
      .mockImplementation(async (args) => {
        const row = await originalCreate(args);
        createdEvaluationIds.push(row.id);
        return row;
      });
    restoreEvaluationCreate = () => {
      createSpy.mockRestore();
    };

    modelAdapter = createMockModel(completePlan());
    mapboxAdapter = createMockMapbox();

    const app = createApp({ modelAdapter, mapboxAdapter });
    server = app.listen(0);
    await new Promise<void>((resolveListening, reject) => {
      server.once("listening", () => resolveListening());
      server.once("error", reject);
    });

    const address = server.address();
    if (!address || typeof address === "string") {
      throw new Error("Expected the plan test server to bind a TCP port");
    }

    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  beforeEach(() => {
    const fresh = createMockMapbox();
    vi.mocked(mapboxAdapter.geocodePlace).mockReset();
    vi.mocked(mapboxAdapter.searchNearbyPlaces).mockReset();
    vi.mocked(mapboxAdapter.computeRoute).mockReset();
    vi.mocked(mapboxAdapter.reverseGeocode).mockReset();
    vi.mocked(mapboxAdapter.geocodePlace).mockImplementation(fresh.geocodePlace);
    vi.mocked(mapboxAdapter.searchNearbyPlaces).mockImplementation(
      fresh.searchNearbyPlaces,
    );
    vi.mocked(mapboxAdapter.computeRoute).mockImplementation(fresh.computeRoute);
    vi.mocked(mapboxAdapter.reverseGeocode).mockImplementation(
      fresh.reverseGeocode,
    );
  });

  afterAll(async () => {
    restoreEvaluationCreate?.();
    if (createdEvaluationIds.length > 0) {
      await prisma.evaluationEvent.deleteMany({
        where: { id: { in: createdEvaluationIds } },
      });
    }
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

  async function sessionHistory(sessionId: string) {
    return prisma.trip.findMany({
      where: { sessionId },
      include: {
        stops: true,
        constraints: true,
        clarifications: true,
        events: true,
        evaluationEvents: true,
      },
    });
  }

  it("returns a routed draft for a mocked clear request", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 11, 22, 15, 0, 0));
    try {
      modelAdapter.complete.mockImplementation(async () =>
        JSON.stringify(completePlan()),
      );
      const sessionId = await createSession();

      const response = await fetch(`${baseUrl}/api/trips/plan`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: `session_id=${sessionId}`,
        },
        body: JSON.stringify({
          tripRequest:
            "Drive from downtown to Signal Hill, stop at a grocery store near Harbourview Hotel, and be there by 4pm.",
          startingAddress: "Harbourview Hotel",
          locationOn: true,
          currentLocation: gpsFix,
        }),
      });
      const body: unknown = await response.json();

      expect(response.status).toBe(200);
      expect(body).toEqual({
        status: "planned",
        objective: "fastest",
        origin: {
          queryText: "downtown",
          name: "Downtown",
          longitude: downtown.longitude,
          latitude: downtown.latitude,
        },
        destination: {
          queryText: "Signal Hill",
          name: "Signal Hill",
          longitude: signalHill.longitude,
          latitude: signalHill.latitude,
        },
        stops: [
          {
            queryText: "a grocery store near Harbourview Hotel",
            name: "Grocery",
            longitude: grocery.longitude,
            latitude: grocery.latitude,
            kind: "waypoint",
          },
        ],
        route: {
          geometry: route.geometry,
          distanceMeters: 1200,
          durationSeconds: 180,
        },
        tripId: expect.stringMatching(UUID_PATTERN),
        constraints: [
          {
            type: "arrival_deadline",
            strength: "must",
            valueText: "arrive by 4pm",
            status: "met",
          },
        ],
        feasible: true,
        explanation:
          "Driving takes 3 min and stops add 15 min, 18 min in total. Arrival deadline (by 4 pm): met.",
        visitMinutes: 15,
        alternatives: [],
      });
      expect(JSON.stringify(body)).not.toMatch(
        /OPENAI_API_KEY|MAPBOX_TOKEN|test-openai-key|test-mapbox-token/,
      );
      const history = await sessionHistory(sessionId);
      expect(history).toHaveLength(1);
      expect(history[0]?.id).toBe((body as { tripId: string }).tripId);
      expect(history[0]?.constraints).toEqual([
        expect.objectContaining({
          type: "arrival_deadline",
          strength: "must",
          valueText: "arrive by 4pm",
          status: "met",
        }),
      ]);

      const stopColumns = await prisma.$queryRaw<Array<{ column_name: string }>>`
        SELECT column_name
        FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'stops'
      `;
      expect(
        stopColumns.some((column) =>
          /lat|lng|lon|latitude|longitude|coordinate|geom/i.test(
            column.column_name,
          ),
        ),
      ).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it("returns clarification and runs no tools for an ambiguous request", async () => {
    modelAdapter.complete.mockImplementation(async () =>
      JSON.stringify(clarificationPlan()),
    );
    vi.mocked(mapboxAdapter.geocodePlace).mockClear();
    vi.mocked(mapboxAdapter.searchNearbyPlaces).mockClear();
    vi.mocked(mapboxAdapter.computeRoute).mockClear();
    const sessionId = await createSession();

    const response = await fetch(`${baseUrl}/api/trips/plan`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: `session_id=${sessionId}`,
      },
      body: JSON.stringify({
        tripRequest: "Take me to Signal Hill, and stop at the museum.",
        locationOn: true,
        currentLocation: gpsFix,
      }),
    });
    const body = (await response.json()) as Record<string, unknown>;

    expect(response.status).toBe(200);
    expect(body).toEqual({
      status: "clarification",
      clarification: {
        question: "Which museum should this stop use?",
        options: ["A museum near Signal Hill", "I will type the museum name"],
      },
    });
    expect(body).not.toHaveProperty("origin");
    expect(body).not.toHaveProperty("destination");
    expect(body).not.toHaveProperty("stops");
    expect(body).not.toHaveProperty("route");
    expect(body).not.toHaveProperty("tripId");
    expect(mapboxAdapter.geocodePlace).not.toHaveBeenCalled();
    expect(mapboxAdapter.searchNearbyPlaces).not.toHaveBeenCalled();
    expect(mapboxAdapter.computeRoute).not.toHaveBeenCalled();
  });

  it("rejects a missing session without calling the model", async () => {
    modelAdapter.complete.mockClear();
    vi.mocked(mapboxAdapter.geocodePlace).mockClear();

    const response = await fetch(`${baseUrl}/api/trips/plan`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        tripRequest: "Drive from downtown to Signal Hill",
        locationOn: false,
      }),
    });
    const body: unknown = await response.json();

    expect(response.status).toBe(401);
    expect(body).toEqual({ error: "Session required" });
    expect(modelAdapter.complete).not.toHaveBeenCalled();
    expect(mapboxAdapter.geocodePlace).not.toHaveBeenCalled();
  });

  it("sends request text, starting address, and location state without coordinates", async () => {
    modelAdapter.complete.mockImplementation(async () =>
      JSON.stringify(completePlan()),
    );
    const sessionId = await createSession();

    const response = await fetch(`${baseUrl}/api/trips/plan`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: `session_id=${sessionId}`,
      },
      body: JSON.stringify({
        tripRequest: "Drive from downtown to Signal Hill",
        startingAddress: "Harbourview Hotel",
        locationOn: true,
        currentLocation: gpsFix,
      }),
    });

    expect(response.status).toBe(200);
    expect(modelAdapter.complete).toHaveBeenCalled();
    const input = modelAdapter.complete.mock.calls.at(-1)?.[0] as Record<
      string,
      unknown
    >;
    expect(input).toEqual({
      tripRequest: "Drive from downtown to Signal Hill",
      startingAddress: "Harbourview Hotel",
      locationOn: true,
    });
    expect(input).not.toHaveProperty("latitude");
    expect(input).not.toHaveProperty("longitude");
    expect(input).not.toHaveProperty("currentLocation");
    expect(JSON.stringify(input)).not.toMatch(/latitude|longitude/i);
  });

  it("rejects an invalid body without calling the model", async () => {
    modelAdapter.complete.mockClear();
    const sessionId = await createSession();

    const response = await fetch(`${baseUrl}/api/trips/plan`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: `session_id=${sessionId}`,
      },
      body: JSON.stringify({
        tripRequest: "Drive from downtown to Signal Hill",
        locationOn: false,
        extra: true,
      }),
    });
    const body: unknown = await response.json();

    expect(response.status).toBe(400);
    expect(body).toEqual({ error: "Invalid plan request" });
    expect(modelAdapter.complete).not.toHaveBeenCalled();
  });

  it("does not resolve Signal Hill from a nearby Hill search", async () => {
    modelAdapter.complete.mockImplementation(async () =>
      JSON.stringify(hillNearbyPlan()),
    );
    vi.mocked(mapboxAdapter.geocodePlace).mockImplementation(async (query) => {
      if (query.trim().toLowerCase() === "downtown") return [downtown];
      return [];
    });
    vi.mocked(mapboxAdapter.searchNearbyPlaces).mockImplementation(async () => [
      hillPlace,
    ]);
    const sessionId = await createSession();

    const response = await fetch(`${baseUrl}/api/trips/plan`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: `session_id=${sessionId}`,
      },
      body: JSON.stringify({
        tripRequest: "Drive from downtown to Signal Hill",
        locationOn: false,
      }),
    });
    const body = (await response.json()) as Record<string, unknown>;

    expect(response.status).toBe(502);
    expect(body).toEqual({
      error: "Plan request failed",
      code: "plan_failed",
      retryable: false,
    });
    expect(body).not.toHaveProperty("destination");
    expect(JSON.stringify(body)).not.toContain("Hill O Beans");
  });

  it("routes the grocery stop from the nearby result when geocoding the stop text fails", async () => {
    modelAdapter.complete.mockImplementation(async () =>
      JSON.stringify(completePlan()),
    );
    vi.mocked(mapboxAdapter.geocodePlace).mockImplementation(async (query) => {
      const key = query.trim().toLowerCase();
      if (key === "downtown") return [downtown];
      if (key === "signal hill") return [signalHill];
      if (key === "harbourview hotel") {
        return [
          {
            name: "Harbourview Hotel",
            longitude: -52.7081,
            latitude: 47.5615,
          },
        ];
      }
      return [];
    });
    vi.mocked(mapboxAdapter.searchNearbyPlaces).mockImplementation(async () => [
      grocery,
    ]);
    vi.mocked(mapboxAdapter.computeRoute).mockClear();
    const sessionId = await createSession();

    const response = await fetch(`${baseUrl}/api/trips/plan`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: `session_id=${sessionId}`,
      },
      body: JSON.stringify({
        tripRequest:
          "Drive from downtown to Signal Hill, stop at a grocery store near Harbourview Hotel.",
        locationOn: false,
      }),
    });
    const body = (await response.json()) as {
      stops: Array<{ name: string; longitude: number; latitude: number }>;
    };

    expect(response.status).toBe(200);
    expect(body.stops).toEqual([
      {
        queryText: "a grocery store near Harbourview Hotel",
        name: grocery.name,
        longitude: grocery.longitude,
        latitude: grocery.latitude,
        kind: "waypoint",
      },
    ]);
    expect(mapboxAdapter.computeRoute).toHaveBeenCalledWith([
      { longitude: downtown.longitude, latitude: downtown.latitude },
      { longitude: grocery.longitude, latitude: grocery.latitude },
      { longitude: signalHill.longitude, latitude: signalHill.latitude },
    ]);
    expect(geocodeFirstArgs(mapboxAdapter)).not.toContain(
      "a grocery store near harbourview hotel",
    );
  });

  it("keeps the nearby grocery when geocoding the stop text returns a different place", async () => {
    modelAdapter.complete.mockImplementation(async () =>
      JSON.stringify(completePlan()),
    );
    vi.mocked(mapboxAdapter.geocodePlace).mockImplementation(async (query) => {
      const key = query.trim().toLowerCase();
      if (key === "downtown") return [downtown];
      if (key === "signal hill") return [signalHill];
      if (key === "harbourview hotel") {
        return [
          {
            name: "Harbourview Hotel",
            longitude: -52.7081,
            latitude: 47.5615,
          },
        ];
      }
      if (key === "a grocery store near harbourview hotel") {
        return [otherGrocery];
      }
      return [];
    });
    vi.mocked(mapboxAdapter.searchNearbyPlaces).mockImplementation(async () => [
      grocery,
    ]);
    vi.mocked(mapboxAdapter.computeRoute).mockClear();
    const sessionId = await createSession();

    const response = await fetch(`${baseUrl}/api/trips/plan`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: `session_id=${sessionId}`,
      },
      body: JSON.stringify({
        tripRequest:
          "Drive from downtown to Signal Hill, stop at a grocery store near Harbourview Hotel.",
        locationOn: false,
      }),
    });
    const body = (await response.json()) as {
      stops: Array<{ name: string; longitude: number; latitude: number }>;
    };

    expect(response.status).toBe(200);
    expect(body.stops[0]).toMatchObject({
      name: grocery.name,
      longitude: grocery.longitude,
      latitude: grocery.latitude,
    });
    expect(body.stops[0]?.name).not.toBe(otherGrocery.name);
    expect(mapboxAdapter.computeRoute).toHaveBeenCalledWith([
      { longitude: downtown.longitude, latitude: downtown.latitude },
      { longitude: grocery.longitude, latitude: grocery.latitude },
      { longitude: signalHill.longitude, latitude: signalHill.latitude },
    ]);
  });

  it("uses the granted GPS fix for a current location origin", async () => {
    modelAdapter.complete.mockImplementation(async () =>
      JSON.stringify(currentLocationPlan()),
    );
    vi.mocked(mapboxAdapter.geocodePlace).mockImplementation(async (query) => {
      if (query.trim().toLowerCase() === "signal hill") return [signalHill];
      return [];
    });
    vi.mocked(mapboxAdapter.computeRoute).mockClear();
    vi.mocked(mapboxAdapter.geocodePlace).mockClear();
    const sessionId = await createSession();

    const response = await fetch(`${baseUrl}/api/trips/plan`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: `session_id=${sessionId}`,
      },
      body: JSON.stringify({
        tripRequest: "Drive from current location to Signal Hill",
        locationOn: true,
        currentLocation: gpsFix,
      }),
    });
    const body = (await response.json()) as {
      origin: {
        queryText: string;
        name: string;
        longitude: number;
        latitude: number;
      };
    };

    expect(response.status).toBe(200);
    expect(body.origin).toEqual({
      queryText: "current location",
      name: "Current location",
      longitude: gpsFix.longitude,
      latitude: gpsFix.latitude,
    });
    expect(geocodeFirstArgs(mapboxAdapter)).not.toContain("current location");
    expect(mapboxAdapter.computeRoute).toHaveBeenCalledWith([
      { longitude: gpsFix.longitude, latitude: gpsFix.latitude },
      { longitude: signalHill.longitude, latitude: signalHill.latitude },
    ]);
  });

  it("sends GPS proximity for location on and ignores starting address for lookup bias", async () => {
    modelAdapter.complete.mockImplementation(async () =>
      JSON.stringify(completePlan()),
    );
    const sessionId = await createSession();

    const response = await fetch(`${baseUrl}/api/trips/plan`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: `session_id=${sessionId}`,
      },
      body: JSON.stringify({
        tripRequest: "Drive from downtown to Signal Hill",
        startingAddress: "Harbourview Hotel",
        locationOn: true,
        currentLocation: gpsFix,
      }),
    });

    expect(response.status).toBe(200);
    expect(vi.mocked(mapboxAdapter.geocodePlace).mock.calls.length).toBeGreaterThan(
      0,
    );
    expect(vi.mocked(mapboxAdapter.geocodePlace).mock.calls[0]?.[1]).toEqual(
      gpsProximity,
    );
    expect(geocodeFirstArgs(mapboxAdapter)[0]).not.toBe("harbourview hotel");
  });

  it("reuses a location-on named lookup for a later nearQueryText or repeated geocode", async () => {
    const reusePlan = parseTripPlan({
      objective: "fastest",
      origin: { queryText: "downtown", category: null },
      destination: { queryText: "Signal Hill", category: "landmark" },
      stops: [],
      constraints: [],
      clarification: null,
      proposedToolCalls: [
        { name: "geocodePlace", arguments: { queryText: "Signal Hill" } },
        {
          name: "searchNearbyPlaces",
          arguments: {
            queryText: "museum",
            nearQueryText: "Signal Hill",
          },
        },
        { name: "geocodePlace", arguments: { queryText: "signal hill" } },
        { name: "geocodePlace", arguments: { queryText: "downtown" } },
        {
          name: "computeRoute",
          arguments: { queryTexts: ["downtown", "Signal Hill"] },
        },
      ],
    });
    modelAdapter.complete.mockImplementation(async () =>
      JSON.stringify(reusePlan),
    );
    const sessionId = await createSession();

    const response = await fetch(`${baseUrl}/api/trips/plan`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: `session_id=${sessionId}`,
      },
      body: JSON.stringify({
        tripRequest: "Drive from downtown to Signal Hill",
        locationOn: true,
        currentLocation: gpsFix,
      }),
    });

    expect(response.status).toBe(200);
    expect(
      geocodeFirstArgs(mapboxAdapter).filter((query) => query === "signal hill"),
    ).toHaveLength(1);
  });

  it("seeds a location-off lookup through registry geocodePlace before later proximity lookups", async () => {
    const omittedSeedPlan = parseTripPlan({
      objective: "fastest",
      origin: { queryText: "downtown", category: null },
      destination: { queryText: "Signal Hill", category: "landmark" },
      stops: [],
      constraints: [],
      clarification: null,
      proposedToolCalls: [
        {
          name: "searchNearbyPlaces",
          arguments: {
            queryText: "museum",
            nearQueryText: "downtown",
          },
        },
        { name: "geocodePlace", arguments: { queryText: "Signal Hill" } },
        {
          name: "computeRoute",
          arguments: { queryTexts: ["downtown", "Signal Hill"] },
        },
      ],
    });
    modelAdapter.complete.mockImplementation(async () =>
      JSON.stringify(omittedSeedPlan),
    );
    const sessionId = await createSession();

    const response = await fetch(`${baseUrl}/api/trips/plan`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: `session_id=${sessionId}`,
      },
      body: JSON.stringify({
        tripRequest: "Drive from downtown to Signal Hill",
        locationOn: false,
      }),
    });
    const body = (await response.json()) as Record<string, unknown>;

    expect(response.status).toBe(200);
    expect(body.status).toBe("planned");
    expect(geocodeFirstArgs(mapboxAdapter)[0]).toBe("downtown");
    expect(vi.mocked(mapboxAdapter.geocodePlace).mock.calls[0]).toEqual([
      "downtown",
    ]);
    const laterSignalHill = vi
      .mocked(mapboxAdapter.geocodePlace)
      .mock.calls.find((call) => String(call[0]).trim().toLowerCase() === "signal hill");
    expect(laterSignalHill?.[1]).toEqual({
      longitude: downtown.longitude,
      latitude: downtown.latitude,
    });
    const rows = await prisma.evaluationEvent.findMany({
      where: { tripId: body.tripId as string },
    });
    expect(rows[0]?.toolCallsJson).toEqual([
      { name: "geocodePlace", arguments: { queryText: "downtown" } },
      {
        name: "searchNearbyPlaces",
        arguments: { queryText: "museum", nearQueryText: "downtown" },
      },
      { name: "geocodePlace", arguments: { queryText: "Signal Hill" } },
      {
        name: "computeRoute",
        arguments: { queryTexts: ["downtown", "Signal Hill"] },
      },
    ]);
  });

  it("seeds location-off lookups from a starting address that differs from origin", async () => {
    modelAdapter.complete.mockImplementation(async () =>
      JSON.stringify(completePlan()),
    );
    const sessionId = await createSession();
    const harbourviewProximity = {
      longitude: -52.7081,
      latitude: 47.5615,
    };

    const response = await fetch(`${baseUrl}/api/trips/plan`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: `session_id=${sessionId}`,
      },
      body: JSON.stringify({
        tripRequest:
          "Drive from downtown to Signal Hill, stop at a grocery store near Harbourview Hotel.",
        startingAddress: "Harbourview Hotel",
        locationOn: false,
      }),
    });
    const body = (await response.json()) as Record<string, unknown>;

    expect(response.status).toBe(200);
    expect(body.status).toBe("planned");
    expect(vi.mocked(mapboxAdapter.geocodePlace).mock.calls[0]).toEqual([
      "Harbourview Hotel",
    ]);
    const startingAddressCalls = vi
      .mocked(mapboxAdapter.geocodePlace)
      .mock.calls.filter(
        (call) => String(call[0]).trim().toLowerCase() === "harbourview hotel",
      );
    expect(startingAddressCalls).toHaveLength(1);
    expect(startingAddressCalls[0]).toEqual(["Harbourview Hotel"]);

    for (const query of ["downtown", "signal hill"]) {
      const laterCall = vi
        .mocked(mapboxAdapter.geocodePlace)
        .mock.calls.find(
          (call) => String(call[0]).trim().toLowerCase() === query,
        );
      expect(laterCall?.[1]).toEqual(harbourviewProximity);
    }
  });

  it("fails location off current location with no starting address without geocoding that phrase", async () => {
    modelAdapter.complete.mockImplementation(async () =>
      JSON.stringify(currentLocationPlan()),
    );
    const sessionId = await createSession();

    const response = await fetch(`${baseUrl}/api/trips/plan`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: `session_id=${sessionId}`,
      },
      body: JSON.stringify({
        tripRequest: "Drive from current location to Signal Hill",
        locationOn: false,
      }),
    });
    const body: unknown = await response.json();

    expect(response.status).toBe(502);
    expect(body).toEqual({
      error: "Plan request failed",
      code: "plan_failed",
      retryable: false,
    });
    expect(geocodeFirstArgs(mapboxAdapter)).not.toContain("current location");
  });

  it("does not geocode a cached seed query a second time when the model proposes it again", async () => {
    modelAdapter.complete.mockImplementation(async () =>
      JSON.stringify(completePlan()),
    );
    const sessionId = await createSession();

    const response = await fetch(`${baseUrl}/api/trips/plan`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: `session_id=${sessionId}`,
      },
      body: JSON.stringify({
        tripRequest:
          "Drive from downtown to Signal Hill, stop at a grocery store near Harbourview Hotel.",
        locationOn: false,
      }),
    });
    const body = (await response.json()) as { tripId: string };
    expect(response.status).toBe(200);
    expect(
      geocodeFirstArgs(mapboxAdapter).filter((query) => query === "downtown"),
    ).toHaveLength(1);
    expect(
      geocodeFirstArgs(mapboxAdapter).filter(
        (query) => query === "harbourview hotel",
      ),
    ).toHaveLength(1);

    const rows = await prisma.evaluationEvent.findMany({
      where: { tripId: body.tripId },
    });
    const toolCalls = rows[0]?.toolCallsJson as Array<{
      name: string;
      arguments: { queryText?: string };
    }>;
    expect(
      toolCalls.filter(
        (call) =>
          call.name === "geocodePlace" &&
          call.arguments.queryText?.trim().toLowerCase() === "downtown",
      ),
    ).toHaveLength(2);
  });

  it("resolves live failure queries to mocked St. John's coordinates", async () => {
    const livePlan = parseTripPlan({
      objective: "fastest",
      origin: { queryText: "downtown St. John's, NL", category: null },
      destination: {
        queryText: "Signal Hill, St. John's, NL",
        category: "landmark",
      },
      stops: [],
      constraints: [],
      clarification: null,
      proposedToolCalls: [
        {
          name: "geocodePlace",
          arguments: { queryText: "downtown St. John's, NL" },
        },
        {
          name: "geocodePlace",
          arguments: { queryText: "Signal Hill, St. John's, NL" },
        },
        {
          name: "computeRoute",
          arguments: {
            queryTexts: [
              "downtown St. John's, NL",
              "Signal Hill, St. John's, NL",
            ],
          },
        },
      ],
    });
    modelAdapter.complete.mockImplementation(async () => JSON.stringify(livePlan));
    vi.mocked(mapboxAdapter.geocodePlace).mockImplementation(async (query) => {
      const key = query.trim().toLowerCase();
      if (key === "downtown st. john's, nl") {
        return [saintJohnsPlaceNy, downtownNamedCityNl];
      }
      if (key.includes("signal hill")) {
        return [signalHillCa, signalHillNl];
      }
      return [];
    });
    const sessionId = await createSession();

    const response = await fetch(`${baseUrl}/api/trips/plan`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: `session_id=${sessionId}`,
      },
      body: JSON.stringify({
        tripRequest:
          "Drive from downtown St. John's, NL to Signal Hill, St. John's, NL",
        locationOn: false,
      }),
    });
    const body = (await response.json()) as {
      origin: { longitude: number; latitude: number };
      destination: { longitude: number; latitude: number };
    };

    expect(response.status).toBe(200);
    expect(body.origin.longitude).toBeGreaterThan(-53);
    expect(body.origin.longitude).toBeLessThan(-52);
    expect(body.origin.latitude).toBeGreaterThan(47);
    expect(body.origin.latitude).toBeLessThan(48);
    expect(body.destination.longitude).toBeGreaterThan(-53);
    expect(body.destination.longitude).toBeLessThan(-52);
    expect(body.destination.latitude).toBeGreaterThan(47);
    expect(body.destination.latitude).toBeLessThan(48);
    expect(
      geocodeFirstArgs(mapboxAdapter).filter(
        (query) => query === "downtown st. john's, nl",
      ),
    ).toHaveLength(1);
    expect(geocodeFirstArgs(mapboxAdapter)).not.toContain("st. john's, nl");
    const laterSignalHill = vi
      .mocked(mapboxAdapter.geocodePlace)
      .mock.calls.find((call) =>
        String(call[0]).trim().toLowerCase().includes("signal hill"),
      );
    expect(laterSignalHill?.[1]).toBeUndefined();
    for (const call of vi.mocked(mapboxAdapter.geocodePlace).mock.calls) {
      expect(call).toHaveLength(call[1] === undefined ? 1 : 2);
    }
  });

  it("does not choose Signal Hill for a downtown origin and uses the exact downtown name", async () => {
    const livePlan = parseTripPlan({
      objective: "fastest",
      origin: { queryText: "downtown St. John's, NL", category: null },
      destination: {
        queryText: "Signal Hill, St. John's, NL",
        category: "landmark",
      },
      stops: [],
      constraints: [],
      clarification: null,
      proposedToolCalls: [
        {
          name: "geocodePlace",
          arguments: { queryText: "downtown St. John's, NL" },
        },
        {
          name: "geocodePlace",
          arguments: { queryText: "Signal Hill, St. John's, NL" },
        },
        {
          name: "computeRoute",
          arguments: {
            queryTexts: [
              "downtown St. John's, NL",
              "Signal Hill, St. John's, NL",
            ],
          },
        },
      ],
    });
    modelAdapter.complete.mockImplementation(async () => JSON.stringify(livePlan));
    vi.mocked(mapboxAdapter.geocodePlace).mockImplementation(async (query) => {
      const key = query.trim().toLowerCase();
      if (key === "downtown st. john's, nl") {
        return [signalHillNl, downtownNamedCityNl];
      }
      if (key.includes("signal hill")) {
        return [signalHillNl];
      }
      return [];
    });
    const sessionId = await createSession();

    const response = await fetch(`${baseUrl}/api/trips/plan`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: `session_id=${sessionId}`,
      },
      body: JSON.stringify({
        tripRequest:
          "Drive from downtown St. John's, NL to Signal Hill, St. John's, NL",
        locationOn: false,
      }),
    });
    const body = (await response.json()) as {
      origin: { name: string; longitude: number; latitude: number };
      destination: { name: string };
    };

    expect(response.status).toBe(200);
    expect(body.origin.name).toBe("Downtown St. John's");
    expect(body.origin.longitude).toBe(downtownNamedCityNl.longitude);
    expect(body.origin.latitude).toBe(downtownNamedCityNl.latitude);
    expect(body.destination.name).toBe("Signal Hill");
  });

  it("returns clarification when a downtown lookup yields only Signal Hill", async () => {
    const livePlan = parseTripPlan({
      objective: "fastest",
      origin: { queryText: "downtown St. John's, NL", category: null },
      destination: {
        queryText: "Signal Hill, St. John's, NL",
        category: "landmark",
      },
      stops: [],
      constraints: [],
      clarification: null,
      proposedToolCalls: [
        {
          name: "geocodePlace",
          arguments: { queryText: "downtown St. John's, NL" },
        },
        {
          name: "geocodePlace",
          arguments: { queryText: "Signal Hill, St. John's, NL" },
        },
        {
          name: "computeRoute",
          arguments: {
            queryTexts: [
              "downtown St. John's, NL",
              "Signal Hill, St. John's, NL",
            ],
          },
        },
      ],
    });
    modelAdapter.complete.mockImplementation(async () => JSON.stringify(livePlan));
    vi.mocked(mapboxAdapter.geocodePlace).mockImplementation(async (query) => {
      const key = query.trim().toLowerCase();
      if (key.includes("downtown") || key.includes("signal hill")) {
        return [signalHillNl];
      }
      return [];
    });
    const sessionId = await createSession();

    const response = await fetch(`${baseUrl}/api/trips/plan`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: `session_id=${sessionId}`,
      },
      body: JSON.stringify({
        tripRequest:
          "Drive from downtown St. John's, NL to Signal Hill, St. John's, NL",
        locationOn: false,
      }),
    });
    const body: unknown = await response.json();

    expect(response.status).toBe(200);
    expect(body).toMatchObject({
      status: "clarification",
      clarification: {
        question: expect.any(String),
        options: expect.any(Array),
      },
    });
    expect(body).not.toHaveProperty("tripId");
    expect(JSON.stringify(body)).not.toMatch(/latitude|longitude/i);
  });

  it("returns clarification for unqualified distant Signal Hill or downtown St. Johns candidates", async () => {
    const unqualifiedPlan = parseTripPlan({
      objective: "fastest",
      origin: { queryText: "downtown St. Johns", category: null },
      destination: { queryText: "Signal Hill", category: "landmark" },
      stops: [],
      constraints: [],
      clarification: null,
      proposedToolCalls: [
        { name: "geocodePlace", arguments: { queryText: "downtown St. Johns" } },
        { name: "geocodePlace", arguments: { queryText: "Signal Hill" } },
        {
          name: "computeRoute",
          arguments: {
            queryTexts: ["downtown St. Johns", "Signal Hill"],
          },
        },
      ],
    });
    modelAdapter.complete.mockImplementation(async () =>
      JSON.stringify(unqualifiedPlan),
    );
    vi.mocked(mapboxAdapter.geocodePlace).mockImplementation(async (query) => {
      const key = query.trim().toLowerCase();
      if (key.includes("downtown")) {
        return [downtownStJohnsMi, downtownStJohnsNl];
      }
      if (key.includes("signal hill")) {
        return [signalHillCa, signalHillNl];
      }
      return [];
    });
    const sessionId = await createSession();

    const response = await fetch(`${baseUrl}/api/trips/plan`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: `session_id=${sessionId}`,
      },
      body: JSON.stringify({
        tripRequest: "Drive from downtown St. Johns to Signal Hill",
        locationOn: false,
      }),
    });
    const body: unknown = await response.json();

    expect(response.status).toBe(200);
    expect(body).toMatchObject({
      status: "clarification",
      clarification: {
        question: expect.any(String),
        options: expect.any(Array),
      },
    });
    expect(body).not.toHaveProperty("tripId");
    expect(mapboxAdapter.computeRoute).not.toHaveBeenCalled();
  });

  it("returns clarification when the live Manuels River qualifier is only a compound-region component", async () => {
    const livePlan = parseTripPlan({
      objective: "fastest",
      origin: {
        queryText: "Manuels River, Conception Bay South, Newfoundland",
        category: null,
      },
      destination: { queryText: "downtown St. John's", category: null },
      stops: [],
      constraints: [],
      clarification: null,
      proposedToolCalls: [
        {
          name: "geocodePlace",
          arguments: {
            queryText: "Manuels River, Conception Bay South, Newfoundland",
          },
        },
        {
          name: "geocodePlace",
          arguments: { queryText: "downtown St. John's" },
        },
        {
          name: "computeRoute",
          arguments: {
            queryTexts: [
              "Manuels River, Conception Bay South, Newfoundland",
              "downtown St. John's",
            ],
          },
        },
      ],
    });
    modelAdapter.complete.mockImplementation(async () => JSON.stringify(livePlan));
    vi.mocked(mapboxAdapter.geocodePlace).mockImplementation(async (query) => {
      const key = query.trim().toLowerCase();
      if (key === "manuels river, conception bay south, newfoundland") {
        return [riversideAvenue, manuelsRiverPoi];
      }
      if (key === "downtown st. john's") {
        return [saintJohnsStreet, stJohnsAirport, downtownNamedCityNl];
      }
      return [];
    });
    const sessionId = await createSession();

    const response = await fetch(`${baseUrl}/api/trips/plan`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: `session_id=${sessionId}`,
      },
      body: JSON.stringify({
        tripRequest:
          "i want to go from manuels river to downtown st johns. manuels river is in conception bay south in newfoundland.",
        locationOn: false,
      }),
    });
    const body = (await response.json()) as Record<string, unknown>;

    expect(response.status).toBe(200);
    expect(body.status).toBe("clarification");
    expect(body).not.toHaveProperty("tripId");
    expect(JSON.stringify(body)).not.toMatch(/Riverside Avenue|Saint Johns Street/);
    expect(mapboxAdapter.computeRoute).not.toHaveBeenCalled();
    expect(await prisma.trip.count({ where: { sessionId } })).toBe(0);
  });

  it("resolves the Manuels River request when the full compound region name matches", async () => {
    const livePlan = parseTripPlan({
      objective: "fastest",
      origin: {
        queryText:
          "Manuels River, Conception Bay South, Newfoundland and Labrador",
        category: null,
      },
      destination: { queryText: "downtown St. John's", category: null },
      stops: [],
      constraints: [],
      clarification: null,
      proposedToolCalls: [
        {
          name: "geocodePlace",
          arguments: {
            queryText:
              "Manuels River, Conception Bay South, Newfoundland and Labrador",
          },
        },
        {
          name: "geocodePlace",
          arguments: { queryText: "downtown St. John's" },
        },
        {
          name: "computeRoute",
          arguments: {
            queryTexts: [
              "Manuels River, Conception Bay South, Newfoundland and Labrador",
              "downtown St. John's",
            ],
          },
        },
      ],
    });
    modelAdapter.complete.mockImplementation(async () => JSON.stringify(livePlan));
    vi.mocked(mapboxAdapter.geocodePlace).mockImplementation(async (query) => {
      const key = query.trim().toLowerCase();
      if (
        key ===
        "manuels river, conception bay south, newfoundland and labrador"
      ) {
        return [riversideAvenue, manuelsRiverPoi];
      }
      if (key === "downtown st. john's") {
        return [saintJohnsStreet, stJohnsAirport, downtownNamedCityNl];
      }
      return [];
    });
    vi.mocked(mapboxAdapter.computeRoute).mockImplementation(
      async () => manuelsRiverRoute,
    );
    const sessionId = await createSession();

    const response = await fetch(`${baseUrl}/api/trips/plan`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: `session_id=${sessionId}`,
      },
      body: JSON.stringify({
        tripRequest:
          "i want to go from manuels river to downtown st johns. manuels river is in conception bay south in newfoundland and labrador.",
        locationOn: false,
      }),
    });
    const body = (await response.json()) as {
      origin: { name: string; queryText: string };
      destination: { name: string; queryText: string };
      tripId: string;
    };

    expect(response.status).toBe(200);
    expect(body.origin.queryText).toBe(
      "Manuels River, Conception Bay South, Newfoundland and Labrador",
    );
    expect(body.origin.name).toBe(manuelsRiverPoi.name);
    expect(body.origin.name).not.toBe("Riverside Avenue");
    expect(body.destination.queryText).toBe("downtown St. John's");
    expect(body.destination.name).toBe("Downtown St. John's");
    expect(body.destination.name).not.toBe("Saint Johns Street");
    expect(body.destination.name).not.toBe("St. John's Airport");
    expect(mapboxAdapter.computeRoute).toHaveBeenCalledOnce();
    expect(
      geocodeFirstArgs(mapboxAdapter).filter(
        (query) =>
          query ===
          "manuels river, conception bay south, newfoundland and labrador",
      ),
    ).toHaveLength(1);
    expect(
      geocodeFirstArgs(mapboxAdapter).filter(
        (query) => query === "downtown st. john's",
      ),
    ).toHaveLength(1);
    expect(vi.mocked(mapboxAdapter.geocodePlace).mock.calls[0]).toEqual([
      "Manuels River, Conception Bay South, Newfoundland and Labrador",
    ]);
    expect(
      vi.mocked(mapboxAdapter.geocodePlace).mock.calls.find(
        (call) => String(call[0]).trim().toLowerCase() === "downtown st. john's",
      )?.[1],
    ).toEqual({
      longitude: manuelsRiverPoi.longitude,
      latitude: manuelsRiverPoi.latitude,
    });

    const trip = await prisma.trip.findUniqueOrThrow({
      where: { id: body.tripId },
      include: { stops: { orderBy: { position: "asc" } } },
    });
    expect(trip.stops.map((stop) => stop.queryText)).toEqual([
      "Manuels River, Conception Bay South, Newfoundland and Labrador",
      "downtown St. John's",
    ]);
    expect(JSON.stringify(trip)).not.toMatch(
      /Riverside Avenue|Saint Johns Street/,
    );
  });

  it("returns clarification when Search Box has no matching named place", async () => {
    const livePlan = parseTripPlan({
      objective: "fastest",
      origin: {
        queryText: "Manuels River, Conception Bay South, Newfoundland",
        category: null,
      },
      destination: { queryText: "downtown St. John's", category: null },
      stops: [],
      constraints: [],
      clarification: null,
      proposedToolCalls: [
        {
          name: "geocodePlace",
          arguments: {
            queryText: "Manuels River, Conception Bay South, Newfoundland",
          },
        },
        {
          name: "geocodePlace",
          arguments: { queryText: "downtown St. John's" },
        },
        {
          name: "computeRoute",
          arguments: {
            queryTexts: [
              "Manuels River, Conception Bay South, Newfoundland",
              "downtown St. John's",
            ],
          },
        },
      ],
    });
    modelAdapter.complete.mockImplementation(async () => JSON.stringify(livePlan));
    vi.mocked(mapboxAdapter.geocodePlace).mockImplementation(async () => [
      riversideAvenue,
      saintJohnsStreet,
    ]);
    const sessionId = await createSession();

    const response = await fetch(`${baseUrl}/api/trips/plan`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: `session_id=${sessionId}`,
      },
      body: JSON.stringify({
        tripRequest:
          "i want to go from manuels river to downtown st johns. manuels river is in conception bay south in newfoundland.",
        locationOn: false,
      }),
    });
    const body: unknown = await response.json();

    expect(response.status).toBe(200);
    expect(body).toMatchObject({
      status: "clarification",
      clarification: {
        question: expect.any(String),
        options: expect.any(Array),
      },
    });
    expect(body).not.toHaveProperty("tripId");
    expect(mapboxAdapter.computeRoute).not.toHaveBeenCalled();
    expect(await prisma.trip.count({ where: { sessionId } })).toBe(0);
  });

  it("returns clarification for a partial-only live Manuels River lookup", async () => {
    const livePlan = parseTripPlan({
      objective: "fastest",
      origin: {
        queryText: "Manuels River, Conception Bay South, Newfoundland",
        category: null,
      },
      destination: { queryText: "downtown St. John's", category: null },
      stops: [],
      constraints: [],
      clarification: null,
      proposedToolCalls: [
        {
          name: "geocodePlace",
          arguments: {
            queryText: "Manuels River, Conception Bay South, Newfoundland",
          },
        },
        {
          name: "geocodePlace",
          arguments: { queryText: "downtown St. John's" },
        },
        {
          name: "computeRoute",
          arguments: {
            queryTexts: [
              "Manuels River, Conception Bay South, Newfoundland",
              "downtown St. John's",
            ],
          },
        },
      ],
    });
    modelAdapter.complete.mockImplementation(async () => JSON.stringify(livePlan));
    vi.mocked(mapboxAdapter.geocodePlace).mockImplementation(async (query) => {
      const key = query.trim().toLowerCase();
      if (key === "manuels river, conception bay south, newfoundland") {
        return [riversideAvenue, manuelsRiverLinearPark];
      }
      if (key === "downtown st. john's") {
        return [downtownNamedCityNl];
      }
      return [];
    });
    const sessionId = await createSession();

    const response = await fetch(`${baseUrl}/api/trips/plan`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: `session_id=${sessionId}`,
      },
      body: JSON.stringify({
        tripRequest:
          "i want to go from manuels river to downtown st johns. manuels river is in conception bay south in newfoundland.",
        locationOn: false,
      }),
    });
    const body = (await response.json()) as Record<string, unknown>;

    expect(response.status).toBe(200);
    expect(body.status).toBe("clarification");
    expect(JSON.stringify(body)).not.toContain("Riverside Avenue");
    expect(mapboxAdapter.computeRoute).not.toHaveBeenCalled();
    expect(await prisma.trip.count({ where: { sessionId } })).toBe(0);
  });

  it("resolves a location-off plan from an abbreviated starting address", async () => {
    modelAdapter.complete.mockImplementation(async () =>
      JSON.stringify(completePlan()),
    );
    const dockStreet: Place = {
      name: "12 Dock Street",
      longitude: -52.708,
      latitude: 47.568,
      featureType: "address",
      regionName: "Newfoundland and Labrador",
      regionCode: "NL",
      regionCodeFull: "CA-NL",
      countryName: "Canada",
      countryCode: "CA",
      placeName: "St. John's",
    };
    vi.mocked(mapboxAdapter.geocodePlace).mockImplementation(async (query) => {
      const key = query.trim().toLowerCase();
      if (key === "12 dock st, st. john's, nl") return [dockStreet];
      if (key === "downtown") return [downtown];
      if (key === "signal hill") return [signalHill];
      if (key === "harbourview hotel") {
        return [
          {
            name: "Harbourview Hotel",
            longitude: -52.7081,
            latitude: 47.5615,
          },
        ];
      }
      return [];
    });
    vi.mocked(mapboxAdapter.computeRoute).mockClear();
    const sessionId = await createSession();

    const response = await fetch(`${baseUrl}/api/trips/plan`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: `session_id=${sessionId}`,
      },
      body: JSON.stringify({
        tripRequest:
          "Drive from downtown to Signal Hill, stop at a grocery store near Harbourview Hotel.",
        startingAddress: "12 Dock St, St. John's, NL",
        locationOn: false,
      }),
    });
    const body = (await response.json()) as Record<string, unknown>;

    expect(response.status).toBe(200);
    expect(body.status).toBe("planned");
    expect(vi.mocked(mapboxAdapter.geocodePlace).mock.calls[0]).toEqual([
      "12 Dock St, St. John's, NL",
    ]);
    expect(mapboxAdapter.computeRoute).toHaveBeenCalledOnce();
  });

  it("keeps the final computeRoute call on resolvedPlaces without re-geocoding", async () => {
    modelAdapter.complete.mockImplementation(async () =>
      JSON.stringify(completePlan()),
    );
    vi.mocked(mapboxAdapter.computeRoute).mockClear();
    const sessionId = await createSession();

    const response = await fetch(`${baseUrl}/api/trips/plan`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: `session_id=${sessionId}`,
      },
      body: JSON.stringify({
        tripRequest:
          "Drive from downtown to Signal Hill, stop at a grocery store near Harbourview Hotel.",
        locationOn: false,
      }),
    });

    expect(response.status).toBe(200);
    expect(mapboxAdapter.computeRoute).toHaveBeenCalledOnce();
    expect(geocodeFirstArgs(mapboxAdapter)).not.toContain(
      "a grocery store near harbourview hotel",
    );
  });

  it("returns clarification for an ambiguous starting address and does not continue", async () => {
    modelAdapter.complete.mockImplementation(async () =>
      JSON.stringify(completePlan()),
    );
    vi.mocked(mapboxAdapter.geocodePlace).mockImplementation(async (query) => {
      if (query.trim().toLowerCase() === "signal hill") {
        return [signalHillCa, signalHillNl];
      }
      return [downtown];
    });
    const sessionId = await createSession();

    const response = await fetch(`${baseUrl}/api/trips/plan`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: `session_id=${sessionId}`,
      },
      body: JSON.stringify({
        tripRequest: "Drive from downtown to Signal Hill",
        startingAddress: "Signal Hill",
        locationOn: false,
      }),
    });
    const body = (await response.json()) as Record<string, unknown>;

    expect(response.status).toBe(200);
    expect(body.status).toBe("clarification");
    expect(body).not.toHaveProperty("tripId");
    expect(geocodeFirstArgs(mapboxAdapter)).toEqual(["signal hill"]);
    expect(mapboxAdapter.searchNearbyPlaces).not.toHaveBeenCalled();
    expect(mapboxAdapter.computeRoute).not.toHaveBeenCalled();
    expect(await prisma.trip.count({ where: { sessionId } })).toBe(0);
  });

  it("returns clarification for an ambiguous origin seed and does not continue", async () => {
    const originPlan = parseTripPlan({
      objective: "fastest",
      origin: { queryText: "Signal Hill", category: "landmark" },
      destination: { queryText: "downtown", category: null },
      stops: [],
      constraints: [],
      clarification: null,
      proposedToolCalls: [
        { name: "geocodePlace", arguments: { queryText: "Signal Hill" } },
        { name: "geocodePlace", arguments: { queryText: "downtown" } },
        {
          name: "computeRoute",
          arguments: { queryTexts: ["Signal Hill", "downtown"] },
        },
      ],
    });
    modelAdapter.complete.mockImplementation(async () =>
      JSON.stringify(originPlan),
    );
    vi.mocked(mapboxAdapter.geocodePlace).mockImplementation(async (query) => {
      if (query.trim().toLowerCase() === "signal hill") {
        return [signalHillCa, signalHillNl];
      }
      return [downtown];
    });
    const sessionId = await createSession();

    const response = await fetch(`${baseUrl}/api/trips/plan`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: `session_id=${sessionId}`,
      },
      body: JSON.stringify({
        tripRequest: "Drive from Signal Hill to downtown",
        locationOn: false,
      }),
    });
    const body = (await response.json()) as Record<string, unknown>;

    expect(response.status).toBe(200);
    expect(body.status).toBe("clarification");
    expect(geocodeFirstArgs(mapboxAdapter)).toEqual(["signal hill"]);
    expect(mapboxAdapter.computeRoute).not.toHaveBeenCalled();
    expect(await prisma.trip.count({ where: { sessionId } })).toBe(0);
  });

  it("returns clarification for an ambiguous named destination and does not save a draft", async () => {
    modelAdapter.complete.mockImplementation(async () =>
      JSON.stringify(currentLocationPlan()),
    );
    vi.mocked(mapboxAdapter.geocodePlace).mockImplementation(async (query) => {
      if (query.trim().toLowerCase() === "signal hill") {
        return [signalHillCa, signalHillNl];
      }
      return [];
    });
    const sessionId = await createSession();

    const response = await fetch(`${baseUrl}/api/trips/plan`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: `session_id=${sessionId}`,
      },
      body: JSON.stringify({
        tripRequest: "Drive from current location to Signal Hill",
        locationOn: true,
        currentLocation: gpsFix,
      }),
    });
    const body = (await response.json()) as Record<string, unknown>;

    expect(response.status).toBe(200);
    expect(body.status).toBe("clarification");
    expect(mapboxAdapter.computeRoute).not.toHaveBeenCalled();
    expect(await prisma.trip.count({ where: { sessionId } })).toBe(0);
  });

  it("returns clarification for an ambiguous nearby-search anchor without searching or routing", async () => {
    const nearbyPlan = parseTripPlan({
      objective: "fastest",
      origin: { queryText: "current location", category: null },
      destination: { queryText: "downtown", category: null },
      stops: [
        {
          queryText: "a grocery store near Signal Hill",
          category: "grocery",
          plannedDurationMin: null,
          kind: "waypoint",
        },
      ],
      constraints: [],
      clarification: null,
      proposedToolCalls: [
        { name: "geocodePlace", arguments: { queryText: "downtown" } },
        {
          name: "searchNearbyPlaces",
          arguments: {
            queryText: "a grocery store",
            nearQueryText: "Signal Hill",
          },
        },
        {
          name: "computeRoute",
          arguments: {
            queryTexts: [
              "current location",
              "a grocery store near Signal Hill",
              "downtown",
            ],
          },
        },
      ],
    });
    modelAdapter.complete.mockImplementation(async () =>
      JSON.stringify(nearbyPlan),
    );
    vi.mocked(mapboxAdapter.geocodePlace).mockImplementation(async (query) => {
      const key = query.trim().toLowerCase();
      if (key === "downtown") return [downtown];
      if (key === "signal hill") return [signalHillCa, signalHillNl];
      return [];
    });
    const sessionId = await createSession();

    const response = await fetch(`${baseUrl}/api/trips/plan`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: `session_id=${sessionId}`,
      },
      body: JSON.stringify({
        tripRequest:
          "Drive from current location to downtown and stop at a grocery store near Signal Hill",
        locationOn: true,
        currentLocation: gpsFix,
      }),
    });
    const body = (await response.json()) as Record<string, unknown>;

    expect(response.status).toBe(200);
    expect(body.status).toBe("clarification");
    expect(body).not.toHaveProperty("error");
    expect(mapboxAdapter.searchNearbyPlaces).not.toHaveBeenCalled();
    expect(mapboxAdapter.computeRoute).not.toHaveBeenCalled();
    expect(await prisma.trip.count({ where: { sessionId } })).toBe(0);
  });

  it("returns clarification for a ranged address that only matches a concatenated house number", async () => {
    const addressPlan = parseTripPlan({
      objective: "fastest",
      origin: { queryText: "current location", category: null },
      destination: { queryText: "12-14 Main St", category: null },
      stops: [],
      constraints: [],
      clarification: null,
      proposedToolCalls: [
        { name: "geocodePlace", arguments: { queryText: "12-14 Main St" } },
        {
          name: "computeRoute",
          arguments: { queryTexts: ["current location", "12-14 Main St"] },
        },
      ],
    });
    modelAdapter.complete.mockImplementation(async () =>
      JSON.stringify(addressPlan),
    );
    vi.mocked(mapboxAdapter.geocodePlace).mockImplementation(async () => [
      {
        name: "1214 Main Street",
        longitude: -52.7,
        latitude: 47.56,
        featureType: "address",
        ...newfoundlandContext,
      },
    ]);
    const sessionId = await createSession();

    const response = await fetch(`${baseUrl}/api/trips/plan`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: `session_id=${sessionId}`,
      },
      body: JSON.stringify({
        tripRequest: "Drive from current location to 12-14 Main St",
        locationOn: true,
        currentLocation: gpsFix,
      }),
    });
    const body = (await response.json()) as Record<string, unknown>;

    expect(response.status).toBe(200);
    expect(body.status).toBe("clarification");
    expect(mapboxAdapter.computeRoute).not.toHaveBeenCalled();
    expect(await prisma.trip.count({ where: { sessionId } })).toBe(0);
  });

  it("returns clarification for 2-123 Main St when only 2123 Main Street is returned", async () => {
    const addressPlan = parseTripPlan({
      objective: "fastest",
      origin: { queryText: "current location", category: null },
      destination: { queryText: "2-123 Main St", category: null },
      stops: [],
      constraints: [],
      clarification: null,
      proposedToolCalls: [
        { name: "geocodePlace", arguments: { queryText: "2-123 Main St" } },
        {
          name: "computeRoute",
          arguments: { queryTexts: ["current location", "2-123 Main St"] },
        },
      ],
    });
    modelAdapter.complete.mockImplementation(async () =>
      JSON.stringify(addressPlan),
    );
    vi.mocked(mapboxAdapter.geocodePlace).mockImplementation(async () => [
      {
        name: "2123 Main Street",
        longitude: -52.7,
        latitude: 47.56,
        featureType: "address",
        ...newfoundlandContext,
      },
    ]);
    const sessionId = await createSession();

    const response = await fetch(`${baseUrl}/api/trips/plan`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: `session_id=${sessionId}`,
      },
      body: JSON.stringify({
        tripRequest: "Drive from current location to 2-123 Main St",
        locationOn: true,
        currentLocation: gpsFix,
      }),
    });
    const body = (await response.json()) as Record<string, unknown>;

    expect(response.status).toBe(200);
    expect(body.status).toBe("clarification");
    expect(mapboxAdapter.computeRoute).not.toHaveBeenCalled();
    expect(await prisma.trip.count({ where: { sessionId } })).toBe(0);
  });

  it("returns clarification when Central Cafe, Portland, Maine only matches South Portland", async () => {
    const geoPlan = parseTripPlan({
      objective: "fastest",
      origin: { queryText: "current location", category: null },
      destination: {
        queryText: "Central Cafe, Portland, Maine",
        category: null,
      },
      stops: [],
      constraints: [],
      clarification: null,
      proposedToolCalls: [
        {
          name: "geocodePlace",
          arguments: { queryText: "Central Cafe, Portland, Maine" },
        },
        {
          name: "computeRoute",
          arguments: {
            queryTexts: ["current location", "Central Cafe, Portland, Maine"],
          },
        },
      ],
    });
    modelAdapter.complete.mockImplementation(async () => JSON.stringify(geoPlan));
    vi.mocked(mapboxAdapter.geocodePlace).mockImplementation(async () => [
      {
        name: "Central Cafe",
        longitude: -70.29,
        latitude: 43.64,
        featureType: "poi",
        regionName: "Maine",
        regionCode: "ME",
        regionCodeFull: "US-ME",
        countryName: "United States",
        countryCode: "US",
        placeName: "South Portland",
      },
    ]);
    const sessionId = await createSession();

    const response = await fetch(`${baseUrl}/api/trips/plan`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: `session_id=${sessionId}`,
      },
      body: JSON.stringify({
        tripRequest:
          "Drive from current location to Central Cafe, Portland, Maine",
        locationOn: true,
        currentLocation: gpsFix,
      }),
    });
    const body = (await response.json()) as Record<string, unknown>;

    expect(response.status).toBe(200);
    expect(body.status).toBe("clarification");
    expect(mapboxAdapter.computeRoute).not.toHaveBeenCalled();
    expect(await prisma.trip.count({ where: { sessionId } })).toBe(0);
  });

  it("returns clarification when Central Cafe, York only matches New York", async () => {
    const geoPlan = parseTripPlan({
      objective: "fastest",
      origin: { queryText: "current location", category: null },
      destination: { queryText: "Central Cafe, York", category: null },
      stops: [],
      constraints: [],
      clarification: null,
      proposedToolCalls: [
        {
          name: "geocodePlace",
          arguments: { queryText: "Central Cafe, York" },
        },
        {
          name: "computeRoute",
          arguments: {
            queryTexts: ["current location", "Central Cafe, York"],
          },
        },
      ],
    });
    modelAdapter.complete.mockImplementation(async () => JSON.stringify(geoPlan));
    vi.mocked(mapboxAdapter.geocodePlace).mockImplementation(async () => [
      {
        name: "Central Cafe",
        longitude: -73.99,
        latitude: 40.71,
        featureType: "poi",
        regionName: "New York",
        regionCode: "NY",
        regionCodeFull: "US-NY",
        countryName: "United States",
        countryCode: "US",
        placeName: "New York",
      },
    ]);
    const sessionId = await createSession();

    const response = await fetch(`${baseUrl}/api/trips/plan`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: `session_id=${sessionId}`,
      },
      body: JSON.stringify({
        tripRequest: "Drive from current location to Central Cafe, York",
        locationOn: true,
        currentLocation: gpsFix,
      }),
    });
    const body = (await response.json()) as Record<string, unknown>;

    expect(response.status).toBe(200);
    expect(body.status).toBe("clarification");
    expect(mapboxAdapter.computeRoute).not.toHaveBeenCalled();
    expect(await prisma.trip.count({ where: { sessionId } })).toBe(0);
  });

  it("reuses one Signal Hill lookup when nearby search resolves the anchor before geocode", async () => {
    const firstHit: Place = {
      name: "Signal Hill",
      longitude: -52.6814,
      latitude: 47.5707,
    };
    const secondHit: Place = {
      name: "Signal Hill",
      longitude: -52.7,
      latitude: 47.58,
    };
    let signalHillLookups = 0;
    const nearbyFirstPlan = parseTripPlan({
      objective: "fastest",
      origin: { queryText: "current location", category: null },
      destination: { queryText: "Signal Hill", category: "landmark" },
      stops: [],
      constraints: [],
      clarification: null,
      proposedToolCalls: [
        {
          name: "searchNearbyPlaces",
          arguments: {
            queryText: "museum",
            nearQueryText: "Signal Hill",
          },
        },
        { name: "geocodePlace", arguments: { queryText: "Signal Hill" } },
        {
          name: "computeRoute",
          arguments: { queryTexts: ["current location", "Signal Hill"] },
        },
      ],
    });
    modelAdapter.complete.mockImplementation(async () =>
      JSON.stringify(nearbyFirstPlan),
    );
    vi.mocked(mapboxAdapter.geocodePlace).mockImplementation(async (query) => {
      if (query.trim().toLowerCase() === "signal hill") {
        signalHillLookups += 1;
        return signalHillLookups === 1 ? [firstHit] : [secondHit];
      }
      return [];
    });
    vi.mocked(mapboxAdapter.computeRoute).mockClear();
    const sessionId = await createSession();

    const response = await fetch(`${baseUrl}/api/trips/plan`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: `session_id=${sessionId}`,
      },
      body: JSON.stringify({
        tripRequest: "Drive from current location to Signal Hill",
        locationOn: true,
        currentLocation: gpsFix,
      }),
    });

    expect(response.status).toBe(200);
    expect(signalHillLookups).toBe(1);
    expect(mapboxAdapter.searchNearbyPlaces).toHaveBeenCalledWith({
      query: "museum",
      longitude: firstHit.longitude,
      latitude: firstHit.latitude,
    });
    expect(mapboxAdapter.computeRoute).toHaveBeenCalledWith([
      { longitude: gpsFix.longitude, latitude: gpsFix.latitude },
      { longitude: firstHit.longitude, latitude: firstHit.latitude },
    ]);
  });

  it("reuses one Signal Hill lookup when geocode resolves before nearby search", async () => {
    const firstHit: Place = {
      name: "Signal Hill",
      longitude: -52.6814,
      latitude: 47.5707,
    };
    const secondHit: Place = {
      name: "Signal Hill",
      longitude: -52.7,
      latitude: 47.58,
    };
    let signalHillLookups = 0;
    const geocodeFirstPlan = parseTripPlan({
      objective: "fastest",
      origin: { queryText: "current location", category: null },
      destination: { queryText: "Signal Hill", category: "landmark" },
      stops: [],
      constraints: [],
      clarification: null,
      proposedToolCalls: [
        { name: "geocodePlace", arguments: { queryText: "Signal Hill" } },
        {
          name: "searchNearbyPlaces",
          arguments: {
            queryText: "museum",
            nearQueryText: "Signal Hill",
          },
        },
        {
          name: "computeRoute",
          arguments: { queryTexts: ["current location", "Signal Hill"] },
        },
      ],
    });
    modelAdapter.complete.mockImplementation(async () =>
      JSON.stringify(geocodeFirstPlan),
    );
    vi.mocked(mapboxAdapter.geocodePlace).mockImplementation(async (query) => {
      if (query.trim().toLowerCase() === "signal hill") {
        signalHillLookups += 1;
        return signalHillLookups === 1 ? [firstHit] : [secondHit];
      }
      return [];
    });
    vi.mocked(mapboxAdapter.computeRoute).mockClear();
    const sessionId = await createSession();

    const response = await fetch(`${baseUrl}/api/trips/plan`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: `session_id=${sessionId}`,
      },
      body: JSON.stringify({
        tripRequest: "Drive from current location to Signal Hill",
        locationOn: true,
        currentLocation: gpsFix,
      }),
    });

    expect(response.status).toBe(200);
    expect(signalHillLookups).toBe(1);
    expect(mapboxAdapter.searchNearbyPlaces).toHaveBeenCalledWith({
      query: "museum",
      longitude: firstHit.longitude,
      latitude: firstHit.latitude,
    });
    expect(mapboxAdapter.computeRoute).toHaveBeenCalledWith([
      { longitude: gpsFix.longitude, latitude: gpsFix.latitude },
      { longitude: firstHit.longitude, latitude: firstHit.latitude },
    ]);
  });

  it("returns meaningful clarification for distinct same-name businesses in the same city", async () => {
    const cafePlan = parseTripPlan({
      objective: "fastest",
      origin: { queryText: "current location", category: null },
      destination: { queryText: "Central Cafe", category: null },
      stops: [],
      constraints: [],
      clarification: null,
      proposedToolCalls: [
        { name: "geocodePlace", arguments: { queryText: "Central Cafe" } },
        {
          name: "computeRoute",
          arguments: { queryTexts: ["current location", "Central Cafe"] },
        },
      ],
    });
    modelAdapter.complete.mockImplementation(async () => JSON.stringify(cafePlan));
    vi.mocked(mapboxAdapter.geocodePlace).mockImplementation(async () => [
      {
        name: "Central Cafe",
        longitude: -52.708,
        latitude: 47.568,
        featureType: "poi",
        neighborhoodName: "Downtown",
        fullAddress:
          "12 Water Street, St. John's, Newfoundland and Labrador, Canada",
        mapboxId: "poi.central-cafe-water",
        ...newfoundlandContext,
      },
      {
        name: "Central Cafe",
        longitude: -52.71,
        latitude: 47.567,
        featureType: "poi",
        neighborhoodName: "Georgestown",
        fullAddress:
          "40 Duckworth Street, St. John's, Newfoundland and Labrador, Canada",
        mapboxId: "poi.central-cafe-duckworth",
        ...newfoundlandContext,
      },
    ]);
    const sessionId = await createSession();

    const response = await fetch(`${baseUrl}/api/trips/plan`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: `session_id=${sessionId}`,
      },
      body: JSON.stringify({
        tripRequest: "Drive from current location to Central Cafe",
        locationOn: true,
        currentLocation: gpsFix,
      }),
    });
    const body = (await response.json()) as {
      status?: string;
      clarification?: { question?: string; options?: string[] };
    };

    expect(response.status).toBe(200);
    expect(body.status).toBe("clarification");
    expect(body.clarification?.options).toHaveLength(2);
    expect(
      body.clarification?.options?.some((option) => option.includes("Downtown")),
    ).toBe(true);
    expect(
      body.clarification?.options?.some((option) =>
        option.includes("Georgestown"),
      ),
    ).toBe(true);
    expect(JSON.stringify(body)).not.toMatch(
      /latitude|longitude|poi\.central-cafe|mapbox/i,
    );
    expect(mapboxAdapter.computeRoute).not.toHaveBeenCalled();
    expect(await prisma.trip.count({ where: { sessionId } })).toBe(0);
  });

  it("returns clarification when a poi or untyped 1214 Main Street is the only hit for 12-14 Main Street", async () => {
    const addressPlan = parseTripPlan({
      objective: "fastest",
      origin: { queryText: "current location", category: null },
      destination: { queryText: "12-14 Main Street", category: null },
      stops: [],
      constraints: [],
      clarification: null,
      proposedToolCalls: [
        { name: "geocodePlace", arguments: { queryText: "12-14 Main Street" } },
        {
          name: "computeRoute",
          arguments: {
            queryTexts: ["current location", "12-14 Main Street"],
          },
        },
      ],
    });
    modelAdapter.complete.mockImplementation(async () =>
      JSON.stringify(addressPlan),
    );
    vi.mocked(mapboxAdapter.geocodePlace).mockImplementation(async () => [
      {
        name: "1214 Main Street",
        longitude: -52.7,
        latitude: 47.56,
        featureType: "poi",
        ...newfoundlandContext,
      },
    ]);
    const sessionId = await createSession();

    const response = await fetch(`${baseUrl}/api/trips/plan`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: `session_id=${sessionId}`,
      },
      body: JSON.stringify({
        tripRequest: "Drive from current location to 12-14 Main Street",
        locationOn: true,
        currentLocation: gpsFix,
      }),
    });
    const body = (await response.json()) as Record<string, unknown>;

    expect(response.status).toBe(200);
    expect(body.status).toBe("clarification");
    expect(mapboxAdapter.computeRoute).not.toHaveBeenCalled();
    expect(await prisma.trip.count({ where: { sessionId } })).toBe(0);
  });

  it("returns clarification when 2/123 Main Street only matches 2123 Main Street", async () => {
    const addressPlan = parseTripPlan({
      objective: "fastest",
      origin: { queryText: "current location", category: null },
      destination: { queryText: "2/123 Main Street", category: null },
      stops: [],
      constraints: [],
      clarification: null,
      proposedToolCalls: [
        { name: "geocodePlace", arguments: { queryText: "2/123 Main Street" } },
        {
          name: "computeRoute",
          arguments: {
            queryTexts: ["current location", "2/123 Main Street"],
          },
        },
      ],
    });
    modelAdapter.complete.mockImplementation(async () =>
      JSON.stringify(addressPlan),
    );
    vi.mocked(mapboxAdapter.geocodePlace).mockImplementation(async () => [
      {
        name: "2123 Main Street",
        longitude: -52.7,
        latitude: 47.56,
        ...newfoundlandContext,
      },
    ]);
    const sessionId = await createSession();

    const response = await fetch(`${baseUrl}/api/trips/plan`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: `session_id=${sessionId}`,
      },
      body: JSON.stringify({
        tripRequest: "Drive from current location to 2/123 Main Street",
        locationOn: true,
        currentLocation: gpsFix,
      }),
    });
    const body = (await response.json()) as Record<string, unknown>;

    expect(response.status).toBe(200);
    expect(body.status).toBe("clarification");
    expect(mapboxAdapter.computeRoute).not.toHaveBeenCalled();
    expect(await prisma.trip.count({ where: { sessionId } })).toBe(0);
  });

  it("returns clarification when a compound-region component is the only geographic qualifier", async () => {
    const geoPlan = parseTripPlan({
      objective: "fastest",
      origin: { queryText: "current location", category: null },
      destination: { queryText: "Signal Hill, Labrador", category: null },
      stops: [],
      constraints: [],
      clarification: null,
      proposedToolCalls: [
        {
          name: "geocodePlace",
          arguments: { queryText: "Signal Hill, Labrador" },
        },
        {
          name: "computeRoute",
          arguments: {
            queryTexts: ["current location", "Signal Hill, Labrador"],
          },
        },
      ],
    });
    modelAdapter.complete.mockImplementation(async () => JSON.stringify(geoPlan));
    vi.mocked(mapboxAdapter.geocodePlace).mockImplementation(async () => [
      signalHillNl,
    ]);
    const sessionId = await createSession();

    const response = await fetch(`${baseUrl}/api/trips/plan`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: `session_id=${sessionId}`,
      },
      body: JSON.stringify({
        tripRequest: "Drive from current location to Signal Hill, Labrador",
        locationOn: true,
        currentLocation: gpsFix,
      }),
    });
    const body = (await response.json()) as Record<string, unknown>;

    expect(response.status).toBe(200);
    expect(body.status).toBe("clarification");
    expect(mapboxAdapter.computeRoute).not.toHaveBeenCalled();
    expect(await prisma.trip.count({ where: { sessionId } })).toBe(0);
  });

  it("returns clarification when Central Cafe, New only matches a New York business", async () => {
    const geoPlan = parseTripPlan({
      objective: "fastest",
      origin: { queryText: "current location", category: null },
      destination: { queryText: "Central Cafe, New", category: null },
      stops: [],
      constraints: [],
      clarification: null,
      proposedToolCalls: [
        {
          name: "geocodePlace",
          arguments: { queryText: "Central Cafe, New" },
        },
        {
          name: "computeRoute",
          arguments: {
            queryTexts: ["current location", "Central Cafe, New"],
          },
        },
      ],
    });
    modelAdapter.complete.mockImplementation(async () => JSON.stringify(geoPlan));
    vi.mocked(mapboxAdapter.geocodePlace).mockImplementation(async () => [
      {
        name: "Central Cafe",
        longitude: -73.99,
        latitude: 40.71,
        featureType: "poi",
        regionName: "New York",
        regionCode: "NY",
        regionCodeFull: "US-NY",
        countryName: "United States",
        countryCode: "US",
        placeName: "New York",
      },
    ]);
    const sessionId = await createSession();

    const response = await fetch(`${baseUrl}/api/trips/plan`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: `session_id=${sessionId}`,
      },
      body: JSON.stringify({
        tripRequest: "Drive from current location to Central Cafe, New",
        locationOn: true,
        currentLocation: gpsFix,
      }),
    });
    const body = (await response.json()) as Record<string, unknown>;

    expect(response.status).toBe(200);
    expect(body.status).toBe("clarification");
    expect(mapboxAdapter.computeRoute).not.toHaveBeenCalled();
    expect(await prisma.trip.count({ where: { sessionId } })).toBe(0);
  });

  it("returns 504 when Mapbox times out", async () => {
    modelAdapter.complete.mockImplementation(async () =>
      JSON.stringify(currentLocationPlan()),
    );
    vi.mocked(mapboxAdapter.geocodePlace).mockImplementation(async () => {
      throw new MapboxAdapterError("timeout", "Mapbox request timed out");
    });
    const sessionId = await createSession();

    const response = await fetch(`${baseUrl}/api/trips/plan`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: `session_id=${sessionId}`,
      },
      body: JSON.stringify({
        tripRequest: "Drive from current location to Signal Hill",
        locationOn: true,
        currentLocation: gpsFix,
      }),
    });
    const body: unknown = await response.json();

    expect(response.status).toBe(504);
    expect(body).toEqual({
      error: "The map service took too long. Please try again.",
      code: "maps_timeout",
      retryable: true,
    });
  });

  it("rejects location on without a GPS fix", async () => {
    modelAdapter.complete.mockClear();
    const sessionId = await createSession();

    const response = await fetch(`${baseUrl}/api/trips/plan`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: `session_id=${sessionId}`,
      },
      body: JSON.stringify({
        tripRequest: "Drive from downtown to Signal Hill",
        locationOn: true,
      }),
    });
    const body: unknown = await response.json();

    expect(response.status).toBe(400);
    expect(body).toEqual({ error: "Invalid plan request" });
    expect(modelAdapter.complete).not.toHaveBeenCalled();
  });

  it("rejects a province-only planning area", async () => {
    const sessionId = await createSession();
    const response = await fetch(`${baseUrl}/api/trips/plan`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: `session_id=${sessionId}`,
      },
      body: JSON.stringify({
        tripRequest: "Drive from downtown to Signal Hill",
        locationOn: false,
        planningArea: { region: "Coast Region" },
      }),
    });
    expect(response.status).toBe(400);
  });

  it("resolves a city-only planning area without sending GPS proximity", async () => {
    modelAdapter.complete.mockImplementation(async () =>
      JSON.stringify(completePlan()),
    );
    vi.mocked(mapboxAdapter.geocodePlace).mockImplementation(
      async (query, _proximity, options) => {
        if (options?.types === "place,locality") {
          return [
            {
              name: "Lakeside",
              longitude: 30.1,
              latitude: 40.2,
              featureType: "place",
              placeName: "Lakeside",
              regionName: "Hill Region",
              countryName: "Exampleland",
            },
          ];
        }
        if (query.trim().toLowerCase() === "downtown") {
          return [
            {
              name: "Downtown",
              longitude: 30.11,
              latitude: 40.21,
              featureType: "neighborhood",
              placeName: "Lakeside",
              regionName: "Hill Region",
              countryName: "Exampleland",
            },
          ];
        }
        if (query.trim().toLowerCase() === "signal hill") {
          return [
            {
              name: "Signal Hill",
              longitude: 30.12,
              latitude: 40.22,
              featureType: "poi",
              placeName: "Lakeside",
              regionName: "Hill Region",
              countryName: "Exampleland",
            },
          ];
        }
        if (query.trim().toLowerCase() === "harbourview hotel") {
          return [
            {
              name: "Harbourview Hotel",
              longitude: 30.13,
              latitude: 40.23,
              placeName: "Lakeside",
            },
          ];
        }
        return [];
      },
    );
    vi.mocked(mapboxAdapter.searchNearbyPlaces).mockResolvedValue([
      {
        name: "Grocery",
        longitude: 30.14,
        latitude: 40.24,
        placeName: "Lakeside",
        regionName: "Hill Region",
        countryName: "Exampleland",
      },
    ]);
    const sessionId = await createSession();
    const response = await fetch(`${baseUrl}/api/trips/plan`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: `session_id=${sessionId}`,
      },
      body: JSON.stringify({
        tripRequest: "Drive from downtown to Signal Hill",
        locationOn: true,
        currentLocation: gpsFix,
        planningArea: { municipality: "Lakeside" },
      }),
    });
    const body = (await response.json()) as Record<string, unknown>;
    expect(response.status).toBe(200);
    expect(body.status).toBe("planned");
    const planningCall = vi
      .mocked(mapboxAdapter.geocodePlace)
      .mock.calls.find((call) => call[2]?.types === "place,locality");
    expect(planningCall?.[0]).toBe("Lakeside");
    expect(planningCall?.[1]).toBeUndefined();
  });

  it("uses planning-area proximity for a current-location trip after a manual override", async () => {
    const lakesidePoint = { longitude: 30.1, latitude: 40.2 };
    modelAdapter.complete.mockImplementation(async () =>
      JSON.stringify(currentLocationPlan()),
    );
    vi.mocked(mapboxAdapter.geocodePlace).mockImplementation(
      async (query, _proximity, options) => {
        if (options?.types === "place,locality") {
          return [
            {
              name: "Lakeside",
              longitude: lakesidePoint.longitude,
              latitude: lakesidePoint.latitude,
              featureType: "place",
              placeName: "Lakeside",
              regionName: "Hill Region",
              countryName: "Exampleland",
            },
          ];
        }
        if (query.trim().toLowerCase() === "signal hill") {
          return [
            {
              name: "Signal Hill",
              longitude: 30.12,
              latitude: 40.22,
              featureType: "poi",
              placeName: "Lakeside",
              regionName: "Hill Region",
              countryName: "Exampleland",
            },
          ];
        }
        return [];
      },
    );
    const sessionId = await createSession();
    const response = await fetch(`${baseUrl}/api/trips/plan`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: `session_id=${sessionId}`,
      },
      body: JSON.stringify({
        tripRequest: "Drive from here to Signal Hill",
        locationOn: true,
        currentLocation: gpsFix,
        planningArea: { municipality: "Lakeside" },
      }),
    });
    const body = (await response.json()) as Record<string, unknown>;
    expect(response.status).toBe(200);
    expect(body.status).toBe("planned");
    const planningCall = vi
      .mocked(mapboxAdapter.geocodePlace)
      .mock.calls.find((call) => call[2]?.types === "place,locality");
    expect(planningCall?.[1]).toBeUndefined();
    const destinationCall = vi
      .mocked(mapboxAdapter.geocodePlace)
      .mock.calls.find(
        (call) => String(call[0]).trim().toLowerCase() === "signal hill",
      );
    expect(destinationCall?.[1]).toEqual(lakesidePoint);
    expect(destinationCall?.[1]).not.toEqual(gpsProximity);
  });

  it("does not fail an explicit remote qualified trip when GPS reverse fails", async () => {
    const remotePlan = parseTripPlan({
      objective: "fastest",
      origin: { queryText: "Union Station, Toronto, Ontario", category: null },
      destination: {
        queryText: "Niagara Falls, Ontario",
        category: null,
      },
      stops: [],
      constraints: [],
      clarification: null,
      proposedToolCalls: [
        {
          name: "geocodePlace",
          arguments: { queryText: "Union Station, Toronto, Ontario" },
        },
        {
          name: "geocodePlace",
          arguments: { queryText: "Niagara Falls, Ontario" },
        },
        {
          name: "computeRoute",
          arguments: {
            queryTexts: [
              "Union Station, Toronto, Ontario",
              "Niagara Falls, Ontario",
            ],
          },
        },
      ],
    });
    modelAdapter.complete.mockImplementation(async () =>
      JSON.stringify(remotePlan),
    );
    vi.mocked(mapboxAdapter.reverseGeocode).mockClear();
    vi.mocked(mapboxAdapter.reverseGeocode).mockRejectedValue(
      reverseFailure(),
    );
    vi.mocked(mapboxAdapter.geocodePlace).mockImplementation(async (query) => {
      const key = query.trim().toLowerCase();
      if (key.startsWith("union station")) {
        return [
          {
            name: "Union Station",
            longitude: -79.38,
            latitude: 43.65,
            featureType: "poi",
            placeName: "Toronto",
            regionName: "Ontario",
            countryName: "Canada",
          },
        ];
      }
      return [
        {
          name: "Niagara Falls",
          longitude: -79.08,
          latitude: 43.08,
          featureType: "place",
          placeName: "Niagara Falls",
          regionName: "Ontario",
          countryName: "Canada",
        },
      ];
    });
    const sessionId = await createSession();
    const response = await fetch(`${baseUrl}/api/trips/plan`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: `session_id=${sessionId}`,
      },
      body: JSON.stringify({
        tripRequest: "Drive from Union Station, Toronto, Ontario to Niagara Falls, Ontario",
        locationOn: true,
        currentLocation: gpsFix,
      }),
    });
    const body = (await response.json()) as Record<string, unknown>;
    expect(response.status).toBe(200);
    expect(body.status).toBe("planned");
    expect(mapboxAdapter.reverseGeocode).not.toHaveBeenCalled();
  });

  it("does not fail an unqualified remote municipality trip when GPS reverse fails", async () => {
    const remotePlan = parseTripPlan({
      objective: "fastest",
      origin: { queryText: "Toronto", category: null },
      destination: { queryText: "Niagara Falls", category: null },
      stops: [],
      constraints: [],
      clarification: null,
      proposedToolCalls: [
        { name: "geocodePlace", arguments: { queryText: "Toronto" } },
        { name: "geocodePlace", arguments: { queryText: "Niagara Falls" } },
        {
          name: "computeRoute",
          arguments: { queryTexts: ["Toronto", "Niagara Falls"] },
        },
      ],
    });
    modelAdapter.complete.mockImplementation(async () =>
      JSON.stringify(remotePlan),
    );
    vi.mocked(mapboxAdapter.reverseGeocode).mockClear();
    vi.mocked(mapboxAdapter.reverseGeocode).mockRejectedValue(
      reverseFailure(),
    );
    vi.mocked(mapboxAdapter.geocodePlace).mockImplementation(async (query) => {
      const key = query.trim().toLowerCase();
      if (key === "toronto") {
        return [
          {
            name: "Toronto",
            longitude: -79.38,
            latitude: 43.65,
            featureType: "place",
            placeName: "Toronto",
            regionName: "Ontario",
            countryName: "Canada",
          },
        ];
      }
      return [
        {
          name: "Niagara Falls",
          longitude: -79.08,
          latitude: 43.08,
          featureType: "place",
          placeName: "Niagara Falls",
          regionName: "Ontario",
          countryName: "Canada",
        },
      ];
    });
    const sessionId = await createSession();
    const response = await fetch(`${baseUrl}/api/trips/plan`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: `session_id=${sessionId}`,
      },
      body: JSON.stringify({
        tripRequest: "Drive from Toronto to Niagara Falls",
        locationOn: true,
        currentLocation: gpsFix,
      }),
    });
    const body = (await response.json()) as Record<string, unknown>;
    expect(response.status).toBe(200);
    expect(body.status).toBe("planned");
    expect(mapboxAdapter.reverseGeocode).not.toHaveBeenCalled();
  });

  it("does not fail an unqualified remote municipality trip when Search Box hits omit municipality metadata", async () => {
    const remotePlan = parseTripPlan({
      objective: "fastest",
      origin: { queryText: "Toronto", category: null },
      destination: { queryText: "Niagara Falls", category: null },
      stops: [],
      constraints: [],
      clarification: null,
      proposedToolCalls: [
        { name: "geocodePlace", arguments: { queryText: "Toronto" } },
        { name: "geocodePlace", arguments: { queryText: "Niagara Falls" } },
        {
          name: "computeRoute",
          arguments: { queryTexts: ["Toronto", "Niagara Falls"] },
        },
      ],
    });
    modelAdapter.complete.mockImplementation(async () =>
      JSON.stringify(remotePlan),
    );
    vi.mocked(mapboxAdapter.reverseGeocode).mockClear();
    vi.mocked(mapboxAdapter.reverseGeocode).mockRejectedValue(
      reverseFailure(),
    );
    vi.mocked(mapboxAdapter.geocodePlace).mockImplementation(async (query) => {
      const key = query.trim().toLowerCase();
      if (key === "toronto") {
        return [
          {
            name: "Toronto",
            longitude: -79.38,
            latitude: 43.65,
            featureType: "place",
            regionName: "Ontario",
            countryName: "Canada",
          },
        ];
      }
      return [
        {
          name: "Niagara Falls",
          longitude: -79.08,
          latitude: 43.08,
          featureType: "place",
          regionName: "Ontario",
          countryName: "Canada",
        },
      ];
    });
    const sessionId = await createSession();
    const response = await fetch(`${baseUrl}/api/trips/plan`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: `session_id=${sessionId}`,
      },
      body: JSON.stringify({
        tripRequest: "Drive from Toronto to Niagara Falls",
        locationOn: true,
        currentLocation: gpsFix,
      }),
    });
    const body = (await response.json()) as Record<string, unknown>;
    expect(response.status).toBe(200);
    expect(body.status).toBe("planned");
    expect(mapboxAdapter.reverseGeocode).not.toHaveBeenCalled();
  });

  it("does not fail an unqualified remote municipality trip when optional region metadata is omitted and reverse fails", async () => {
    const remotePlan = parseTripPlan({
      objective: "fastest",
      origin: { queryText: "Toronto", category: null },
      destination: { queryText: "Niagara Falls", category: null },
      stops: [],
      constraints: [],
      clarification: null,
      proposedToolCalls: [
        { name: "geocodePlace", arguments: { queryText: "Toronto" } },
        { name: "geocodePlace", arguments: { queryText: "Niagara Falls" } },
        {
          name: "computeRoute",
          arguments: { queryTexts: ["Toronto", "Niagara Falls"] },
        },
      ],
    });
    modelAdapter.complete.mockImplementation(async () =>
      JSON.stringify(remotePlan),
    );
    vi.mocked(mapboxAdapter.reverseGeocode).mockClear();
    vi.mocked(mapboxAdapter.reverseGeocode).mockRejectedValue(
      reverseFailure(),
    );
    vi.mocked(mapboxAdapter.geocodePlace).mockImplementation(async (query) => {
      const key = query.trim().toLowerCase();
      if (key === "toronto") {
        return [
          {
            name: "Toronto",
            longitude: -79.38,
            latitude: 43.65,
            featureType: "place",
          },
        ];
      }
      return [
        {
          name: "Niagara Falls",
          longitude: -79.08,
          latitude: 43.08,
          featureType: "place",
        },
      ];
    });
    const sessionId = await createSession();
    const response = await fetch(`${baseUrl}/api/trips/plan`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: `session_id=${sessionId}`,
      },
      body: JSON.stringify({
        tripRequest: "Drive from Toronto to Niagara Falls",
        locationOn: true,
        currentLocation: gpsFix,
      }),
    });
    const body = (await response.json()) as Record<string, unknown>;
    expect(response.status).toBe(200);
    expect(body.status).toBe("planned");
  });

  it("does not fail a remote municipality trip with a nearby stop when optional region reverse fails", async () => {
    const remotePlan = parseTripPlan({
      objective: "fastest",
      origin: { queryText: "Toronto", category: null },
      destination: { queryText: "Niagara Falls", category: null },
      stops: [
        {
          queryText: "grocery near Toronto",
          category: "grocery",
          plannedDurationMin: null,
          kind: "waypoint",
        },
      ],
      constraints: [],
      clarification: null,
      proposedToolCalls: [
        { name: "geocodePlace", arguments: { queryText: "Toronto" } },
        { name: "geocodePlace", arguments: { queryText: "Niagara Falls" } },
        {
          name: "searchNearbyPlaces",
          arguments: { queryText: "grocery", nearQueryText: "Toronto" },
        },
        {
          name: "computeRoute",
          arguments: {
            queryTexts: ["Toronto", "grocery near Toronto", "Niagara Falls"],
          },
        },
      ],
    });
    modelAdapter.complete.mockImplementation(async () =>
      JSON.stringify(remotePlan),
    );
    vi.mocked(mapboxAdapter.reverseGeocode).mockRejectedValue(
      reverseFailure(),
    );
    vi.mocked(mapboxAdapter.geocodePlace).mockImplementation(async (query) => {
      const key = query.trim().toLowerCase();
      if (key === "toronto") {
        return [
          {
            name: "Toronto",
            longitude: -79.38,
            latitude: 43.65,
            featureType: "place",
          },
        ];
      }
      return [
        {
          name: "Niagara Falls",
          longitude: -79.08,
          latitude: 43.08,
          featureType: "place",
        },
      ];
    });
    vi.mocked(mapboxAdapter.searchNearbyPlaces).mockResolvedValue([
      {
        name: "Grocery",
        longitude: -79.381,
        latitude: 43.651,
        featureType: "poi",
        placeName: "Toronto",
      },
    ]);
    const sessionId = await createSession();
    const response = await fetch(`${baseUrl}/api/trips/plan`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: `session_id=${sessionId}`,
      },
      body: JSON.stringify({
        tripRequest:
          "Drive from Toronto to Niagara Falls and stop at a grocery near Toronto",
        locationOn: true,
        currentLocation: gpsFix,
      }),
    });
    const body = (await response.json()) as Record<string, unknown>;
    expect(response.status).toBe(200);
    expect(body.status).toBe("planned");
  });

  it("does not fail a Toronto to downtown trip when optional region reverse fails", async () => {
    const remotePlan = parseTripPlan({
      objective: "fastest",
      origin: { queryText: "Toronto", category: null },
      destination: { queryText: "downtown", category: null },
      stops: [],
      constraints: [],
      clarification: null,
      proposedToolCalls: [
        { name: "geocodePlace", arguments: { queryText: "Toronto" } },
        { name: "geocodePlace", arguments: { queryText: "downtown" } },
        {
          name: "computeRoute",
          arguments: { queryTexts: ["Toronto", "downtown"] },
        },
      ],
    });
    modelAdapter.complete.mockImplementation(async () =>
      JSON.stringify(remotePlan),
    );
    vi.mocked(mapboxAdapter.reverseGeocode).mockRejectedValue(
      reverseFailure(),
    );
    vi.mocked(mapboxAdapter.geocodePlace).mockImplementation(async (query) => {
      const key = query.trim().toLowerCase();
      if (key === "toronto") {
        return [
          {
            name: "Toronto",
            longitude: -79.38,
            latitude: 43.65,
            featureType: "place",
          },
        ];
      }
      return [
        {
          name: "Downtown Toronto",
          longitude: -79.39,
          latitude: 43.66,
          featureType: "neighborhood",
          placeName: "Toronto",
        },
      ];
    });
    const sessionId = await createSession();
    const response = await fetch(`${baseUrl}/api/trips/plan`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: `session_id=${sessionId}`,
      },
      body: JSON.stringify({
        tripRequest: "Drive from Toronto to downtown",
        locationOn: true,
        currentLocation: gpsFix,
      }),
    });
    const body = (await response.json()) as Record<string, unknown>;
    expect(response.status).toBe(200);
    expect(body.status).toBe("planned");
  });

  it("does not fail a Toronto to CN Tower trip when optional region reverse fails", async () => {
    const remotePlan = parseTripPlan({
      objective: "fastest",
      origin: { queryText: "Toronto", category: null },
      destination: { queryText: "CN Tower", category: null },
      stops: [],
      constraints: [],
      clarification: null,
      proposedToolCalls: [
        { name: "geocodePlace", arguments: { queryText: "Toronto" } },
        { name: "geocodePlace", arguments: { queryText: "CN Tower" } },
        {
          name: "computeRoute",
          arguments: { queryTexts: ["Toronto", "CN Tower"] },
        },
      ],
    });
    modelAdapter.complete.mockImplementation(async () =>
      JSON.stringify(remotePlan),
    );
    vi.mocked(mapboxAdapter.reverseGeocode).mockRejectedValue(
      reverseFailure(),
    );
    vi.mocked(mapboxAdapter.geocodePlace).mockImplementation(async (query) => {
      const key = query.trim().toLowerCase();
      if (key === "toronto") {
        return [
          {
            name: "Toronto",
            longitude: -79.38,
            latitude: 43.65,
            featureType: "place",
          },
        ];
      }
      return [
        {
          name: "CN Tower",
          longitude: -79.387,
          latitude: 43.643,
          featureType: "poi",
          placeName: "Toronto",
        },
      ];
    });
    const sessionId = await createSession();
    const response = await fetch(`${baseUrl}/api/trips/plan`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: `session_id=${sessionId}`,
      },
      body: JSON.stringify({
        tripRequest: "Drive from Toronto to CN Tower",
        locationOn: true,
        currentLocation: gpsFix,
      }),
    });
    const body = (await response.json()) as Record<string, unknown>;
    expect(response.status).toBe(200);
    expect(body.status).toBe("planned");
  });

  it("returns 502 when GPS reverse fails for an unqualified local trip", async () => {
    modelAdapter.complete.mockImplementation(async () =>
      JSON.stringify(currentLocationPlan()),
    );
    vi.mocked(mapboxAdapter.reverseGeocode).mockRejectedValue(
      reverseFailure(),
    );
    const sessionId = await createSession();
    const response = await fetch(`${baseUrl}/api/trips/plan`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: `session_id=${sessionId}`,
      },
      body: JSON.stringify({
        tripRequest: "Drive from current location to Signal Hill",
        locationOn: true,
        currentLocation: gpsFix,
      }),
    });
    const body: unknown = await response.json();
    expect(response.status).toBe(502);
    expect(body).toEqual({
      error: "The map service is unavailable right now. Please try again.",
      code: "maps_unavailable",
      retryable: true,
    });
  });

  it("clarifies Signal Hill, NL when reverse returns null and the hit omits region metadata", async () => {
    const qualifiedPlan = parseTripPlan({
      objective: "fastest",
      origin: { queryText: "current location", category: null },
      destination: { queryText: "Signal Hill, NL", category: "landmark" },
      stops: [],
      constraints: [],
      clarification: null,
      proposedToolCalls: [
        { name: "geocodePlace", arguments: { queryText: "Signal Hill, NL" } },
        {
          name: "computeRoute",
          arguments: {
            queryTexts: ["current location", "Signal Hill, NL"],
          },
        },
      ],
    });
    modelAdapter.complete.mockImplementation(async () =>
      JSON.stringify(qualifiedPlan),
    );
    vi.mocked(mapboxAdapter.reverseGeocode).mockResolvedValue(null);
    vi.mocked(mapboxAdapter.geocodePlace).mockImplementation(async () => [
      {
        name: "Signal Hill",
        longitude: -52.6814,
        latitude: 47.5707,
        featureType: "poi",
      },
    ]);
    const sessionId = await createSession();
    const response = await fetch(`${baseUrl}/api/trips/plan`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: `session_id=${sessionId}`,
      },
      body: JSON.stringify({
        tripRequest: "Drive from current location to Signal Hill, NL",
        locationOn: true,
        currentLocation: gpsFix,
      }),
    });
    const body = (await response.json()) as Record<string, unknown>;
    expect(response.status).toBe(200);
    expect(body.status).toBe("clarification");
  });

  it("returns 502 when reverse throws for Signal Hill, NL and the hit omits region metadata", async () => {
    const qualifiedPlan = parseTripPlan({
      objective: "fastest",
      origin: { queryText: "current location", category: null },
      destination: { queryText: "Signal Hill, NL", category: "landmark" },
      stops: [],
      constraints: [],
      clarification: null,
      proposedToolCalls: [
        { name: "geocodePlace", arguments: { queryText: "Signal Hill, NL" } },
        {
          name: "computeRoute",
          arguments: {
            queryTexts: ["current location", "Signal Hill, NL"],
          },
        },
      ],
    });
    modelAdapter.complete.mockImplementation(async () =>
      JSON.stringify(qualifiedPlan),
    );
    vi.mocked(mapboxAdapter.reverseGeocode).mockRejectedValue(
      reverseFailure(),
    );
    vi.mocked(mapboxAdapter.geocodePlace).mockImplementation(async () => [
      {
        name: "Signal Hill",
        longitude: -52.6814,
        latitude: 47.5707,
        featureType: "poi",
      },
    ]);
    const sessionId = await createSession();
    const response = await fetch(`${baseUrl}/api/trips/plan`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: `session_id=${sessionId}`,
      },
      body: JSON.stringify({
        tripRequest: "Drive from current location to Signal Hill, NL",
        locationOn: true,
        currentLocation: gpsFix,
      }),
    });
    const body: unknown = await response.json();
    expect(response.status).toBe(502);
    expect(body).toEqual({
      error: "The map service is unavailable right now. Please try again.",
      code: "maps_unavailable",
      retryable: true,
    });
  });
});
