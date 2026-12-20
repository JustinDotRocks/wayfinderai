import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const MIGRATE_TEST_DB = "wayfinderai_migrate_test";
const EXPECTED_TABLES = [
  "sessions",
  "trips",
  "stops",
  "trip_constraints",
  "clarifications",
  "trip_events",
  "preferences",
  "evaluation_events",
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

function databaseUrlFor(name: string) {
  const raw = process.env.DATABASE_URL;
  if (!raw) throw new Error("DATABASE_URL is not set");
  const url = new URL(raw);
  if (url.hostname !== "127.0.0.1" && url.hostname !== "localhost") {
    throw new Error(
      "Migration tests only use the local database. DATABASE_URL host must be 127.0.0.1 or localhost.",
    );
  }
  url.pathname = `/${name}`;
  return url.toString();
}

async function recreateMigrateTestDatabase() {
  const admin = new PrismaClient({
    datasources: { db: { url: databaseUrlFor("postgres") } },
  });
  try {
    await admin.$executeRawUnsafe(
      `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '${MIGRATE_TEST_DB}' AND pid <> pg_backend_pid()`,
    );
    await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS ${MIGRATE_TEST_DB}`);
    await admin.$executeRawUnsafe(
      `CREATE DATABASE ${MIGRATE_TEST_DB} OWNER wayfinder`,
    );
  } finally {
    await admin.$disconnect();
  }
}

describe("migrations", () => {
  beforeAll(async () => {
    loadLocalEnv();
    await recreateMigrateTestDatabase();
    execFileSync("npx", ["prisma", "migrate", "deploy"], {
      env: { ...process.env, DATABASE_URL: databaseUrlFor(MIGRATE_TEST_DB) },
      stdio: "pipe",
    });
  });

  afterAll(async () => {
    const admin = new PrismaClient({
      datasources: { db: { url: databaseUrlFor("postgres") } },
    });
    try {
      await admin.$executeRawUnsafe(
        `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '${MIGRATE_TEST_DB}' AND pid <> pg_backend_pid()`,
      );
      await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS ${MIGRATE_TEST_DB}`);
    } finally {
      await admin.$disconnect();
    }
  });

  it("applies to a clean database and creates all eight tables", async () => {
    const prisma = new PrismaClient({
      datasources: { db: { url: databaseUrlFor(MIGRATE_TEST_DB) } },
    });
    try {
      const rows = await prisma.$queryRaw<Array<{ table_name: string }>>`
        SELECT table_name
        FROM information_schema.tables
        WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
        ORDER BY table_name
      `;
      const names = rows.map((row) => row.table_name);
      for (const table of EXPECTED_TABLES) {
        expect(names).toContain(table);
      }
      expect(names.filter((name) => EXPECTED_TABLES.includes(name))).toHaveLength(
        8,
      );
    } finally {
      await prisma.$disconnect();
    }
  });
});
