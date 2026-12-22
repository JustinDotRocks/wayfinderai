import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { MapboxAdapter, Place, Route } from "../server/src/maps/index.ts";
import type { ModelAdapter } from "../server/src/models/index.ts";
import type { createApp as CreateApp } from "../server/src/app.ts";
import {
  parseTripPlan,
  type TripPlan,
} from "../server/src/orchestrator/index.ts";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const COORDINATE_MARKERS = [
  "lat",
  "lng",
  "lon",
  "latitude",
  "longitude",
  "coordinate",
  "geom",
  "geography",
];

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

const CLEAR_REQUEST =
  "Drive from downtown to Signal Hill, stop at a grocery store near Harbourview Hotel, and be there by 4pm.";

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

function hasCoordinateColumn(columnName: string) {
  const lower = columnName.toLowerCase();
  if (COORDINATE_MARKERS.includes(lower)) return true;
  if (lower.includes("coordinate") || lower.includes("geography")) return true;
  return /(?:^|_)(lat|lng|lon|latitude|longitude|geom)(?:_|$)/.test(lower);
}

function containsPreciseLocation(value: unknown): boolean {
  const text = JSON.stringify(value);
  return (
    /latitude|longitude|currentLocation|"gps"/i.test(text) ||
    text.includes(String(gpsFix.latitude)) ||
    text.includes(String(gpsFix.longitude)) ||
    text.includes(String(downtown.latitude)) ||
    text.includes(String(downtown.longitude))
  );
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

describe("save draft trip from a plan", () => {
  let prisma: typeof import("../server/src/db/prisma").prisma;
  let createApp: typeof CreateApp;
  let server: ReturnType<ReturnType<typeof CreateApp>["listen"]>;
  let baseUrl = "";
  let modelAdapter: ReturnType<typeof createMockModel>;
  let mapboxAdapter: MapboxAdapter;
  const createdSessionIds: string[] = [];
  const createdEvaluationIds: string[] = [];

  beforeAll(async () => {
    loadLocalEnv();
    ({ prisma } = await import("../server/src/db/prisma"));
    ({ createApp } = await import("../server/src/app.ts"));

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
      throw new Error("Expected the draft-trip test server to bind a TCP port");
    }

    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  afterAll(async () => {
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

  async function captureEvaluationCreates<T>(
    run: () => Promise<T>,
  ): Promise<{ result: T; rows: Awaited<ReturnType<typeof prisma.evaluationEvent.findMany>> }> {
    const ids: string[] = [];
    const originalCreate = prisma.evaluationEvent.create.bind(
      prisma.evaluationEvent,
    );
    const createSpy = vi
      .spyOn(prisma.evaluationEvent, "create")
      .mockImplementation(async (args) => {
        const row = await originalCreate(args);
        ids.push(row.id);
        createdEvaluationIds.push(row.id);
        return row;
      });

    try {
      const result = await run();
      const rows =
        ids.length === 0
          ? []
          : await prisma.evaluationEvent.findMany({
              where: { id: { in: ids } },
            });
      return { result, rows };
    } finally {
      createSpy.mockRestore();
    }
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

  it("saves a draft trip with query text, constraints, a created event, and a live-plan evaluation row", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 11, 22, 15, 0, 0));
    try {
      modelAdapter.complete.mockImplementation(async () =>
        JSON.stringify(completePlan()),
      );
      const sessionId = await createSession();

      const response = await postPlan(sessionId, {
        tripRequest: CLEAR_REQUEST,
        startingAddress: "Harbourview Hotel",
        locationOn: true,
        currentLocation: gpsFix,
      });

      expect(response.status).toBe(200);
      expect(response.body.status).toBe("planned");
      expect(response.body.tripId).toEqual(expect.stringMatching(UUID_PATTERN));
      const tripId = response.body.tripId as string;

      const trip = await prisma.trip.findUniqueOrThrow({
        where: { id: tripId },
        include: {
          stops: { orderBy: { position: "asc" } },
          constraints: true,
          events: true,
          evaluationEvents: true,
        },
      });

      expect(trip.sessionId).toBe(sessionId);
      expect(trip.status).toBe("draft");
      expect(trip.originalRequest).toBe(CLEAR_REQUEST);
      expect(trip.objective).toBe("fastest");
      expect(trip.feasible).toBeNull();
      expect(trip.idempotencyKey).toBeNull();

      expect(trip.stops.map((stop) => stop.queryText)).toEqual([
        "downtown",
        "a grocery store near Harbourview Hotel",
        "Signal Hill",
      ]);
      expect(trip.stops.map((stop) => stop.kind)).toEqual([
        "origin",
        "waypoint",
        "destination",
      ]);
      expect(trip.stops.map((stop) => stop.position)).toEqual([0, 1, 2]);
      expect(trip.stops[0]?.category).toBeNull();
      expect(trip.stops[1]?.category).toBe("grocery");
      expect(trip.stops[2]?.category).toBe("landmark");
      expect(trip.stops.every((stop) => stop.queryText !== "Downtown")).toBe(true);
      expect(trip.stops.every((stop) => stop.queryText !== "Grocery")).toBe(true);

      expect(trip.constraints).toHaveLength(1);
      expect(trip.constraints[0]).toMatchObject({
        type: "arrival_deadline",
        strength: "must",
        valueText: "arrive by 4pm",
        status: "met",
      });
      expect(response.body.constraints).toEqual([
        {
          type: "arrival_deadline",
          strength: "must",
          valueText: "arrive by 4pm",
          status: "met",
        },
      ]);

      expect(trip.events).toHaveLength(1);
      expect(trip.events[0]?.type).toBe("created");
      expect(trip.events[0]?.detailJson).toEqual({ status: "draft" });
      expect(containsPreciseLocation(trip.events[0]?.detailJson)).toBe(false);

      const createdEval = trip.evaluationEvents;
      expect(createdEval).toHaveLength(1);
      expect(createdEval[0]?.caseId).toBe("live-plan");
      expect(createdEval[0]?.outcome).toBe("planned");
      expect(createdEval[0]?.modelParameters).toEqual({
        format: { type: "json_object" },
      });
      expect(createdEval[0]?.toolCallsJson).toEqual(
        completePlan().proposedToolCalls,
      );
      expect(containsPreciseLocation(createdEval[0])).toBe(false);
      expect(containsPreciseLocation(trip.evaluationEvents)).toBe(false);

      const savedStop = trip.stops.find(
        (stop) => stop.queryText === "a grocery store near Harbourview Hotel",
      );
      expect(savedStop?.queryText).toBe("a grocery store near Harbourview Hotel");

      const columns = await prisma.$queryRaw<
        Array<{ table_name: string; column_name: string }>
      >`
        SELECT table_name, column_name
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name IN ('stops', 'trips', 'evaluation_events')
      `;
      const stopColumns = columns
        .filter((column) => column.table_name === "stops")
        .map((column) => column.column_name);
      expect(stopColumns).toContain("query_text");
      expect(stopColumns.some(hasCoordinateColumn)).toBe(false);
      for (const table of ["trips", "evaluation_events"]) {
        const tableColumns = columns
          .filter((column) => column.table_name === table)
          .map((column) => column.column_name);
        expect(tableColumns.some(hasCoordinateColumn)).toBe(false);
      }
    } finally {
      vi.useRealTimers();
    }
  });

  it("saves the user's downtown query text after a named Search Box lookup", async () => {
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
        return [
          {
            name: "Saint Johns Place",
            longitude: -73.95,
            latitude: 40.67,
            regionCode: "NY",
            countryCode: "US",
          },
          {
            name: "Downtown St. John's",
            longitude: -52.711,
            latitude: 47.562,
            featureType: "neighborhood",
            regionName: "Newfoundland and Labrador",
            regionCode: "NL",
            countryCode: "CA",
            placeName: "St. John's",
          },
        ];
      }
      if (key.includes("signal hill")) {
        return [
          {
            name: "Signal Hill",
            longitude: -52.6814,
            latitude: 47.5707,
            featureType: "poi",
            regionCode: "NL",
            countryCode: "CA",
            placeName: "St. John's",
          },
        ];
      }
      return [];
    });
    const sessionId = await createSession();

    const response = await postPlan(sessionId, {
      tripRequest:
        "Drive from downtown St. John's, NL to Signal Hill, St. John's, NL",
      locationOn: false,
    });

    expect(response.status).toBe(200);
    const tripId = response.body.tripId as string;
    const trip = await prisma.trip.findUniqueOrThrow({
      where: { id: tripId },
      include: { stops: { orderBy: { position: "asc" } }, evaluationEvents: true },
    });
    expect(trip.stops.map((stop) => stop.queryText)).toEqual([
      "downtown St. John's, NL",
      "Signal Hill, St. John's, NL",
    ]);
    expect(trip.stops.every((stop) => stop.queryText !== "Downtown St. John's")).toBe(
      true,
    );
    expect(JSON.stringify(trip)).not.toMatch(
      /Newfoundland and Labrador|regionCode|countryCode|Saint Johns Place/,
    );
    expect(containsPreciseLocation(trip.evaluationEvents)).toBe(false);
    const fresh = createMockMapbox();
    vi.mocked(mapboxAdapter.geocodePlace).mockImplementation(fresh.geocodePlace);
  });

  it("does not save a trip when named-place lookup asks for clarification", async () => {
    const livePlan = parseTripPlan({
      objective: "fastest",
      origin: { queryText: "Signal Hill", category: "landmark" },
      destination: { queryText: "Signal Hill", category: "landmark" },
      stops: [],
      constraints: [],
      clarification: null,
      proposedToolCalls: [
        { name: "geocodePlace", arguments: { queryText: "Signal Hill" } },
        {
          name: "computeRoute",
          arguments: { queryTexts: ["Signal Hill", "Signal Hill"] },
        },
      ],
    });
    modelAdapter.complete.mockImplementation(async () => JSON.stringify(livePlan));
    vi.mocked(mapboxAdapter.geocodePlace).mockImplementation(async () => [
      {
        name: "Signal Hill",
        longitude: -52.6814,
        latitude: 47.5707,
        featureType: "poi",
        regionName: "Newfoundland and Labrador",
        placeName: "St. John's",
      },
      {
        name: "Signal Hill",
        longitude: -118.167,
        latitude: 33.804,
        featureType: "poi",
        regionName: "California",
        placeName: "Signal Hill",
      },
    ]);
    const sessionId = await createSession();

    const response = await postPlan(sessionId, {
      tripRequest: "Drive from Signal Hill to Signal Hill",
      locationOn: false,
    });

    expect(response.status).toBe(200);
    expect(response.body.status).toBe("clarification");
    expect(response.body).not.toHaveProperty("tripId");
    expect(await prisma.trip.count({ where: { sessionId } })).toBe(0);
    const fresh = createMockMapbox();
    vi.mocked(mapboxAdapter.geocodePlace).mockImplementation(fresh.geocodePlace);
  });

  it("does not save a guessed trip when the model asks for clarification", async () => {
    modelAdapter.complete.mockImplementation(async () =>
      JSON.stringify(clarificationPlan()),
    );
    const sessionId = await createSession();

    const { result: response, rows: createdEval } =
      await captureEvaluationCreates(() =>
        postPlan(sessionId, {
          tripRequest: "Take me to Signal Hill, and stop at the museum.",
          locationOn: true,
          currentLocation: gpsFix,
        }),
      );

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      status: "clarification",
      clarification: {
        question: "Which museum should this stop use?",
        options: ["A museum near Signal Hill", "I will type the museum name"],
      },
    });
    expect(response.body).not.toHaveProperty("tripId");

    const trips = await prisma.trip.findMany({
      where: { sessionId },
      include: {
        stops: true,
        constraints: true,
        events: true,
      },
    });
    expect(trips).toEqual([]);
    expect(await prisma.stop.count({ where: { trip: { sessionId } } })).toBe(0);
    expect(
      await prisma.tripConstraint.count({ where: { trip: { sessionId } } }),
    ).toBe(0);
    expect(
      await prisma.tripEvent.count({ where: { trip: { sessionId } } }),
    ).toBe(0);

    expect(createdEval).toHaveLength(1);
    expect(createdEval[0]?.tripId).toBeNull();
    expect(createdEval[0]?.caseId).toBe("live-plan");
    expect(createdEval[0]?.outcome).toBe("clarification");
    expect(createdEval[0]?.toolCallsJson).toEqual([]);
    expect(containsPreciseLocation(createdEval[0])).toBe(false);
  });

  it("returns clarification when evaluation logging fails and does not save a trip", async () => {
    modelAdapter.complete.mockImplementation(async () =>
      JSON.stringify(clarificationPlan()),
    );
    const sessionId = await createSession();
    const createSpy = vi
      .spyOn(prisma.evaluationEvent, "create")
      .mockRejectedValueOnce(new Error("evaluation log failed"));

    try {
      const response = await postPlan(sessionId, {
        tripRequest: "Take me to Signal Hill, and stop at the museum.",
        locationOn: true,
        currentLocation: gpsFix,
      });

      expect(response.status).toBe(200);
      expect(response.body).toEqual({
        status: "clarification",
        clarification: {
          question: "Which museum should this stop use?",
          options: ["A museum near Signal Hill", "I will type the museum name"],
        },
      });
      expect(response.body).not.toHaveProperty("tripId");
      expect(createSpy).toHaveBeenCalledTimes(1);
      expect(await prisma.trip.count({ where: { sessionId } })).toBe(0);
    } finally {
      createSpy.mockRestore();
    }
  });

  it("returns the saved trip id when evaluation logging fails after a successful save", async () => {
    modelAdapter.complete.mockImplementation(async () =>
      JSON.stringify(completePlan()),
    );
    const sessionId = await createSession();
    const createSpy = vi
      .spyOn(prisma.evaluationEvent, "create")
      .mockRejectedValueOnce(new Error("evaluation log failed"));

    try {
      const response = await postPlan(sessionId, {
        tripRequest: CLEAR_REQUEST,
        startingAddress: "Harbourview Hotel",
        locationOn: true,
        currentLocation: gpsFix,
      });

      expect(response.status).toBe(200);
      expect(response.body.status).toBe("planned");
      expect(response.body.tripId).toEqual(expect.stringMatching(UUID_PATTERN));
      const tripId = response.body.tripId as string;
      const trip = await prisma.trip.findUnique({ where: { id: tripId } });
      expect(trip?.sessionId).toBe(sessionId);
      expect(trip?.status).toBe("draft");
      expect(
        await prisma.evaluationEvent.count({
          where: { tripId, outcome: "error" },
        }),
      ).toBe(0);
    } finally {
      createSpy.mockRestore();
    }
  });
});
