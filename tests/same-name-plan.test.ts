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

const route: Route = {
  distanceMeters: 1200,
  durationSeconds: 180,
  geometry: [
    { longitude: 10.1, latitude: 20.1 },
    { longitude: 11.1, latitude: 21.1 },
  ],
};

const coast = {
  regionName: "Coast Region",
  countryName: "Exampleland",
  countryCode: "EX",
};

const harborArea: GeographicArea = {
  municipality: "Harbor City",
  ...coast,
};
const millArea: GeographicArea = {
  municipality: "Mill Town",
  ...coast,
};
const ridgeArea: GeographicArea = {
  municipality: "Ridge Town",
  ...coast,
};
const pearlArea: GeographicArea = {
  municipality: "Mount Pearl",
  regionName: "Newfoundland and Labrador",
  regionCode: "NL",
  countryName: "Canada",
  countryCode: "CA",
};
const johnsArea: GeographicArea = {
  municipality: "St. John's",
  regionName: "Newfoundland and Labrador",
  regionCode: "NL",
  countryName: "Canada",
  countryCode: "CA",
};

const gpsFix = { latitude: 20.1, longitude: 10.1 };
const pearlFix = { latitude: 47.52, longitude: -52.8 };

function townPlace(
  name: string,
  municipality: string,
  longitude: number,
  latitude: number,
  featureType = "poi",
): Place {
  return {
    name,
    longitude,
    latitude,
    featureType,
    placeName: municipality,
    ...coast,
  };
}

function street(
  municipality: string,
  longitude: number,
  latitude: number,
): Place {
  return townPlace("12 Cedar Street", municipality, longitude, latitude, "address");
}

function areaPlace(municipality: string, longitude: number, latitude: number): Place {
  return {
    name: municipality,
    longitude,
    latitude,
    featureType: "place",
    placeName: municipality,
    ...coast,
  };
}

function reverseKey(coordinates: { longitude: number; latitude: number }): string {
  return `${coordinates.longitude},${coordinates.latitude}`;
}

const reverseAreas = new Map<string, GeographicArea>([
  [reverseKey(gpsFix), harborArea],
  [reverseKey({ longitude: 10.1, latitude: 20.1 }), harborArea],
  [reverseKey({ longitude: 10.2, latitude: 20.2 }), harborArea],
  [reverseKey({ longitude: 11.1, latitude: 21.1 }), millArea],
  [reverseKey({ longitude: 12.1, latitude: 22.1 }), ridgeArea],
  [reverseKey({ longitude: 30.1, latitude: 40.2 }), { municipality: "Lakeside", ...coast }],
  [reverseKey({ longitude: 50.1, latitude: 60.1 }), {
    municipality: "Far Town",
    regionName: "Other Region",
    countryName: "Exampleland",
    countryCode: "EX",
  }],
  [reverseKey(pearlFix), pearlArea],
  [reverseKey({ longitude: -52.6814, latitude: 47.5707 }), johnsArea],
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

function namedPlan(
  origin: string,
  destination: string,
  extras: Partial<TripPlan> = {},
): TripPlan {
  return parseTripPlan({
    objective: "fastest",
    origin: { queryText: origin, category: extras.origin?.category ?? null },
    destination: {
      queryText: destination,
      category: extras.destination?.category ?? null,
    },
    stops: extras.stops ?? [],
    constraints: [],
    clarification: extras.clarification ?? null,
    proposedToolCalls: extras.proposedToolCalls ?? [
      { name: "geocodePlace", arguments: { queryText: origin } },
      { name: "geocodePlace", arguments: { queryText: destination } },
      {
        name: "computeRoute",
        arguments: { queryTexts: [origin, destination] },
      },
    ],
  });
}

function cityQuestionPlan(
  question: string,
  origin: string,
  destination: string,
  extras: {
    originCategory?: string | null;
    destinationCategory?: string | null;
    stops?: TripPlan["stops"];
  } = {},
): TripPlan {
  return parseTripPlan({
    objective: "fastest",
    origin: { queryText: origin, category: extras.originCategory ?? null },
    destination: {
      queryText: destination,
      category: extras.destinationCategory ?? null,
    },
    stops: extras.stops ?? [],
    constraints: [],
    clarification: {
      question,
      options: ["Town A", "Town B"],
    },
    proposedToolCalls: [],
  });
}

describe("POST /api/trips/plan same-name places", () => {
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
        JSON.stringify(namedPlan("current location", "Harbor Museum")),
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
      computeRoute: vi.fn(async () => route),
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
    vi.mocked(mapboxAdapter.computeRoute).mockImplementation(async () => route);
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

  function mockPlanningAndPlaces(
    placesByQuery: Record<string, Place[]>,
    planningMunicipality?: string,
  ) {
    vi.mocked(mapboxAdapter.geocodePlace).mockImplementation(
      async (query, _proximity, options) => {
        if (options?.types === "place,locality") {
          const municipality = planningMunicipality ?? query;
          if (municipality === "Mill Town") {
            return [areaPlace(municipality, 11.1, 21.1)];
          }
          return [areaPlace(municipality, 10.1, 20.1)];
        }
        return placesByQuery[query.trim().toLowerCase()] ?? [];
      },
    );
  }

  it("uses a typed city to resolve a same-name street address", async () => {
    modelAdapter.complete.mockImplementation(async () =>
      JSON.stringify(namedPlan("current location", "12 Cedar Street")),
    );
    mockPlanningAndPlaces(
      {
        "12 cedar street": [
          street("Harbor City", 10.2, 20.2),
          street("Mill Town", 11.1, 21.1),
        ],
      },
      "Harbor City",
    );
    const sessionId = await createSession();
    const result = await postPlan(sessionId, {
      tripRequest: "Take me to 12 Cedar Street",
      locationOn: true,
      currentLocation: gpsFix,
      planningArea: { municipality: "Harbor City" },
    });
    expect(result.status).toBe(200);
    expect(result.body.status).toBe("planned");
    expect((result.body.destination as { name: string }).name).toBe(
      "12 Cedar Street",
    );
    expect((result.body.destination as { longitude: number }).longitude).toBe(
      10.2,
    );
  });

  it("uses a GPS-filled city to resolve a same-name street address", async () => {
    modelAdapter.complete.mockImplementation(async () =>
      JSON.stringify(namedPlan("current location", "12 Cedar Street")),
    );
    mockPlanningAndPlaces({
      "12 cedar street": [
        street("Harbor City", 10.2, 20.2),
        street("Mill Town", 11.1, 21.1),
        street("Ridge Town", 12.1, 22.1),
      ],
    });
    const sessionId = await createSession();
    const result = await postPlan(sessionId, {
      tripRequest: "Take me to 12 Cedar Street",
      locationOn: true,
      currentLocation: gpsFix,
    });
    expect(result.status).toBe(200);
    expect(result.body.status).toBe("planned");
    expect((result.body.destination as { longitude: number }).longitude).toBe(
      10.2,
    );
  });

  it("plans one exact Signal Hill hit in St. John's from Mount Pearl", async () => {
    modelAdapter.complete.mockImplementation(async () =>
      JSON.stringify(namedPlan("current location", "Signal Hill")),
    );
    vi.mocked(mapboxAdapter.geocodePlace).mockImplementation(async (query) => {
      if (query.trim().toLowerCase() === "signal hill") {
        return [
          {
            name: "Signal Hill",
            longitude: -52.6814,
            latitude: 47.5707,
            featureType: "poi",
            placeName: "St. John's",
            regionName: "Newfoundland and Labrador",
            regionCode: "NL",
            countryName: "Canada",
            countryCode: "CA",
          },
        ];
      }
      return [];
    });
    const sessionId = await createSession();
    const result = await postPlan(sessionId, {
      tripRequest: "Take me to Signal Hill",
      locationOn: true,
      currentLocation: pearlFix,
    });
    expect(result.status).toBe(200);
    expect(result.body.status).toBe("planned");
  });

  it("asks when a destination has a Town B hit and a distant city with the query name", async () => {
    modelAdapter.complete.mockImplementation(async () =>
      JSON.stringify(namedPlan("Harbor City", "Lakeside")),
    );
    mockPlanningAndPlaces({
      "harbor city": [areaPlace("Harbor City", 10.1, 20.1)],
      lakeside: [
        townPlace("Lakeside", "Mill Town", 11.1, 21.1),
        {
          name: "Lakeside",
          longitude: 30.1,
          latitude: 40.2,
          featureType: "place",
          placeName: "Lakeside",
          ...coast,
        },
      ],
    });
    const sessionId = await createSession();
    const result = await postPlan(sessionId, {
      tripRequest: "Drive from Harbor City to Lakeside",
      locationOn: false,
      startingAddress: "Harbor City",
    });
    expect(result.status).toBe(200);
    expect(result.body.status).toBe("clarification");
    const clarification = result.body.clarification as {
      question: string;
      options: string[];
    };
    expect(clarification.question).toBe(
      'Which place did you mean for "Lakeside"?',
    );
    expect(clarification.options.join(" ")).toContain("Mill Town");
    expect(clarification.options.join(" ")).toContain("Lakeside");
    expect(mapboxAdapter.computeRoute).not.toHaveBeenCalled();
  });

  it("plans one destination hit in Town B of the same region from a typed city", async () => {
    modelAdapter.complete.mockImplementation(async () =>
      JSON.stringify(namedPlan("Harbor City", "Harbor Museum")),
    );
    mockPlanningAndPlaces(
      {
        "harbor city": [areaPlace("Harbor City", 10.1, 20.1)],
        "harbor museum": [townPlace("Harbor Museum", "Mill Town", 11.1, 21.1)],
      },
      "Harbor City",
    );
    const sessionId = await createSession();
    const result = await postPlan(sessionId, {
      tripRequest: "Drive from Harbor City to Harbor Museum",
      locationOn: false,
      startingAddress: "Harbor City",
      planningArea: { municipality: "Harbor City" },
    });
    expect(result.status).toBe(200);
    expect(result.body.status).toBe("planned");
  });

  it("plans one destination hit in Town B of the same region from a GPS-filled city", async () => {
    modelAdapter.complete.mockImplementation(async () =>
      JSON.stringify(namedPlan("current location", "Harbor Museum")),
    );
    mockPlanningAndPlaces({
      "harbor museum": [townPlace("Harbor Museum", "Mill Town", 11.1, 21.1)],
    });
    const sessionId = await createSession();
    const result = await postPlan(sessionId, {
      tripRequest: "Take me to Harbor Museum",
      locationOn: true,
      currentLocation: gpsFix,
    });
    expect(result.status).toBe(200);
    expect(result.body.status).toBe("planned");
  });

  it("asks when the only destination hit is in another region", async () => {
    modelAdapter.complete.mockImplementation(async () =>
      JSON.stringify(namedPlan("current location", "Harbor Museum")),
    );
    mockPlanningAndPlaces({
      "harbor museum": [
        {
          name: "Harbor Museum",
          longitude: 50.1,
          latitude: 60.1,
          featureType: "poi",
          placeName: "Far Town",
          regionName: "Other Region",
          countryName: "Exampleland",
          countryCode: "EX",
        },
      ],
    });
    const sessionId = await createSession();
    const result = await postPlan(sessionId, {
      tripRequest: "Take me to Harbor Museum",
      locationOn: true,
      currentLocation: gpsFix,
    });
    expect(result.status).toBe(200);
    expect(result.body.status).toBe("clarification");
  });

  it("resolves a destination to the planning-area hit when a starting address is in another town", async () => {
    modelAdapter.complete.mockImplementation(async () =>
      JSON.stringify(namedPlan("10 Oak Road", "12 Cedar Street")),
    );
    mockPlanningAndPlaces(
      {
        "10 oak road": [townPlace("10 Oak Road", "Harbor City", 10.1, 20.1, "address")],
        "12 cedar street": [
          street("Harbor City", 10.2, 20.2),
          street("Mill Town", 11.1, 21.1),
        ],
      },
      "Mill Town",
    );
    const sessionId = await createSession();
    const result = await postPlan(sessionId, {
      tripRequest: "Drive from 10 Oak Road to 12 Cedar Street",
      locationOn: false,
      startingAddress: "10 Oak Road",
      planningArea: { municipality: "Mill Town" },
    });
    expect(result.status).toBe(200);
    expect(result.body.status).toBe("planned");
    expect((result.body.destination as { longitude: number }).longitude).toBe(
      11.1,
    );
  });

  it("resolves an origin to the starting-address town when no planning area is set", async () => {
    modelAdapter.complete.mockImplementation(async () =>
      JSON.stringify(namedPlan("12 Cedar Street", "Harbor Museum")),
    );
    mockPlanningAndPlaces({
      "10 oak road": [townPlace("10 Oak Road", "Harbor City", 10.1, 20.1, "address")],
      "12 cedar street": [
        street("Harbor City", 10.2, 20.2),
        street("Mill Town", 11.1, 21.1),
      ],
      "harbor museum": [townPlace("Harbor Museum", "Harbor City", 10.2, 20.2)],
    });
    const sessionId = await createSession();
    const result = await postPlan(sessionId, {
      tripRequest: "Drive from 12 Cedar Street to Harbor Museum",
      locationOn: false,
      startingAddress: "10 Oak Road",
    });
    expect(result.status).toBe(200);
    expect(result.body.status).toBe("planned");
    expect((result.body.origin as { longitude: number }).longitude).toBe(10.2);
  });

  it("returns a start-city question with no Mapbox calls when location is off and origin is current location", async () => {
    modelAdapter.complete.mockImplementation(async () =>
      JSON.stringify(
        cityQuestionPlan(
          "Which city should the trip start from?",
          "current location",
          "Harbor Museum",
        ),
      ),
    );
    const sessionId = await createSession();
    const result = await postPlan(sessionId, {
      tripRequest: "Take me to Harbor Museum",
      locationOn: false,
      planningArea: { municipality: "Harbor City" },
    });
    expect(result.status).toBe(200);
    expect(result.body).toEqual({
      status: "clarification",
      clarification: {
        question: "Which city should the trip start from?",
        options: ["Town A", "Town B"],
      },
    });
    expect(mapboxAdapter.geocodePlace).not.toHaveBeenCalled();
  });

  it.each([
    "Which province is Place A in?",
    "What city or town is Place A in?",
    "Which city, town, or region is Place A in?",
    "Is Place A in Town X?",
    "Where is Place A?",
    "Which city and province is Place A in?",
  ])("continues past the model question %s", async (question) => {
    modelAdapter.complete.mockImplementation(async () =>
      JSON.stringify(cityQuestionPlan(question, "current location", "Place A")),
    );
    mockPlanningAndPlaces({
      "place a": [townPlace("Place A", "Harbor City", 10.2, 20.2)],
    });
    const sessionId = await createSession();
    const result = await postPlan(sessionId, {
      tripRequest: "Take me to Place A",
      locationOn: true,
      currentLocation: gpsFix,
    });
    expect(result.status).toBe(200);
    expect(result.body.status).toBe("planned");
    expect(mapboxAdapter.geocodePlace).toHaveBeenCalled();
  });

  it.each([
    "Which city park did you mean for Place A?",
    "In which city park did you mean for Place A?",
    "In which town hall did you mean for Place A?",
    "What time do you need to arrive at Place B?",
    "Which city park is Place A?",
    "Which city hall is Place A?",
    "Which state park should Place A be?",
    "Which region of Place A do you want to visit?",
    "What town hall is Place A in?",
    "Which city is Place A in, and which stop comes first?",
  ])("stops on the model question %s without Mapbox calls", async (question) => {
    modelAdapter.complete.mockImplementation(async () =>
      JSON.stringify(cityQuestionPlan(question, "current location", "Place A")),
    );
    const sessionId = await createSession();
    const result = await postPlan(sessionId, {
      tripRequest: "Take me to Place A",
      locationOn: true,
      currentLocation: gpsFix,
    });
    expect(result.status).toBe(200);
    expect(result.body.status).toBe("clarification");
    expect(
      (result.body.clarification as { question: string }).question,
    ).toBe(question);
    expect(mapboxAdapter.geocodePlace).not.toHaveBeenCalled();
  });

  it("treats Harbourview Hotel with category hotel as a named place", async () => {
    modelAdapter.complete.mockImplementation(async () =>
      JSON.stringify(
        cityQuestionPlan(
          "Which city is Harbourview Hotel in?",
          "current location",
          "Harbourview Hotel",
          { destinationCategory: "hotel" },
        ),
      ),
    );
    mockPlanningAndPlaces({
      "harbourview hotel": [
        townPlace("Harbourview Hotel", "Harbor City", 10.2, 20.2),
      ],
    });
    const sessionId = await createSession();
    const result = await postPlan(sessionId, {
      tripRequest: "Take me to Harbourview Hotel",
      locationOn: true,
      currentLocation: gpsFix,
    });
    expect(result.status).toBe(200);
    expect(result.body.status).toBe("planned");
  });

  it("keeps a city question when a coffee shop is a category request", async () => {
    modelAdapter.complete.mockImplementation(async () =>
      JSON.stringify(
        cityQuestionPlan(
          "Which city is Place A in?",
          "current location",
          "Place A",
          {
            stops: [
              {
                queryText: "a coffee shop",
                category: "cafe",
                plannedDurationMin: null,
                kind: "waypoint",
              },
            ],
          },
        ),
      ),
    );
    const sessionId = await createSession();
    const result = await postPlan(sessionId, {
      tripRequest: "Take me to Place A and stop at a coffee shop",
      locationOn: true,
      currentLocation: gpsFix,
    });
    expect(result.status).toBe(200);
    expect(result.body.status).toBe("clarification");
    expect(mapboxAdapter.geocodePlace).not.toHaveBeenCalled();
  });

  it.each([
    ["Hotel Paradise", "hotel"],
    ["Park Place", "park"],
    ["Cafe Milano", "cafe"],
    ["Museum of the Sea", "museum"],
    ["The Rooms", "museum"],
    ["The Battery", "landmark"],
    ["Theatre Hill", "landmark"],
    ["Nearside Park", "park"],
    ["Anchorage Cafe", "cafe"],
    ["Anderson House", "museum"],
    ["Somerset Manor", "landmark"],
    ["Anywhere Fitness", "gym"],
  ])(
    "continues lookup for named place %s with category %s",
    async (placeName, category) => {
      modelAdapter.complete.mockImplementation(async () =>
        JSON.stringify(
          cityQuestionPlan(
            `Which city is ${placeName} in?`,
            "current location",
            placeName,
            { destinationCategory: category },
          ),
        ),
      );
      mockPlanningAndPlaces({
        [placeName.toLowerCase()]: [
          townPlace(placeName, "Harbor City", 10.2, 20.2),
        ],
      });
      const sessionId = await createSession();
      const result = await postPlan(sessionId, {
        tripRequest: `Take me to ${placeName}`,
        locationOn: true,
        currentLocation: gpsFix,
      });
      expect(result.status).toBe(200);
      expect(result.body.status).toBe("planned");
    },
  );

  it("still asks when location is off and no start is given", async () => {
    modelAdapter.complete.mockImplementation(async () =>
      JSON.stringify(
        cityQuestionPlan(
          "Where should the trip start?",
          "current location",
          "Place A",
        ),
      ),
    );
    const sessionId = await createSession();
    const result = await postPlan(sessionId, {
      tripRequest: "Take me to Place A",
      locationOn: false,
    });
    expect(result.status).toBe(200);
    expect(result.body.status).toBe("clarification");
    expect(mapboxAdapter.geocodePlace).not.toHaveBeenCalled();
  });

  it("still asks when a category stop has no named place", async () => {
    modelAdapter.complete.mockImplementation(async () =>
      JSON.stringify(
        cityQuestionPlan(
          "Which museum should this stop use?",
          "current location",
          "Place A",
          {
            stops: [
              {
                queryText: "the museum",
                category: "museum",
                plannedDurationMin: null,
                kind: "waypoint",
              },
            ],
          },
        ),
      ),
    );
    const sessionId = await createSession();
    const result = await postPlan(sessionId, {
      tripRequest: "Take me to Place A and stop at the museum",
      locationOn: true,
      currentLocation: gpsFix,
    });
    expect(result.status).toBe(200);
    expect(result.body.status).toBe("clarification");
    expect(mapboxAdapter.geocodePlace).not.toHaveBeenCalled();
  });

  it("does not bypass lookup when a stop is a grocery store near a named place", async () => {
    modelAdapter.complete.mockImplementation(async () =>
      JSON.stringify(
        cityQuestionPlan(
          "Which city is Place A in?",
          "current location",
          "Place A",
          {
            stops: [
              {
                queryText: "a grocery store near Harbourview Hotel",
                category: "grocery",
                plannedDurationMin: null,
                kind: "waypoint",
              },
            ],
          },
        ),
      ),
    );
    const sessionId = await createSession();
    const result = await postPlan(sessionId, {
      tripRequest:
        "Take me to Place A and stop at a grocery store near Harbourview Hotel",
      locationOn: true,
      currentLocation: gpsFix,
    });
    expect(result.status).toBe(200);
    expect(result.body.status).toBe("clarification");
    expect(mapboxAdapter.geocodePlace).not.toHaveBeenCalled();
  });

  it("does not send coordinates or planning-area labels to the model", async () => {
    modelAdapter.complete.mockImplementation(async () =>
      JSON.stringify(namedPlan("current location", "Harbor Museum")),
    );
    mockPlanningAndPlaces({
      "harbor museum": [townPlace("Harbor Museum", "Harbor City", 10.2, 20.2)],
    });
    const sessionId = await createSession();
    await postPlan(sessionId, {
      tripRequest: "Take me to Harbor Museum",
      locationOn: true,
      currentLocation: gpsFix,
    });
    expect(JSON.stringify(modelAdapter.complete.mock.calls[0]?.[0])).not.toMatch(
      /latitude|longitude|planningArea|municipality/,
    );
  });

  it("resolves the Harbor Mall to Harbor Mall in the active area", async () => {
    modelAdapter.complete.mockImplementation(async () =>
      JSON.stringify(namedPlan("current location", "the Harbor Mall")),
    );
    mockPlanningAndPlaces({
      "the harbor mall": [townPlace("Harbor Mall", "Harbor City", 10.2, 20.2)],
    });
    const sessionId = await createSession();
    const result = await postPlan(sessionId, {
      tripRequest: "Take me to the Harbor Mall",
      locationOn: true,
      currentLocation: gpsFix,
      planningArea: { municipality: "Harbor City" },
    });
    expect(result.status).toBe(200);
    expect(result.body.status).toBe("planned");
    expect((result.body.destination as { name: string }).name).toBe("Harbor Mall");
  });

  it("resolves Harbor Mall to The Harbor Mall in the active area", async () => {
    modelAdapter.complete.mockImplementation(async () =>
      JSON.stringify(namedPlan("current location", "Harbor Mall")),
    );
    mockPlanningAndPlaces({
      "harbor mall": [townPlace("The Harbor Mall", "Harbor City", 10.2, 20.2)],
    });
    const sessionId = await createSession();
    const result = await postPlan(sessionId, {
      tripRequest: "Take me to Harbor Mall",
      locationOn: true,
      currentLocation: gpsFix,
      planningArea: { municipality: "Harbor City" },
    });
    expect(result.status).toBe(200);
    expect(result.body.status).toBe("planned");
    expect((result.body.destination as { name: string }).name).toBe(
      "The Harbor Mall",
    );
  });

  it("still resolves The Rooms and Rooms in the active area", async () => {
    modelAdapter.complete.mockImplementation(async () =>
      JSON.stringify(namedPlan("current location", "Rooms")),
    );
    mockPlanningAndPlaces({
      rooms: [townPlace("The Rooms", "Harbor City", 10.2, 20.2)],
    });
    const sessionId = await createSession();
    const roomsResult = await postPlan(sessionId, {
      tripRequest: "Take me to Rooms",
      locationOn: true,
      currentLocation: gpsFix,
      planningArea: { municipality: "Harbor City" },
    });
    expect(roomsResult.status).toBe(200);
    expect(roomsResult.body.status).toBe("planned");
    expect((roomsResult.body.destination as { name: string }).name).toBe(
      "The Rooms",
    );

    modelAdapter.complete.mockImplementation(async () =>
      JSON.stringify(namedPlan("current location", "The Battery")),
    );
    mockPlanningAndPlaces({
      "the battery": [townPlace("Battery", "Harbor City", 10.2, 20.2)],
    });
    const batteryResult = await postPlan(sessionId, {
      tripRequest: "Take me to The Battery",
      locationOn: true,
      currentLocation: gpsFix,
      planningArea: { municipality: "Harbor City" },
    });
    expect(batteryResult.status).toBe(200);
    expect(batteryResult.body.status).toBe("planned");
    expect((batteryResult.body.destination as { name: string }).name).toBe(
      "Battery",
    );
  });

  it("does not match a bare the query or offer unrelated hits", async () => {
    modelAdapter.complete.mockImplementation(async () =>
      JSON.stringify(namedPlan("current location", "the")),
    );
    mockPlanningAndPlaces({
      the: [
        townPlace("The Rooms", "Harbor City", 10.2, 20.2),
        townPlace("Harbor Observation Deck", "Harbor City", 10.2, 20.2),
      ],
    });
    const sessionId = await createSession();
    const result = await postPlan(sessionId, {
      tripRequest: "Take me to the",
      locationOn: true,
      currentLocation: gpsFix,
      planningArea: { municipality: "Harbor City" },
    });
    expect(result.status).toBe(200);
    expect(result.body.status).toBe("clarification");
    const clarification = result.body.clarification as {
      options: string[];
    };
    expect(clarification.options).toEqual(["I will type the place name"]);
  });

  it("offers a verified in-area shorthand hit as confirmation without resolving", async () => {
    modelAdapter.complete.mockImplementation(async () =>
      JSON.stringify(namedPlan("current location", "North Lookout")),
    );
    mockPlanningAndPlaces({
      "north lookout": [
        townPlace("Harbor Observation Deck", "Harbor City", 10.2, 20.2),
      ],
    });
    const sessionId = await createSession();
    const result = await postPlan(sessionId, {
      tripRequest: "Take me to North Lookout",
      locationOn: true,
      currentLocation: gpsFix,
      planningArea: { municipality: "Harbor City" },
    });
    expect(result.status).toBe(200);
    expect(result.body.status).toBe("clarification");
    const clarification = result.body.clarification as {
      question: string;
      options: string[];
    };
    expect(clarification.question).toMatch(/^Please confirm the place/);
    expect(clarification.options.join(" ")).toContain("Harbor Observation Deck");
    expect(clarification.options).toContain("I will type the place name");
    expect(mapboxAdapter.computeRoute).not.toHaveBeenCalled();
  });

  function millTownTripPlaces(cedarHits: Place[]): Record<string, Place[]> {
    return {
      "mill town": [areaPlace("Mill Town", 11.1, 21.1)],
      "12 cedar street": cedarHits,
      "12 cedar street, ridge town": cedarHits,
    };
  }

  function cedarGeocodeCalls(): number {
    return vi
      .mocked(mapboxAdapter.geocodePlace)
      .mock.calls.filter(
        ([query]) => query.trim().toLowerCase() === "12 cedar street",
      ).length;
  }

  function expectWhichCedarClarification(body: Record<string, unknown>) {
    expect(body.status).toBe("clarification");
    expect(body).not.toHaveProperty("noActiveMunicipalityMatch");
    const clarification = body.clarification as {
      question: string;
      options: string[];
    };
    expect(clarification).not.toHaveProperty("noActiveMunicipalityMatch");
    expect(clarification.question).toBe(
      'Which place did you mean for "12 Cedar Street"?',
    );
  }

  it("falls back to the GPS municipality when the origin town has no exact street hit", async () => {
    modelAdapter.complete.mockImplementation(async () =>
      JSON.stringify(namedPlan("Mill Town", "12 Cedar Street")),
    );
    mockPlanningAndPlaces(
      millTownTripPlaces([
        street("Harbor City", 10.2, 20.2),
        street("Ridge Town", 12.1, 22.1),
      ]),
    );
    const sessionId = await createSession();
    const result = await postPlan(sessionId, {
      tripRequest: "Drive from Mill Town to 12 Cedar Street",
      locationOn: true,
      currentLocation: gpsFix,
    });
    expect(result.status).toBe(200);
    expect(result.body.status).toBe("planned");
    expect((result.body.destination as { longitude: number }).longitude).toBe(
      10.2,
    );
    expect(cedarGeocodeCalls()).toBe(1);
    expect(JSON.stringify(modelAdapter.complete.mock.calls[0]?.[0])).not.toMatch(
      /latitude|longitude|planningArea|municipality/,
    );
  });

  it("collapses overlapping exact street hits in the origin municipality", async () => {
    modelAdapter.complete.mockImplementation(async () =>
      JSON.stringify(namedPlan("Mill Town", "12 Cedar Street")),
    );
    mockPlanningAndPlaces(
      millTownTripPlaces([
        {
          ...street("Mill Town", 11.1, 21.1),
          neighborhoodName: "North End",
        },
        {
          ...street("Mill Town", 11.2, 21.2),
          neighborhoodName: "South End",
        },
        street("Harbor City", 10.2, 20.2),
      ]),
    );
    const sessionId = await createSession();
    const result = await postPlan(sessionId, {
      tripRequest: "Drive from Mill Town to 12 Cedar Street",
      locationOn: true,
      currentLocation: gpsFix,
    });
    expect(result.status).toBe(200);
    expect(result.body.status).toBe("planned");
    expect((result.body.destination as { longitude: number }).longitude).toBe(
      11.1,
    );
  });

  it("keeps the original clarification when the GPS municipality is not uniquely decisive", async () => {
    const sessionId = await createSession();
    modelAdapter.complete.mockImplementation(async () =>
      JSON.stringify(namedPlan("Mill Town", "12 Cedar Street")),
    );

    mockPlanningAndPlaces(
      millTownTripPlaces([
        street("Ridge Town", 12.1, 22.1),
        street("Lakeside", 30.1, 40.2),
      ]),
    );
    const noHarborHit = await postPlan(sessionId, {
      tripRequest: "Drive from Mill Town to 12 Cedar Street",
      locationOn: true,
      currentLocation: gpsFix,
    });
    expect(noHarborHit.status).toBe(200);
    expectWhichCedarClarification(noHarborHit.body);

    mockPlanningAndPlaces(
      millTownTripPlaces([
        {
          ...townPlace("12 Cedar Street", "Harbor City", 10.2, 20.2),
          fullAddress: "12 Cedar Street, Harbor City, Coast Region, Exampleland",
          neighborhoodName: "North End",
        },
        {
          ...townPlace("12 Cedar Street", "Harbor City", 10.3, 20.3),
          fullAddress: "40 Cedar Street, Harbor City, Coast Region, Exampleland",
          neighborhoodName: "South End",
        },
        street("Ridge Town", 12.1, 22.1),
      ]),
    );
    const twoHarborHits = await postPlan(sessionId, {
      tripRequest: "Drive from Mill Town to 12 Cedar Street",
      locationOn: true,
      currentLocation: gpsFix,
    });
    expect(twoHarborHits.status).toBe(200);
    expectWhichCedarClarification(twoHarborHits.body);
    expect(mapboxAdapter.computeRoute).not.toHaveBeenCalled();
  });

  it("does not fall back to the GPS municipality when a manual area or starting address is set", async () => {
    const sessionId = await createSession();
    modelAdapter.complete.mockImplementation(async () =>
      JSON.stringify(namedPlan("Mill Town", "12 Cedar Street")),
    );
    const happyPathHits = [
      street("Harbor City", 10.2, 20.2),
      street("Ridge Town", 12.1, 22.1),
    ];

    mockPlanningAndPlaces(millTownTripPlaces(happyPathHits), "Mill Town");
    const planningAreaResult = await postPlan(sessionId, {
      tripRequest: "Drive from Mill Town to 12 Cedar Street",
      locationOn: true,
      currentLocation: gpsFix,
      planningArea: { municipality: "Mill Town" },
    });
    expect(planningAreaResult.status).toBe(200);
    expectWhichCedarClarification(planningAreaResult.body);

    mockPlanningAndPlaces(millTownTripPlaces(happyPathHits));
    const startingAddressResult = await postPlan(sessionId, {
      tripRequest: "Drive from Mill Town to 12 Cedar Street",
      locationOn: true,
      currentLocation: gpsFix,
      startingAddress: "Mill Town",
    });
    expect(startingAddressResult.status).toBe(200);
    expectWhichCedarClarification(startingAddressResult.body);
    expect(mapboxAdapter.computeRoute).not.toHaveBeenCalled();
  });

  it("does not fall back to the GPS municipality for a qualified stop query", async () => {
    modelAdapter.complete.mockImplementation(async () =>
      JSON.stringify(namedPlan("Mill Town", "12 Cedar Street, Ridge Town")),
    );
    mockPlanningAndPlaces(
      millTownTripPlaces([
        street("Harbor City", 10.2, 20.2),
        street("Ridge Town", 12.1, 22.1),
      ]),
    );
    const sessionId = await createSession();
    const result = await postPlan(sessionId, {
      tripRequest: "Drive from Mill Town to 12 Cedar Street, Ridge Town",
      locationOn: true,
      currentLocation: gpsFix,
    });
    expect(result.status).toBe(200);
    if (result.body.status === "planned") {
      expect((result.body.destination as { longitude: number }).longitude).toBe(
        12.1,
      );
    } else {
      expect(result.body.status).toBe("clarification");
      expect(
        (result.body.clarification as { question: string }).question,
      ).toContain("12 Cedar Street, Ridge Town");
    }
    expect(
      (result.body.destination as { longitude?: number } | undefined)?.longitude,
    ).not.toBe(10.2);
  });

  it("keeps the original clarification when GPS geography is unavailable", async () => {
    const sessionId = await createSession();
    modelAdapter.complete.mockImplementation(async () =>
      JSON.stringify(namedPlan("Mill Town", "12 Cedar Street")),
    );
    mockPlanningAndPlaces(
      millTownTripPlaces([
        street("Harbor City", 10.2, 20.2),
        street("Ridge Town", 12.1, 22.1),
      ]),
    );
    vi.mocked(mapboxAdapter.reverseGeocode).mockImplementation(
      async (coordinates) => {
        if (
          coordinates.longitude === gpsFix.longitude &&
          coordinates.latitude === gpsFix.latitude
        ) {
          throw new Error("GPS reverse failed");
        }
        const area = reverseAreas.get(reverseKey(coordinates));
        if (!area) {
          throw new Error(`Unmapped reverse ${reverseKey(coordinates)}`);
        }
        return area;
      },
    );
    const reverseFailed = await postPlan(sessionId, {
      tripRequest: "Drive from Mill Town to 12 Cedar Street",
      locationOn: true,
      currentLocation: gpsFix,
    });
    expect(reverseFailed.status).toBe(200);
    expectWhichCedarClarification(reverseFailed.body);

    const budgetHits: Place[] = [
      { name: "12 Cedar Street", longitude: 12.1, latitude: 22.1, featureType: "address" },
      { name: "12 Cedar Street", longitude: 30.1, latitude: 40.2, featureType: "address" },
      { name: "12 Cedar Street", longitude: 50.1, latitude: 60.1, featureType: "address" },
      { name: "12 Cedar Street", longitude: 13.1, latitude: 23.1, featureType: "address" },
      { name: "12 Cedar Street", longitude: 14.1, latitude: 24.1, featureType: "address" },
      { name: "12 Cedar Street", longitude: 15.1, latitude: 25.1, featureType: "address" },
      { name: "12 Cedar Street", longitude: 16.1, latitude: 26.1, featureType: "address" },
      { name: "12 Cedar Street", longitude: 17.1, latitude: 27.1, featureType: "address" },
    ];
    const budgetAreas = new Map<string, GeographicArea>([
      [reverseKey({ longitude: 12.1, latitude: 22.1 }), ridgeArea],
      [
        reverseKey({ longitude: 30.1, latitude: 40.2 }),
        { municipality: "Lakeside", ...coast },
      ],
      [
        reverseKey({ longitude: 50.1, latitude: 60.1 }),
        {
          municipality: "Far Town",
          regionName: "Other Region",
          countryName: "Exampleland",
          countryCode: "EX",
        },
      ],
      [
        reverseKey({ longitude: 13.1, latitude: 23.1 }),
        { municipality: "Hill Town", ...coast },
      ],
      [
        reverseKey({ longitude: 14.1, latitude: 24.1 }),
        { municipality: "Bay Town", ...coast },
      ],
      [
        reverseKey({ longitude: 15.1, latitude: 25.1 }),
        { municipality: "Cove Town", ...coast },
      ],
      [
        reverseKey({ longitude: 16.1, latitude: 26.1 }),
        { municipality: "Glen Town", ...coast },
      ],
      [
        reverseKey({ longitude: 17.1, latitude: 27.1 }),
        { municipality: "Park Town", ...coast },
      ],
    ]);
    mockPlanningAndPlaces(millTownTripPlaces(budgetHits));
    vi.mocked(mapboxAdapter.reverseGeocode).mockImplementation(
      async (coordinates) => {
        const area =
          budgetAreas.get(reverseKey(coordinates)) ??
          reverseAreas.get(reverseKey(coordinates));
        if (!area) {
          throw new Error(`Unmapped reverse ${reverseKey(coordinates)}`);
        }
        return area;
      },
    );
    const budgetExhausted = await postPlan(sessionId, {
      tripRequest: "Drive from Mill Town to 12 Cedar Street",
      locationOn: true,
      currentLocation: gpsFix,
    });
    expect(budgetExhausted.status).toBe(200);
    expect(budgetExhausted.body.status).toBe("clarification");
    expect(budgetExhausted.body).not.toHaveProperty("noActiveMunicipalityMatch");
    expect(mapboxAdapter.computeRoute).not.toHaveBeenCalled();
  });
});
