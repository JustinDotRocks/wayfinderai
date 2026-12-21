import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { createApp as CreateApp } from "../server/src/app.ts";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const COORDINATE_FIELD_NAMES = [
  "latitude",
  "longitude",
  "coordinates",
  "coordinate",
  "lat",
  "lng",
  "lon",
  "geometry",
  "gps",
];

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

function collectKeys(value: unknown, keys: string[] = []): string[] {
  if (Array.isArray(value)) {
    for (const item of value) collectKeys(item, keys);
    return keys;
  }
  if (value && typeof value === "object") {
    for (const [key, nested] of Object.entries(value)) {
      keys.push(key);
      collectKeys(nested, keys);
    }
  }
  return keys;
}

function expectNoCoordinateFields(value: unknown) {
  const keys = collectKeys(value).map((key) => key.toLowerCase());
  for (const name of COORDINATE_FIELD_NAMES) {
    expect(keys).not.toContain(name);
  }
  const text = JSON.stringify(value);
  expect(text).not.toMatch(/latitude|longitude|coordinates|geometry|"gps"/i);
}

describe("trip history routes", () => {
  let prisma: typeof import("../server/src/db/prisma").prisma;
  let createApp: typeof CreateApp;
  let server: ReturnType<ReturnType<typeof CreateApp>["listen"]>;
  let baseUrl = "";
  const createdSessionIds: string[] = [];

  beforeAll(async () => {
    loadLocalEnv();
    ({ prisma } = await import("../server/src/db/prisma"));
    ({ createApp } = await import("../server/src/app.ts"));

    const app = createApp();
    server = app.listen(0);
    await new Promise<void>((resolveListening, reject) => {
      server.once("listening", () => resolveListening());
      server.once("error", reject);
    });

    const address = server.address();
    if (!address || typeof address === "string") {
      throw new Error("Expected the trip history test server to bind a TCP port");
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
    createdAt?: Date;
    stops: Array<{
      position: number;
      kind: "origin" | "waypoint" | "destination";
      queryText: string;
      category?: string | null;
      plannedDurationMin?: number | null;
    }>;
    constraints?: Array<{
      type: "arrival_deadline";
      strength: "must";
      valueText: string;
    }>;
  }) {
    return prisma.trip.create({
      data: {
        sessionId: input.sessionId,
        originalRequest: input.originalRequest,
        objective: "fastest",
        status: "draft",
        feasible: null,
        ...(input.createdAt ? { createdAt: input.createdAt } : {}),
        stops: {
          create: input.stops.map((stop) => ({
            position: stop.position,
            kind: stop.kind,
            queryText: stop.queryText,
            category: stop.category ?? null,
            plannedDurationMin: stop.plannedDurationMin ?? null,
          })),
        },
        constraints: {
          create: (input.constraints ?? []).map((constraint) => ({
            type: constraint.type,
            strength: constraint.strength,
            valueText: constraint.valueText,
            status: "not_verified",
          })),
        },
      },
      include: {
        stops: { orderBy: { position: "asc" } },
        constraints: true,
      },
    });
  }

  it("returns 401 on every history endpoint when the session cookie is missing", async () => {
    const missingId = "11111111-1111-4111-8111-111111111111";
    const responses = await Promise.all([
      fetch(`${baseUrl}/api/trips`),
      fetch(`${baseUrl}/api/trips/${missingId}`),
      fetch(`${baseUrl}/api/trips/${missingId}`, { method: "DELETE" }),
      fetch(`${baseUrl}/api/trips`, { method: "DELETE" }),
    ]);

    for (const response of responses) {
      expect(response.status).toBe(401);
      expect(await response.json()).toEqual({ error: "Session required" });
    }
  });

  it("returns an empty list when the session has no trips", async () => {
    const sessionId = await createSession();
    const response = await fetch(`${baseUrl}/api/trips`, {
      headers: { Cookie: `session_id=${sessionId}` },
    });
    const body: unknown = await response.json();

    expect(response.status).toBe(200);
    expect(body).toEqual({ trips: [] });
  });

  it("lists only the current session's trips with saved query text", async () => {
    const sessionId = await createSession();
    const otherSessionId = await createSession();
    const older = await seedTrip({
      sessionId,
      originalRequest: "older downtown trip",
      createdAt: new Date("2026-01-01T12:00:00.000Z"),
      stops: [
        { position: 0, kind: "origin", queryText: "downtown" },
        {
          position: 1,
          kind: "destination",
          queryText: "Signal Hill",
          category: "landmark",
        },
      ],
    });
    const newer = await seedTrip({
      sessionId,
      originalRequest: "newer harbour trip",
      createdAt: new Date("2026-02-01T12:00:00.000Z"),
      stops: [
        { position: 1, kind: "destination", queryText: "the harbour" },
        { position: 0, kind: "origin", queryText: "home" },
      ],
    });
    await seedTrip({
      sessionId: otherSessionId,
      originalRequest: "someone else's trip",
      stops: [{ position: 0, kind: "origin", queryText: "secret origin" }],
    });

    const response = await fetch(`${baseUrl}/api/trips`, {
      headers: { Cookie: `session_id=${sessionId}` },
    });
    const body = (await response.json()) as {
      trips: Array<Record<string, unknown>>;
    };

    expect(response.status).toBe(200);
    expect(body.trips).toHaveLength(2);
    expect(body.trips.map((trip) => trip.id)).toEqual([newer.id, older.id]);
    expect(body.trips[0]).toMatchObject({
      id: newer.id,
      originalRequest: "newer harbour trip",
      status: "draft",
      objective: "fastest",
    });
    expect(body.trips[0]?.createdAt).toBe(newer.createdAt.toISOString());
    expect(body.trips[0]?.updatedAt).toBe(newer.updatedAt.toISOString());
    expect(body.trips[0]?.stops).toEqual([
      {
        position: 0,
        kind: "origin",
        queryText: "home",
        category: null,
        plannedDurationMin: null,
      },
      {
        position: 1,
        kind: "destination",
        queryText: "the harbour",
        category: null,
        plannedDurationMin: null,
      },
    ]);
    expect(body.trips[1]).toMatchObject({
      id: older.id,
      originalRequest: "older downtown trip",
    });
    expect(
      (body.trips[1]?.stops as Array<{ queryText: string }>).map(
        (stop) => stop.queryText,
      ),
    ).toEqual(["downtown", "Signal Hill"]);
    expect(JSON.stringify(body)).not.toContain("someone else's trip");
    expect(JSON.stringify(body)).not.toContain("secret origin");
    expect(body.trips[0]).not.toHaveProperty("sessionId");
    expect(body.trips[0]).not.toHaveProperty("feasible");
    expect(body.trips[0]).not.toHaveProperty("constraints");
    expectNoCoordinateFields(body);
  });

  it("returns one owned trip with saved stop query text and constraints", async () => {
    const sessionId = await createSession();
    const trip = await seedTrip({
      sessionId,
      originalRequest:
        "Drive from downtown to Signal Hill and be there by 4pm.",
      stops: [
        { position: 0, kind: "origin", queryText: "downtown" },
        {
          position: 1,
          kind: "waypoint",
          queryText: "a grocery store near Harbourview Hotel",
          category: "grocery",
        },
        {
          position: 2,
          kind: "destination",
          queryText: "Signal Hill",
          category: "landmark",
        },
      ],
      constraints: [
        {
          type: "arrival_deadline",
          strength: "must",
          valueText: "arrive by 4pm",
        },
      ],
    });

    const response = await fetch(`${baseUrl}/api/trips/${trip.id}`, {
      headers: { Cookie: `session_id=${sessionId}` },
    });
    const body = (await response.json()) as Record<string, unknown>;

    expect(response.status).toBe(200);
    expect(body).toMatchObject({
      id: trip.id,
      originalRequest:
        "Drive from downtown to Signal Hill and be there by 4pm.",
      status: "draft",
      objective: "fastest",
      feasible: null,
    });
    expect(body.createdAt).toBe(trip.createdAt.toISOString());
    expect(body.updatedAt).toBe(trip.updatedAt.toISOString());
    expect(body.stops).toEqual([
      {
        position: 0,
        kind: "origin",
        queryText: "downtown",
        category: null,
        plannedDurationMin: null,
      },
      {
        position: 1,
        kind: "waypoint",
        queryText: "a grocery store near Harbourview Hotel",
        category: "grocery",
        plannedDurationMin: null,
      },
      {
        position: 2,
        kind: "destination",
        queryText: "Signal Hill",
        category: "landmark",
        plannedDurationMin: null,
      },
    ]);
    expect(body.constraints).toEqual([
      {
        type: "arrival_deadline",
        strength: "must",
        valueText: "arrive by 4pm",
        status: "not_verified",
      },
    ]);
    expect(body).not.toHaveProperty("sessionId");
    expectNoCoordinateFields(body);
  });

  it("returns 404 for an invalid trip id", async () => {
    const sessionId = await createSession();
    const response = await fetch(`${baseUrl}/api/trips/not-a-uuid`, {
      headers: { Cookie: `session_id=${sessionId}` },
    });

    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: "Trip not found" });
  });

  it("deletes one owned trip and then omits it from list and view", async () => {
    const sessionId = await createSession();
    const keep = await seedTrip({
      sessionId,
      originalRequest: "keep this trip",
      stops: [{ position: 0, kind: "origin", queryText: "keep origin" }],
    });
    const remove = await seedTrip({
      sessionId,
      originalRequest: "delete this trip",
      stops: [{ position: 0, kind: "origin", queryText: "remove origin" }],
    });

    const deleted = await fetch(`${baseUrl}/api/trips/${remove.id}`, {
      method: "DELETE",
      headers: { Cookie: `session_id=${sessionId}` },
    });
    const deletedBody = await deleted.text();

    expect(deleted.status).toBe(204);
    expect(deletedBody).toBe("");

    const list = await fetch(`${baseUrl}/api/trips`, {
      headers: { Cookie: `session_id=${sessionId}` },
    });
    const listBody = (await list.json()) as { trips: Array<{ id: string }> };
    expect(list.status).toBe(200);
    expect(listBody.trips.map((trip) => trip.id)).toEqual([keep.id]);

    const view = await fetch(`${baseUrl}/api/trips/${remove.id}`, {
      headers: { Cookie: `session_id=${sessionId}` },
    });
    expect(view.status).toBe(404);
    expect(await view.json()).toEqual({ error: "Trip not found" });
    expect(await prisma.trip.findUnique({ where: { id: remove.id } })).toBeNull();
    expect(await prisma.stop.count({ where: { tripId: remove.id } })).toBe(0);
  });

  it("deletes all history for the current session and leaves another session's trips", async () => {
    const sessionId = await createSession();
    const otherSessionId = await createSession();
    await seedTrip({
      sessionId,
      originalRequest: "first owned trip",
      stops: [{ position: 0, kind: "origin", queryText: "owned origin" }],
    });
    await seedTrip({
      sessionId,
      originalRequest: "second owned trip",
      stops: [{ position: 0, kind: "origin", queryText: "owned destination" }],
    });
    const otherTrip = await seedTrip({
      sessionId: otherSessionId,
      originalRequest: "other session trip",
      stops: [{ position: 0, kind: "origin", queryText: "other origin" }],
    });

    const deleted = await fetch(`${baseUrl}/api/trips`, {
      method: "DELETE",
      headers: { Cookie: `session_id=${sessionId}` },
    });
    const deletedBody = await deleted.text();

    expect(deleted.status).toBe(204);
    expect(deletedBody).toBe("");

    const list = await fetch(`${baseUrl}/api/trips`, {
      headers: { Cookie: `session_id=${sessionId}` },
    });
    expect(list.status).toBe(200);
    expect(await list.json()).toEqual({ trips: [] });

    const remaining = await prisma.trip.findUnique({
      where: { id: otherTrip.id },
    });
    expect(remaining?.sessionId).toBe(otherSessionId);
    expect(remaining?.originalRequest).toBe("other session trip");

    const emptyDelete = await fetch(`${baseUrl}/api/trips`, {
      method: "DELETE",
      headers: { Cookie: `session_id=${sessionId}` },
    });
    expect(emptyDelete.status).toBe(204);
    expect(await emptyDelete.text()).toBe("");
  });

  it("returns 404 when another session views or deletes a trip it does not own", async () => {
    const ownerSessionId = await createSession();
    const otherSessionId = await createSession();
    const trip = await seedTrip({
      sessionId: ownerSessionId,
      originalRequest: "owner trip",
      stops: [{ position: 0, kind: "origin", queryText: "owner origin" }],
    });

    const view = await fetch(`${baseUrl}/api/trips/${trip.id}`, {
      headers: { Cookie: `session_id=${otherSessionId}` },
    });
    expect(view.status).toBe(404);
    expect(await view.json()).toEqual({ error: "Trip not found" });

    const deleted = await fetch(`${baseUrl}/api/trips/${trip.id}`, {
      method: "DELETE",
      headers: { Cookie: `session_id=${otherSessionId}` },
    });
    expect(deleted.status).toBe(404);
    expect(await deleted.json()).toEqual({ error: "Trip not found" });

    const stillThere = await prisma.trip.findUnique({
      where: { id: trip.id },
      include: { stops: true },
    });
    expect(stillThere?.sessionId).toBe(ownerSessionId);
    expect(stillThere?.originalRequest).toBe("owner trip");
    expect(stillThere?.stops.map((stop) => stop.queryText)).toEqual([
      "owner origin",
    ]);
  });
});
