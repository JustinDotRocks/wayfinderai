import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import express from "express";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { MapboxAdapter, Place, Route } from "../server/src/maps/index.ts";
import { createRateLimit } from "../server/src/middleware/rateLimit.ts";
import "../server/src/middleware/session.ts";
import type { ModelAdapter } from "../server/src/models/index.ts";
import type { createApp as CreateApp } from "../server/src/app.ts";
import {
  parseTripPlan,
  type TripPlan,
} from "../server/src/orchestrator/index.ts";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const RATE_LIMIT_ERROR = "Too many plan requests. Try again shortly.";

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

function simplePlan(): TripPlan {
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

function createMockModel(reply: TripPlan): ModelAdapter {
  return {
    complete: vi.fn(async () => JSON.stringify(reply)),
  };
}

function createMockMapbox(): MapboxAdapter {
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

async function listen(app: ReturnType<typeof express>) {
  const server = app.listen(0);
  await new Promise<void>((resolveListening, reject) => {
    server.once("listening", () => resolveListening());
    server.once("error", reject);
  });
  const address = server.address();
  if (!address || typeof address === "string") {
    throw new Error("Expected the rate-limit test server to bind a TCP port");
  }
  return {
    server,
    baseUrl: `http://127.0.0.1:${address.port}`,
  };
}

async function closeServer(
  server: ReturnType<ReturnType<typeof express>["listen"]>,
) {
  await new Promise<void>((resolveClose, reject) => {
    server.close((error) => {
      if (error) {
        reject(error);
        return;
      }
      resolveClose();
    });
  });
}

describe("createRateLimit", () => {
  async function withLimiter(
    options: { limit: number; windowMs: number; now: () => number },
    run: (baseUrl: string) => Promise<void>,
  ) {
    const app = express();
    app.use((req, _res, next) => {
      const sessionId = req.header("x-test-session");
      if (sessionId) {
        req.sessionId = sessionId;
      }
      next();
    });
    app.post("/limited", createRateLimit(options), (_req, res) => {
      res.status(200).json({ ok: true });
    });
    const { server, baseUrl } = await listen(app);
    try {
      await run(baseUrl);
    } finally {
      await closeServer(server);
    }
  }

  async function postLimited(baseUrl: string, sessionId: string) {
    return fetch(`${baseUrl}/limited`, {
      method: "POST",
      headers: { "x-test-session": sessionId },
    });
  }

  it("allows limit calls for one key", async () => {
    const now = () => 1_000_000;
    await withLimiter({ limit: 2, windowMs: 60_000, now }, async (baseUrl) => {
      const first = await postLimited(baseUrl, "session-a");
      const second = await postLimited(baseUrl, "session-a");

      expect(first.status).toBe(200);
      expect(second.status).toBe(200);
    });
  });

  it("returns 429 with Retry-After after the limit", async () => {
    let current = 1_000_000;
    const now = () => current;
    await withLimiter({ limit: 2, windowMs: 60_000, now }, async (baseUrl) => {
      await postLimited(baseUrl, "session-a");
      await postLimited(baseUrl, "session-a");
      current = 1_000_500;

      const limited = await postLimited(baseUrl, "session-a");
      const body: unknown = await limited.json();
      const retryAfter = limited.headers.get("retry-after");

      expect(limited.status).toBe(429);
      expect(body).toEqual({
        error: RATE_LIMIT_ERROR,
        code: "rate_limited",
        retryAfterSeconds: 60,
      });
      expect(retryAfter).toBe("60");
      expect(Number(retryAfter)).toBeGreaterThanOrEqual(1);
      expect(Number.isInteger(Number(retryAfter))).toBe(true);
    });
  });

  it("allows the same key again after the window resets", async () => {
    let current = 1_000_000;
    const now = () => current;
    await withLimiter({ limit: 1, windowMs: 60_000, now }, async (baseUrl) => {
      const first = await postLimited(baseUrl, "session-a");
      const blocked = await postLimited(baseUrl, "session-a");
      current = 1_060_000;
      const afterReset = await postLimited(baseUrl, "session-a");

      expect(first.status).toBe(200);
      expect(blocked.status).toBe(429);
      expect(afterReset.status).toBe(200);
    });
  });

  it("counts two keys separately", async () => {
    const now = () => 1_000_000;
    await withLimiter({ limit: 1, windowMs: 60_000, now }, async (baseUrl) => {
      const firstA = await postLimited(baseUrl, "session-a");
      const firstB = await postLimited(baseUrl, "session-b");
      const secondA = await postLimited(baseUrl, "session-a");
      const secondB = await postLimited(baseUrl, "session-b");

      expect(firstA.status).toBe(200);
      expect(firstB.status).toBe(200);
      expect(secondA.status).toBe(429);
      expect(secondB.status).toBe(429);
    });
  });
});

describe("POST /api/trips/plan rate limit", () => {
  let prisma: typeof import("../server/src/db/prisma").prisma;
  let createApp: typeof CreateApp;
  let server: ReturnType<ReturnType<typeof CreateApp>["listen"]>;
  let baseUrl = "";
  const createdSessionIds: string[] = [];

  beforeAll(async () => {
    loadLocalEnv();
    ({ prisma } = await import("../server/src/db/prisma"));
    ({ createApp } = await import("../server/src/app.ts"));

    const app = createApp({
      modelAdapter: createMockModel(simplePlan()),
      mapboxAdapter: createMockMapbox(),
      planRateLimit: { limit: 2, windowMs: 60_000 },
    });
    server = app.listen(0);
    await new Promise<void>((resolveListening, reject) => {
      server.once("listening", () => resolveListening());
      server.once("error", reject);
    });

    const address = server.address();
    if (!address || typeof address === "string") {
      throw new Error("Expected the plan rate-limit test server to bind a TCP port");
    }

    baseUrl = `http://127.0.0.1:${address.port}`;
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

  async function postPlan(sessionId: string) {
    return fetch(`${baseUrl}/api/trips/plan`, {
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
  }

  it("limits one session and leaves a second session unlimited", async () => {
    const firstSession = await createSession();
    const secondSession = await createSession();

    const first = await postPlan(firstSession);
    const second = await postPlan(firstSession);
    const third = await postPlan(firstSession);
    const thirdBody: unknown = await third.json();
    const otherSession = await postPlan(secondSession);

    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(third.status).toBe(429);
    expect(thirdBody).toEqual({
      error: RATE_LIMIT_ERROR,
      code: "rate_limited",
      retryAfterSeconds: expect.any(Number),
    });
    expect(third.headers.get("retry-after")).toMatch(/^[1-9]\d*$/);
    expect(otherSession.status).toBe(200);
  });
});
