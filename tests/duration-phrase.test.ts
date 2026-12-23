import { describe, expect, it } from "vitest";
import { parseDurationPhrase } from "../server/src/constraints/index.ts";

describe("duration phrase parser", () => {
  it("parses listed duration phrases into seconds", () => {
    expect(parseDurationPhrase("20 minutes")).toBe(1200);
    expect(parseDurationPhrase("in 20 minutes")).toBe(1200);
    expect(parseDurationPhrase("arrive in 20 min")).toBe(1200);
    expect(parseDurationPhrase("within 1 hour")).toBe(3600);
    expect(parseDurationPhrase("at most 15 mins")).toBe(900);
    expect(parseDurationPhrase("no more than 2 hrs")).toBe(7200);
    expect(parseDurationPhrase("up to 10 min")).toBe(600);
  });

  it("normalises trim, case, and extra spaces", () => {
    expect(parseDurationPhrase("  IN   20   Minutes  ")).toBe(1200);
    expect(parseDurationPhrase("Arrive In 20 MIN")).toBe(1200);
  });

  it("returns null for empty text, clock text, 4-digit counts, missing units, and two prefixes", () => {
    expect(parseDurationPhrase("")).toBeNull();
    expect(parseDurationPhrase("   ")).toBeNull();
    expect(parseDurationPhrase("arrive by 4pm")).toBeNull();
    expect(parseDurationPhrase("1000 minutes")).toBeNull();
    expect(parseDurationPhrase("20")).toBeNull();
    expect(parseDurationPhrase("in within 20 minutes")).toBeNull();
    expect(parseDurationPhrase(12 as unknown as string)).toBeNull();
  });
});
