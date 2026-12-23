import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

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

function hasCoordinateColumn(columnName: string) {
  const lower = columnName.toLowerCase();
  if (COORDINATE_MARKERS.includes(lower)) return true;
  if (lower.includes("coordinate") || lower.includes("geography")) return true;
  return /(?:^|_)(lat|lng|lon|latitude|longitude|geom)(?:_|$)/.test(lower);
}

describe("stops query_text", () => {
  let prisma: typeof import("../server/src/db/prisma").prisma;
  let sessionId: string | undefined;

  beforeAll(async () => {
    loadLocalEnv();
    ({ prisma } = await import("../server/src/db/prisma"));
  });

  afterAll(async () => {
    if (sessionId) {
      await prisma.session.delete({ where: { id: sessionId } });
    }
    await prisma.$disconnect();
  });

  it("keeps the saved query_text and stores no coordinate columns", async () => {
    const queryText = "St. John's harbour";
    const session = await prisma.session.create({ data: {} });
    sessionId = session.id;
    const trip = await prisma.trip.create({
      data: {
        sessionId: session.id,
        originalRequest: queryText,
        objective: "fastest",
      },
    });
    const stop = await prisma.stop.create({
      data: {
        tripId: trip.id,
        position: 0,
        kind: "destination",
        queryText,
      },
    });

    const saved = await prisma.stop.findUniqueOrThrow({ where: { id: stop.id } });
    expect(saved.queryText).toBe(queryText);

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
  });
});
