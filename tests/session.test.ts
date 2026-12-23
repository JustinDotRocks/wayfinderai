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
  expect(header).toMatch(/HttpOnly/i);
  const match = header?.match(/(?:^|,\s*)session_id=([^;]+)/);
  expect(match?.[1]).toMatch(UUID_PATTERN);
  return match![1];
}

describe("POST /api/session", () => {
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
      throw new Error("Expected the session test server to bind a TCP port");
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

  it("creates a session cookie, resumes it, and leaves health public", async () => {
    const created = await fetch(`${baseUrl}/api/session`, { method: "POST" });
    const createdBody: unknown = await created.json();
    const createdCookie = created.headers.get("set-cookie");
    const sessionId = sessionIdFromSetCookie(createdCookie);
    createdSessionIds.push(sessionId);

    expect(created.status).toBe(200);
    expect(createdBody).toEqual({ status: "ok" });
    expect(createdCookie).toContain(`session_id=${sessionId}`);

    const createdRow = await prisma.session.findUnique({
      where: { id: sessionId },
    });
    expect(createdRow).not.toBeNull();

    await new Promise((resolveWait) => setTimeout(resolveWait, 20));

    const resumed = await fetch(`${baseUrl}/api/session`, {
      method: "POST",
      headers: { Cookie: `session_id=${sessionId}` },
    });
    const resumedBody: unknown = await resumed.json();
    const resumedCookie = resumed.headers.get("set-cookie");
    const resumedId = sessionIdFromSetCookie(resumedCookie);

    expect(resumed.status).toBe(200);
    expect(resumedBody).toEqual({ status: "ok" });
    expect(resumedId).toBe(sessionId);

    const resumedRow = await prisma.session.findUnique({
      where: { id: sessionId },
    });
    expect(resumedRow).not.toBeNull();
    expect(resumedRow?.createdAt.getTime()).toBe(createdRow?.createdAt.getTime());
    expect(resumedRow!.lastSeenAt.getTime()).toBeGreaterThan(
      createdRow!.lastSeenAt.getTime(),
    );

    const health = await fetch(`${baseUrl}/api/health`);
    const healthBody: unknown = await health.json();
    expect(health.status).toBe(200);
    expect(healthBody).toEqual({ status: "ok" });
  });
});
