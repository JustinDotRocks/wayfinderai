import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  MapboxAdapterError,
  type MapboxAdapter,
  type Route,
} from "../server/src/maps/index.ts";
import type { createApp as CreateApp } from "../server/src/app.ts";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const route: Route = {
  distanceMeters: 1000,
  durationSeconds: 120,
  geometry: [
    { longitude: 10, latitude: 20 },
    { longitude: 11, latitude: 21 },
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

function createMockMapbox(
  reverseGeocode: MapboxAdapter["reverseGeocode"],
): MapboxAdapter {
  return {
    geocodePlace: vi.fn(async () => []),
    searchNearbyPlaces: vi.fn(async () => []),
    reverseGeocode: vi.fn(reverseGeocode),
    computeRoute: vi.fn(async () => route),
  };
}

describe("POST /api/geo/planning-area", () => {
  let prisma: typeof import("../server/src/db/prisma").prisma;
  let createApp: typeof CreateApp;
  let server: ReturnType<ReturnType<typeof CreateApp>["listen"]>;
  let baseUrl = "";
  let mapboxAdapter: MapboxAdapter;
  const createdSessionIds: string[] = [];

  beforeAll(async () => {
    loadLocalEnv();
    ({ prisma } = await import("../server/src/db/prisma"));
    ({ createApp } = await import("../server/src/app"));
    mapboxAdapter = createMockMapbox(async () => ({
      municipality: "Harbor City",
      regionName: "Coast Region",
      countryName: "Exampleland",
    }));
    const app = createApp({ mapboxAdapter });
    server = app.listen(0);
    const address = server.address();
    if (!address || typeof address === "string") {
      throw new Error("Expected a TCP address");
    }
    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
    if (createdSessionIds.length > 0) {
      await prisma.session.deleteMany({
        where: { id: { in: createdSessionIds } },
      });
    }
  });

  async function createSession(): Promise<string> {
    const response = await fetch(`${baseUrl}/api/session`, { method: "POST" });
    const sessionId = sessionIdFromSetCookie(response.headers.get("set-cookie"));
    createdSessionIds.push(sessionId);
    return sessionId;
  }

  it("returns 401 without a session", async () => {
    const response = await fetch(`${baseUrl}/api/geo/planning-area`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        currentLocation: { latitude: 20.5, longitude: 10.25 },
      }),
    });
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: "Session required" });
  });

  it("returns 400 for an invalid body", async () => {
    const sessionId = await createSession();
    const response = await fetch(`${baseUrl}/api/geo/planning-area`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: `session_id=${sessionId}`,
      },
      body: JSON.stringify({
        currentLocation: { latitude: 120, longitude: 10.25 },
      }),
    });
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: "Invalid planning area request",
    });
  });

  it("returns Mapbox municipality, region, and country labels", async () => {
    const sessionId = await createSession();
    const response = await fetch(`${baseUrl}/api/geo/planning-area`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: `session_id=${sessionId}`,
      },
      body: JSON.stringify({
        currentLocation: { latitude: 20.5, longitude: 10.25 },
      }),
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      status: "resolved",
      planningArea: {
        municipality: "Harbor City",
        region: "Coast Region",
        country: "Exampleland",
      },
    });
  });

  it("returns null labels when reverse geocoding finds no area", async () => {
    vi.mocked(mapboxAdapter.reverseGeocode).mockResolvedValueOnce(null);
    const sessionId = await createSession();
    const response = await fetch(`${baseUrl}/api/geo/planning-area`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: `session_id=${sessionId}`,
      },
      body: JSON.stringify({
        currentLocation: { latitude: 20.5, longitude: 10.25 },
      }),
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      status: "resolved",
      planningArea: {
        municipality: null,
        region: null,
        country: null,
      },
    });
  });

  it("returns 502 when reverse geocoding fails", async () => {
    vi.mocked(mapboxAdapter.reverseGeocode).mockRejectedValueOnce(
      new MapboxAdapterError("mapbox_error", "Mapbox request failed"),
    );
    const sessionId = await createSession();
    const response = await fetch(`${baseUrl}/api/geo/planning-area`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: `session_id=${sessionId}`,
      },
      body: JSON.stringify({
        currentLocation: { latitude: 20.5, longitude: 10.25 },
      }),
    });
    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({
      error: "Planning area request failed",
    });
  });
});
