import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  parseTripPlan,
  type TripPlan,
} from "../server/src/orchestrator/tripPlanSchema.ts";

const plannerPrompt = readFileSync(
  resolve(process.cwd(), "server/src/prompts/planner_v1.md"),
  "utf8",
);

function extractJsonExample(heading: string): unknown {
  const headingIndex = plannerPrompt.indexOf(heading);
  if (headingIndex === -1) {
    throw new Error(`Missing heading ${heading} in planner_v1.md`);
  }

  const afterHeading = plannerPrompt.slice(headingIndex);
  const match = afterHeading.match(/```json\n([\s\S]*?)\n```/);
  if (!match) {
    throw new Error(`Missing JSON block under ${heading}`);
  }

  return JSON.parse(match[1]) as unknown;
}

function completePlan(): TripPlan {
  return parseTripPlan(extractJsonExample("## Example: complete plan"));
}

function clonePlan(plan: TripPlan): Record<string, unknown> {
  return structuredClone(plan) as Record<string, unknown>;
}

describe("trip plan schema", () => {
  it("parses the complete planner_v1.md example", () => {
    const parsed = parseTripPlan(extractJsonExample("## Example: complete plan"));

    expect(parsed.objective).toBe("fastest");
    expect(parsed.origin.queryText).toBe("downtown");
    expect(parsed.destination.queryText).toBe("Signal Hill");
    expect(parsed.stops).toHaveLength(1);
    expect(parsed.clarification).toBeNull();
    expect(parsed.proposedToolCalls.map((call) => call.name)).toEqual([
      "geocodePlace",
      "geocodePlace",
      "searchNearbyPlaces",
      "computeRoute",
    ]);
  });

  it("parses the clarification example with empty proposedToolCalls", () => {
    const parsed = parseTripPlan(
      extractJsonExample("## Example: clarification"),
    );

    expect(parsed.origin.queryText).toBe("current location");
    expect(parsed.clarification).toEqual({
      question: "Which museum should this stop use?",
      options: [
        "A museum near Signal Hill",
        "I will type the museum name",
      ],
    });
    expect(parsed.proposedToolCalls).toEqual([]);
  });

  it("parses a plan with clarification: null", () => {
    const plan = clonePlan(completePlan());
    plan.clarification = null;

    expect(parseTripPlan(plan).clarification).toBeNull();
  });

  it("parses a plan with stops: []", () => {
    const plan = clonePlan(completePlan());
    plan.stops = [];

    expect(parseTripPlan(plan).stops).toEqual([]);
  });

  it("parses a plan with empty constraints", () => {
    const plan = clonePlan(completePlan());
    plan.constraints = [];

    expect(parseTripPlan(plan).constraints).toEqual([]);
  });

  it("rejects latitude or longitude on origin, a stop, or tool arguments", () => {
    const originPlan = clonePlan(completePlan());
    originPlan.origin = {
      ...(originPlan.origin as Record<string, unknown>),
      latitude: 47.5615,
      longitude: -52.7126,
    };
    expect(() => parseTripPlan(originPlan)).toThrow();

    const stopPlan = clonePlan(completePlan());
    const stops = stopPlan.stops as Array<Record<string, unknown>>;
    stops[0] = { ...stops[0], latitude: 47.5615, longitude: -52.7126 };
    expect(() => parseTripPlan(stopPlan)).toThrow();

    const toolPlan = clonePlan(completePlan());
    const toolCalls = toolPlan.proposedToolCalls as Array<
      Record<string, unknown>
    >;
    toolCalls[0] = {
      ...toolCalls[0],
      arguments: {
        queryText: "downtown",
        latitude: 47.5615,
        longitude: -52.7126,
      },
    };
    expect(() => parseTripPlan(toolPlan)).toThrow();
  });

  it("rejects another extra key", () => {
    const plan = clonePlan(completePlan());
    plan.placeId = "mapbox.place.123";

    expect(() => parseTripPlan(plan)).toThrow();
  });

  it("rejects an unknown tool name", () => {
    const plan = clonePlan(completePlan());
    plan.proposedToolCalls = [
      { name: "reverseGeocode", arguments: { queryText: "downtown" } },
    ];

    expect(() => parseTripPlan(plan)).toThrow();
  });

  it("rejects a geocodePlace call that uses adapter-style or coordinate arguments", () => {
    const adapterPlan = clonePlan(completePlan());
    adapterPlan.proposedToolCalls = [
      { name: "geocodePlace", arguments: { query: "Signal Hill" } },
    ];
    expect(() => parseTripPlan(adapterPlan)).toThrow();

    const coordinatePlan = clonePlan(completePlan());
    coordinatePlan.proposedToolCalls = [
      {
        name: "geocodePlace",
        arguments: { longitude: -52.7126, latitude: 47.5615 },
      },
    ];
    expect(() => parseTripPlan(coordinatePlan)).toThrow();
  });

  it("rejects a searchNearbyPlaces call with longitude / latitude", () => {
    const plan = clonePlan(completePlan());
    plan.proposedToolCalls = [
      {
        name: "searchNearbyPlaces",
        arguments: {
          queryText: "a grocery store",
          longitude: -52.7126,
          latitude: 47.5615,
        },
      },
    ];

    expect(() => parseTripPlan(plan)).toThrow();
  });

  it("rejects a computeRoute call with coordinate pairs", () => {
    const plan = clonePlan(completePlan());
    plan.proposedToolCalls = [
      {
        name: "computeRoute",
        arguments: {
          queryTexts: [
            [-52.7126, 47.5615],
            [-52.708, 47.57],
          ],
        },
      },
    ];

    expect(() => parseTripPlan(plan)).toThrow();
  });

  it("rejects an invalid objective, constraint type, or stop kind", () => {
    const objectivePlan = clonePlan(completePlan());
    objectivePlan.objective = "scenic";
    expect(() => parseTripPlan(objectivePlan)).toThrow();

    const constraintPlan = clonePlan(completePlan());
    constraintPlan.constraints = [
      {
        type: "weather",
        strength: "must",
        valueText: "avoid rain",
      },
    ];
    expect(() => parseTripPlan(constraintPlan)).toThrow();

    const stopPlan = clonePlan(completePlan());
    const stops = stopPlan.stops as Array<Record<string, unknown>>;
    stops[0] = { ...stops[0], kind: "destination" };
    expect(() => parseTripPlan(stopPlan)).toThrow();
  });

  it("rejects a missing required top-level field", () => {
    const plan = clonePlan(completePlan());
    delete plan.destination;

    expect(() => parseTripPlan(plan)).toThrow();
  });
});
