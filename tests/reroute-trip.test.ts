import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { createApp as CreateApp } from "../server/src/app.ts";
import {
  MapboxAdapterError,
  type MapboxAdapter,
  type Route,
} from "../server/src/maps/index.ts";
import { describePlanFailure } from "../server/src/orchestrator/planFailure.ts";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const currentLocation = { latitude: 47.56, longitude: -52.71 };
const remainingPoint = { latitude: 47.5707, longitude: -52.6814 };

const reroutedRoute: Route = {
  distanceMeters: 1800,
  durationSeconds: 240,
  geometry: [
    { longitude: -52.705, latitude: 47.561 },
    { longitude: -52.6814, latitude: 47.5707 },
  ],
  legs: [{ distanceMeters: 1800, durationSeconds: 240 }],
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

function validBody() {
  return {
    currentLocation,
    remaining: [remainingPoint],
  };
}

describe("reroute trip route", () => {
  let prisma: typeof import("../server/src/db/prisma").prisma;
  let createApp: typeof CreateApp;
  let server: ReturnType<ReturnType<typeof CreateApp>["listen"]>;
  let baseUrl = "";
  let mapboxAdapter: MapboxAdapter;
  const createdSessionIds: string[] = [];

  beforeAll(async () => {
    loadLocalEnv();
    ({ prisma } = await import("../server/src/db/prisma"));
    ({ createApp } = await import("../server/src/app.ts"));

    mapboxAdapter = {
      geocodePlace: vi.fn(async () => []),
      searchNearbyPlaces: vi.fn(async () => []),
      reverseGeocode: vi.fn(async () => null),
      computeRoute: vi.fn(async () => reroutedRoute),
    };

    const app = createApp({ mapboxAdapter });
    server = app.listen(0);
    await new Promise<void>((resolveListening, reject) => {
      server.once("listening", () => resolveListening());
      server.once("error", reject);
    });

    const address = server.address();
    if (!address || typeof address === "string") {
      throw new Error("Expected the reroute trip test server to bind a TCP port");
    }

    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  afterAll(async () => {
    if (createdSessionIds.length > 0) {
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

  async function seedTrip(input: {
    sessionId: string;
    originalRequest: string;
    status?: "draft" | "confirmed" | "cancelled";
  }) {
    return prisma.trip.create({
      data: {
        sessionId: input.sessionId,
        originalRequest: input.originalRequest,
        objective: "fastest",
        status: input.status ?? "draft",
        stops: {
          create: [
            { position: 0, kind: "origin", queryText: "downtown" },
            { position: 1, kind: "destination", queryText: "Signal Hill" },
          ],
        },
      },
    });
  }

  async function rerouteTrip(
    sessionId: string | null,
    tripId: string,
    body: unknown = validBody(),
  ) {
    return fetch(`${baseUrl}/api/trips/${tripId}/reroute`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(sessionId ? { Cookie: `session_id=${sessionId}` } : {}),
      },
      body: JSON.stringify(body),
    });
  }

  it("reroutes an owned confirmed trip and stores one rerouted event", async () => {
    vi.mocked(mapboxAdapter.computeRoute).mockClear();
    vi.mocked(mapboxAdapter.computeRoute).mockImplementation(
      async () => reroutedRoute,
    );

    const sessionId = await createSession();
    const trip = await seedTrip({
      sessionId,
      originalRequest: "Drive from downtown to Signal Hill.",
      status: "confirmed",
    });

    const response = await rerouteTrip(sessionId, trip.id);
    const body: unknown = await response.json();

    expect(response.status).toBe(200);
    expect(body).toEqual({
      route: {
        geometry: reroutedRoute.geometry,
        distanceMeters: reroutedRoute.distanceMeters,
        durationSeconds: reroutedRoute.durationSeconds,
      },
    });
    expect(mapboxAdapter.computeRoute).toHaveBeenCalledTimes(1);
    expect(mapboxAdapter.computeRoute).toHaveBeenCalledWith([
      { longitude: currentLocation.longitude, latitude: currentLocation.latitude },
      { longitude: remainingPoint.longitude, latitude: remainingPoint.latitude },
    ]);

    const reroutedEvents = await prisma.tripEvent.findMany({
      where: { tripId: trip.id, type: "rerouted" },
    });
    expect(reroutedEvents).toHaveLength(1);
    expect(reroutedEvents[0]?.detailJson).toEqual({});
    expect(JSON.stringify(reroutedEvents[0]?.detailJson)).not.toMatch(
      /latitude|longitude|47\.|52\./,
    );
  });

  it("returns 404 when another session reroutes a trip it does not own", async () => {
    const ownerSessionId = await createSession();
    const otherSessionId = await createSession();
    const trip = await seedTrip({
      sessionId: ownerSessionId,
      originalRequest: "owner trip",
      status: "confirmed",
    });

    const response = await rerouteTrip(otherSessionId, trip.id);
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: "Trip not found" });
    expect(
      await prisma.tripEvent.count({
        where: { tripId: trip.id, type: "rerouted" },
      }),
    ).toBe(0);
  });

  it("returns 404 for a bad uuid", async () => {
    const sessionId = await createSession();
    const response = await rerouteTrip(sessionId, "not-a-uuid");
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: "Trip not found" });
  });

  it("returns 409 for a draft trip", async () => {
    const sessionId = await createSession();
    const trip = await seedTrip({
      sessionId,
      originalRequest: "draft trip",
      status: "draft",
    });

    const response = await rerouteTrip(sessionId, trip.id);
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ error: "Trip is not confirmed" });
    expect(
      await prisma.tripEvent.count({
        where: { tripId: trip.id, type: "rerouted" },
      }),
    ).toBe(0);
  });

  it("returns 400 for latitude or longitude out of range", async () => {
    const sessionId = await createSession();
    const trip = await seedTrip({
      sessionId,
      originalRequest: "confirmed trip",
      status: "confirmed",
    });

    const latitudeResponse = await rerouteTrip(sessionId, trip.id, {
      currentLocation: { latitude: 91, longitude: -52.71 },
      remaining: [remainingPoint],
    });
    expect(latitudeResponse.status).toBe(400);
    expect(await latitudeResponse.json()).toEqual({
      error: "Invalid reroute request",
    });

    const longitudeResponse = await rerouteTrip(sessionId, trip.id, {
      currentLocation: { latitude: 47.56, longitude: -181 },
      remaining: [remainingPoint],
    });
    expect(longitudeResponse.status).toBe(400);
    expect(await longitudeResponse.json()).toEqual({
      error: "Invalid reroute request",
    });
  });

  it("returns 400 for more than 5 remaining points", async () => {
    const sessionId = await createSession();
    const trip = await seedTrip({
      sessionId,
      originalRequest: "confirmed trip",
      status: "confirmed",
    });

    const response = await rerouteTrip(sessionId, trip.id, {
      currentLocation,
      remaining: [
        remainingPoint,
        remainingPoint,
        remainingPoint,
        remainingPoint,
        remainingPoint,
        remainingPoint,
      ],
    });
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "Invalid reroute request" });
  });

  it("returns 401 when the session cookie is missing", async () => {
    const missingId = "11111111-1111-4111-8111-111111111111";
    const response = await rerouteTrip(null, missingId);
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: "Session required" });
  });

  it("maps a Mapbox failure and does not store a rerouted event", async () => {
    const timeout = new MapboxAdapterError("timeout", "Mapbox request timed out");
    vi.mocked(mapboxAdapter.computeRoute).mockImplementation(async () => {
      throw timeout;
    });

    const sessionId = await createSession();
    const trip = await seedTrip({
      sessionId,
      originalRequest: "confirmed trip",
      status: "confirmed",
    });

    const response = await rerouteTrip(sessionId, trip.id);
    const failure = describePlanFailure(timeout);
    expect(response.status).toBe(failure.status);
    expect(await response.json()).toEqual(failure.body);
    expect(
      await prisma.tripEvent.count({
        where: { tripId: trip.id, type: "rerouted" },
      }),
    ).toBe(0);

    vi.mocked(mapboxAdapter.computeRoute).mockImplementation(
      async () => reroutedRoute,
    );
  });
});
