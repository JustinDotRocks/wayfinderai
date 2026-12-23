import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { createApp as CreateApp } from "../server/src/app.ts";
import {
  MapboxAdapterError,
  type MapboxAdapter,
  type Place,
  type Route,
} from "../server/src/maps/index.ts";
import {
  ModelAdapterError,
  type ModelAdapter,
} from "../server/src/models/index.ts";
import { OrchestratorError } from "../server/src/orchestrator/errors.ts";
import { describePlanFailure } from "../server/src/orchestrator/planFailure.ts";
import { parseTripPlan, type TripPlan } from "../server/src/orchestrator/index.ts";
import { ToolRegistryError } from "../server/src/tools/errors.ts";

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

const route: Route = {
  distanceMeters: 1200,
  durationSeconds: 180,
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

function completePlan(): TripPlan {
  return parseTripPlan({
    objective: "fastest",
    origin: { queryText: "downtown", category: null },
    destination: { queryText: "Signal Hill", category: "landmark" },
    stops: [],
    constraints: [],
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

describe("describePlanFailure", () => {
  it("maps a model timeout", () => {
    expect(
      describePlanFailure(new ModelAdapterError("timeout", "OpenAI timed out")),
    ).toEqual({
      status: 504,
      body: {
        error: "The planner took too long. Please try again.",
        code: "model_timeout",
        retryable: true,
      },
    });
  });

  it("maps a model provider error", () => {
    expect(
      describePlanFailure(
        new ModelAdapterError("provider_error", "OpenAI request failed"),
      ),
    ).toEqual({
      status: 502,
      body: {
        error: "The planner is unavailable right now. Please try again.",
        code: "model_unavailable",
        retryable: true,
      },
    });
  });

  it("maps invalid model JSON", () => {
    expect(
      describePlanFailure(
        new OrchestratorError("invalid_model_json", "Model reply was not valid JSON"),
      ),
    ).toEqual({
      status: 502,
      body: {
        error: "The planner returned a plan we could not use. Please try again.",
        code: "invalid_plan",
        retryable: true,
      },
    });
  });

  it("maps an invalid model plan", () => {
    expect(
      describePlanFailure(
        new OrchestratorError(
          "invalid_model_plan",
          "Model reply did not match the trip plan schema",
        ),
      ),
    ).toEqual({
      status: 502,
      body: {
        error: "The planner returned a plan we could not use. Please try again.",
        code: "invalid_plan",
        retryable: true,
      },
    });
  });

  it("maps a Mapbox timeout", () => {
    expect(
      describePlanFailure(
        new MapboxAdapterError("timeout", "Mapbox request timed out"),
      ),
    ).toEqual({
      status: 504,
      body: {
        error: "The map service took too long. Please try again.",
        code: "maps_timeout",
        retryable: true,
      },
    });
  });

  it("maps a Mapbox error", () => {
    expect(
      describePlanFailure(
        new MapboxAdapterError("mapbox_error", "Mapbox request failed"),
      ),
    ).toEqual({
      status: 502,
      body: {
        error: "The map service is unavailable right now. Please try again.",
        code: "maps_unavailable",
        retryable: true,
      },
    });
  });

  it("maps a missing place", () => {
    expect(
      describePlanFailure(
        new ToolRegistryError("place_not_found", "Place was not found"),
      ),
    ).toEqual({
      status: 422,
      body: {
        error: "We could not find one of those places. Try a more specific name.",
        code: "place_not_found",
        retryable: false,
      },
    });
  });

  it("maps anything else to plan_failed without copying the error message", () => {
    const failure = describePlanFailure(
      new Error("upstream failed with sk-secret"),
    );
    expect(failure).toEqual({
      status: 502,
      body: {
        error: "Plan request failed",
        code: "plan_failed",
        retryable: false,
      },
    });
    expect(JSON.stringify(failure.body)).not.toContain("sk-secret");
  });
});

describe("POST /api/trips/plan structured failures", () => {
  let prisma: typeof import("../server/src/db/prisma").prisma;
  let createApp: typeof CreateApp;
  let server: ReturnType<ReturnType<typeof CreateApp>["listen"]>;
  let baseUrl = "";
  let modelAdapter: ModelAdapter & {
    complete: ReturnType<typeof vi.fn<ModelAdapter["complete"]>>;
  };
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

    modelAdapter = {
      complete: vi.fn<ModelAdapter["complete"]>(async () =>
        JSON.stringify(completePlan()),
      ),
    };
    mapboxAdapter = {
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

    const app = createApp({ modelAdapter, mapboxAdapter });
    server = app.listen(0);
    await new Promise<void>((resolveListening, reject) => {
      server.once("listening", () => resolveListening());
      server.once("error", reject);
    });

    const address = server.address();
    if (!address || typeof address === "string") {
      throw new Error("Expected the plan failure test server to bind a TCP port");
    }

    baseUrl = `http://127.0.0.1:${address.port}`;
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

  async function postPlan(sessionId: string) {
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
    return {
      status: response.status,
      body: (await response.json()) as Record<string, unknown>,
    };
  }

  it("returns structured retryable errors for a model timeout and a Mapbox error", async () => {
    modelAdapter.complete.mockImplementation(async () => {
      throw new ModelAdapterError("timeout", "OpenAI request timed out");
    });
    const timeoutSessionId = await createSession();
    const timeoutResult = await postPlan(timeoutSessionId);

    expect(timeoutResult.status).toBe(504);
    expect(timeoutResult.body).toEqual({
      error: "The planner took too long. Please try again.",
      code: "model_timeout",
      retryable: true,
    });

    modelAdapter.complete.mockImplementation(async () =>
      JSON.stringify(completePlan()),
    );
    vi.mocked(mapboxAdapter.geocodePlace).mockImplementation(async () => {
      throw new MapboxAdapterError("mapbox_error", "Mapbox request failed");
    });
    const mapboxSessionId = await createSession();
    const mapboxResult = await postPlan(mapboxSessionId);

    expect(mapboxResult.status).toBe(502);
    expect(mapboxResult.body).toEqual({
      error: "The map service is unavailable right now. Please try again.",
      code: "maps_unavailable",
      retryable: true,
    });
  });
});
