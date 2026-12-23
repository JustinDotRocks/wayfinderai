import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  loadPlannerPrompt,
  PlannerPromptError,
} from "../server/src/prompts/index.ts";

const plannerV1Path = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../server/src/prompts/planner_v1.md",
);

function readPlannerV1(): string {
  return readFileSync(plannerV1Path, "utf8");
}

describe("planner prompt loader", () => {
  it("returns the v1 prompt text", () => {
    expect(loadPlannerPrompt("v1")).toBe(readPlannerV1());
  });

  it("loads the prompt named by PROMPT_VERSION when version is omitted", () => {
    expect(loadPlannerPrompt()).toBe(readPlannerV1());
  });

  it("fails clearly when the version file is missing", () => {
    expect(() => loadPlannerPrompt("v999")).toThrow(PlannerPromptError);

    try {
      loadPlannerPrompt("v999");
      throw new Error("Expected loadPlannerPrompt to fail for a missing version");
    } catch (error) {
      expect(error).toBeInstanceOf(PlannerPromptError);
      expect((error as Error).message).toBe(
        "Missing planner prompt file for version v999: planner_v999.md",
      );
    }
  });

  it("keeps personalized live-request and local-landmark examples out of the production prompt", () => {
    const prompt = readPlannerV1();
    expect(prompt).not.toMatch(/manuels river/i);
    expect(prompt).not.toMatch(/signal hill/i);
    expect(prompt).not.toMatch(/harbourview hotel/i);
    expect(prompt).not.toMatch(/downtown st\.?\s*john/i);
    expect(prompt).not.toMatch(/conception bay south/i);
    expect(prompt).not.toMatch(/two places share a name/i);
    expect(prompt).toMatch(/Do not ask which city, town, municipality, region, province, or state a named place is in/);
  });

  it("covers generic category stops on a clear route and keeps mall and museum clarifications", () => {
    const prompt = readPlannerV1();
    expect(prompt).toMatch(/generic category waypoints/i);
    expect(prompt).toMatch(/searchNearbyPlaces/);
    expect(prompt).toMatch(/near the origin/i);
    expect(prompt).toMatch(/stated anchor/i);
    expect(prompt).toMatch(/`the mall`/);
    expect(prompt).toMatch(/`the museum`/);
    expect(prompt).toMatch(/Do not invent a place name/);
    expect(prompt).not.toMatch(/such as `the museum` or `a coffee shop`/);
  });

  it("treats downtown and waterfront as normal geocodePlace query text when location is on or a starting area is known", () => {
    const prompt = readPlannerV1();
    expect(prompt).toMatch(/`downtown`/);
    expect(prompt).toMatch(/`waterfront`/);
    expect(prompt).toMatch(/geocodePlace/);
    expect(prompt).toMatch(/location is on or a starting area is known/i);
    expect(prompt).toMatch(
      /not a reason to ask which city's `downtown` or `waterfront` to use/i,
    );
    expect(prompt).toMatch(
      /Keep origin, destination, and stop `queryText` as the user's wording/,
    );
    expect(prompt).toMatch(/`the mall`/);
    expect(prompt).toMatch(/`the museum`/);
    expect(prompt).toMatch(/Do not invent a place name/);
  });

  it("rejects an invalid version before reading a file", () => {
    expect(() => loadPlannerPrompt("../planner_v1")).toThrow(PlannerPromptError);

    try {
      loadPlannerPrompt("../planner_v1");
      throw new Error("Expected loadPlannerPrompt to fail for an invalid version");
    } catch (error) {
      expect(error).toBeInstanceOf(PlannerPromptError);
      expect((error as Error).message).toBe(
        "Invalid planner prompt version: ../planner_v1",
      );
    }
  });
});
