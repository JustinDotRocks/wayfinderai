import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { createApp as CreateApp } from "../server/src/app.ts";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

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

describe("confirm trip route", () => {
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
      throw new Error("Expected the confirm trip test server to bind a TCP port");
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
    feasible?: boolean | null;
  }) {
    return prisma.trip.create({
      data: {
        sessionId: input.sessionId,
        originalRequest: input.originalRequest,
        objective: "fastest",
        status: input.status ?? "draft",
        feasible: input.feasible === undefined ? null : input.feasible,
        stops: {
          create: [
            { position: 0, kind: "origin", queryText: "downtown" },
            { position: 1, kind: "destination", queryText: "Signal Hill" },
          ],
        },
      },
    });
  }

  async function confirmTrip(sessionId: string | null, tripId: string) {
    return fetch(`${baseUrl}/api/trips/${tripId}/confirm`, {
      method: "POST",
      headers: sessionId ? { Cookie: `session_id=${sessionId}` } : undefined,
    });
  }

  it("confirms an owned draft and stores one confirmed event", async () => {
    const sessionId = await createSession();
    const trip = await seedTrip({
      sessionId,
      originalRequest: "Drive from downtown to Signal Hill.",
    });

    const response = await confirmTrip(sessionId, trip.id);
    const body: unknown = await response.json();

    expect(response.status).toBe(200);
    expect(body).toEqual({ id: trip.id, status: "confirmed" });

    const stored = await prisma.trip.findUnique({
      where: { id: trip.id },
      include: { events: { orderBy: { createdAt: "asc" } } },
    });
    expect(stored?.status).toBe("confirmed");
    expect(stored?.feasible).toBeNull();
    const confirmedEvents = stored?.events.filter(
      (event) => event.type === "confirmed",
    );
    expect(confirmedEvents).toHaveLength(1);
    expect(confirmedEvents?.[0]?.detailJson).toEqual({ from: "draft" });
  });

  it("returns 200 on a second confirm and still stores one confirmed event", async () => {
    const sessionId = await createSession();
    const trip = await seedTrip({
      sessionId,
      originalRequest: "Confirm this draft twice.",
    });

    const first = await confirmTrip(sessionId, trip.id);
    expect(first.status).toBe(200);
    expect(await first.json()).toEqual({ id: trip.id, status: "confirmed" });

    const second = await confirmTrip(sessionId, trip.id);
    expect(second.status).toBe(200);
    expect(await second.json()).toEqual({ id: trip.id, status: "confirmed" });

    const confirmedEvents = await prisma.tripEvent.findMany({
      where: { tripId: trip.id, type: "confirmed" },
    });
    expect(confirmedEvents).toHaveLength(1);
    expect(confirmedEvents[0]?.detailJson).toEqual({ from: "draft" });
  });

  it("returns 404 when another session confirms a trip it does not own", async () => {
    const ownerSessionId = await createSession();
    const otherSessionId = await createSession();
    const trip = await seedTrip({
      sessionId: ownerSessionId,
      originalRequest: "owner trip",
    });

    const response = await confirmTrip(otherSessionId, trip.id);
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: "Trip not found" });

    const stored = await prisma.trip.findUnique({ where: { id: trip.id } });
    expect(stored?.sessionId).toBe(ownerSessionId);
    expect(stored?.status).toBe("draft");
    expect(
      await prisma.tripEvent.count({
        where: { tripId: trip.id, type: "confirmed" },
      }),
    ).toBe(0);
  });

  it("returns 409 when the trip is cancelled", async () => {
    const sessionId = await createSession();
    const trip = await seedTrip({
      sessionId,
      originalRequest: "cancelled trip",
      status: "cancelled",
    });

    const response = await confirmTrip(sessionId, trip.id);
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({
      error: "Trip cannot be confirmed",
    });

    const stored = await prisma.trip.findUnique({ where: { id: trip.id } });
    expect(stored?.status).toBe("cancelled");
    expect(
      await prisma.tripEvent.count({
        where: { tripId: trip.id, type: "confirmed" },
      }),
    ).toBe(0);
  });

  it("returns 409 when the trip is not feasible", async () => {
    const sessionId = await createSession();
    const trip = await seedTrip({
      sessionId,
      originalRequest: "infeasible trip",
      feasible: false,
    });

    const response = await confirmTrip(sessionId, trip.id);
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({
      error: "Trip cannot be confirmed",
    });

    const stored = await prisma.trip.findUnique({ where: { id: trip.id } });
    expect(stored?.status).toBe("draft");
    expect(stored?.feasible).toBe(false);
    expect(
      await prisma.tripEvent.count({
        where: { tripId: trip.id, type: "confirmed" },
      }),
    ).toBe(0);
  });

  it("returns 401 when the session cookie is missing", async () => {
    const missingId = "11111111-1111-4111-8111-111111111111";
    const response = await confirmTrip(null, missingId);

    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: "Session required" });
  });
});
