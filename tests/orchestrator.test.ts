import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import type { ModelAdapter } from "../server/src/models/index.ts";
import {
  OrchestratorError,
  parseTripPlan,
  planTrip,
  STARTING_ADDRESS_MAX_LENGTH,
  TRIP_REQUEST_MAX_LENGTH,
  type PlanTripInput,
  type TripPlan,
} from "../server/src/orchestrator/index.ts";

function completePlan(): TripPlan {
  return parseTripPlan(
    JSON.parse(
      readFileSync(
        resolve(process.cwd(), "tests/fixtures/trip-plan-complete.json"),
        "utf8",
      ),
    ) as unknown,
  );
}

function mallClarificationPlan(): TripPlan {
  return parseTripPlan({
    objective: "fastest",
    origin: {
      queryText: "current location",
      category: null,
    },
    destination: {
      queryText: "the mall",
      category: null,
    },
    stops: [],
    constraints: [],
    clarification: {
      question: "Which mall should this trip use?",
      options: ["Avalon Mall", "Village Mall", "I will type the mall name"],
    },
    proposedToolCalls: [],
  });
}

function genericCategoryPlan(): TripPlan {
  return parseTripPlan({
    objective: "fastest",
    origin: {
      queryText: "Place A",
      category: null,
    },
    destination: {
      queryText: "Place B",
      category: "landmark",
    },
    stops: [
      {
        queryText: "fuel",
        category: "fuel",
        plannedDurationMin: null,
        kind: "waypoint",
      },
      {
        queryText: "a coffee shop",
        category: "cafe",
        plannedDurationMin: null,
        kind: "waypoint",
      },
    ],
    constraints: [],
    clarification: null,
    proposedToolCalls: [
      { name: "geocodePlace", arguments: { queryText: "Place A" } },
      { name: "geocodePlace", arguments: { queryText: "Place B" } },
      {
        name: "searchNearbyPlaces",
        arguments: { queryText: "fuel", nearQueryText: "Place A" },
      },
      {
        name: "searchNearbyPlaces",
        arguments: { queryText: "a coffee shop", nearQueryText: "Place A" },
      },
      {
        name: "computeRoute",
        arguments: {
          queryTexts: ["Place A", "fuel", "a coffee shop", "Place B"],
        },
      },
    ],
  });
}

function createMockAdapter(reply: string): ModelAdapter & {
  complete: ReturnType<typeof vi.fn<ModelAdapter["complete"]>>;
} {
  return {
    complete: vi.fn<ModelAdapter["complete"]>(async () => reply),
  };
}

function adapterInput(
  adapter: ReturnType<typeof createMockAdapter>,
): Record<string, unknown> {
  const input = adapter.complete.mock.calls[0]?.[0];
  if (!input) {
    throw new Error("Expected adapter.complete to be called");
  }
  return input as Record<string, unknown>;
}

describe("planTrip orchestrator", () => {
  it("returns a typed plan from a mocked clear reply", async () => {
    const fixture = completePlan();
    const adapter = createMockAdapter(JSON.stringify(fixture));

    const result = await planTrip(
      {
        tripRequest:
          "Drive from downtown to Signal Hill, stop at a grocery store near Harbourview Hotel, and be there by 4pm.",
        locationOn: true,
      },
      adapter,
    );

    expect(result).toEqual({ kind: "plan", plan: fixture });
    expect(result.kind).toBe("plan");
    if (result.kind === "plan") {
      expect(result.plan.origin.queryText).toBe("downtown");
      expect(result.plan.destination.queryText).toBe("Signal Hill");
      expect(result.plan.clarification).toBeNull();
    }
  });

  it("passes starting address and location state to the model adapter", async () => {
    const adapter = createMockAdapter(JSON.stringify(completePlan()));

    await planTrip(
      {
        tripRequest: "  Drive from downtown to Signal Hill  ",
        startingAddress: "  Harbourview Hotel  ",
        locationOn: true,
      },
      adapter,
    );

    expect(adapter.complete).toHaveBeenCalledOnce();
    expect(adapter.complete).toHaveBeenCalledWith({
      tripRequest: "Drive from downtown to Signal Hill",
      startingAddress: "Harbourview Hotel",
      locationOn: true,
    });
  });

  it("omits a blank starting address from the model call", async () => {
    const adapter = createMockAdapter(JSON.stringify(completePlan()));

    await planTrip(
      {
        tripRequest: "Drive from downtown to Signal Hill",
        startingAddress: "   ",
        locationOn: false,
      },
      adapter,
    );

    expect(adapter.complete).toHaveBeenCalledWith({
      tripRequest: "Drive from downtown to Signal Hill",
      locationOn: false,
    });
    expect(adapterInput(adapter)).not.toHaveProperty("startingAddress");
  });

  it("returns a mocked clear plan for generic category stops on a clear route", async () => {
    const fixture = genericCategoryPlan();
    const adapter = createMockAdapter(JSON.stringify(fixture));

    const result = await planTrip(
      {
        tripRequest:
          "Drive from Place A to Place B, stop for fuel and a coffee shop.",
        locationOn: true,
      },
      adapter,
    );

    expect(result).toEqual({ kind: "plan", plan: fixture });
    expect(result.kind).toBe("plan");
    if (result.kind === "plan") {
      expect(result.plan.clarification).toBeNull();
      expect(result.plan.stops.map((stop) => stop.queryText)).toEqual([
        "fuel",
        "a coffee shop",
      ]);
      expect(result.plan.proposedToolCalls).toEqual(fixture.proposedToolCalls);
    }
  });

  it("returns the mall clarification without inventing a place", async () => {
    const fixture = mallClarificationPlan();
    const adapter = createMockAdapter(JSON.stringify(fixture));

    const result = await planTrip(
      {
        tripRequest: "Take me to the mall.",
        locationOn: true,
      },
      adapter,
    );

    expect(result.kind).toBe("clarification");
    if (result.kind !== "clarification") {
      throw new Error("Expected a clarification result");
    }

    expect(result.question).toBe("Which mall should this trip use?");
    expect(result.options).toEqual([
      "Avalon Mall",
      "Village Mall",
      "I will type the mall name",
    ]);
    expect(result.plan.origin.queryText).toBe("current location");
    expect(result.plan.destination.queryText).toBe("the mall");
    expect(result.plan.stops).toEqual([]);
    expect(result.plan).toEqual(fixture);
  });

  it("rejects malformed model JSON", async () => {
    const adapter = createMockAdapter("this is not json");

    await expect(
      planTrip(
        {
          tripRequest: "Drive to Signal Hill",
          locationOn: true,
        },
        adapter,
      ),
    ).rejects.toMatchObject({
      name: "OrchestratorError",
      code: "invalid_model_json",
      message: "Model reply was not valid JSON",
    });
  });

  it("rejects an empty or whitespace-only request without calling the adapter", async () => {
    const adapter = createMockAdapter(JSON.stringify(completePlan()));

    await expect(
      planTrip({ tripRequest: "", locationOn: true }, adapter),
    ).rejects.toBeInstanceOf(OrchestratorError);
    await expect(
      planTrip({ tripRequest: "   ", locationOn: true }, adapter),
    ).rejects.toMatchObject({
      name: "OrchestratorError",
      code: "invalid_input",
    });
    expect(adapter.complete).not.toHaveBeenCalled();
  });

  it("rejects an over-cap request without calling the adapter", async () => {
    const adapter = createMockAdapter(JSON.stringify(completePlan()));

    await expect(
      planTrip(
        {
          tripRequest: "a".repeat(TRIP_REQUEST_MAX_LENGTH + 1),
          locationOn: true,
        },
        adapter,
      ),
    ).rejects.toMatchObject({
      name: "OrchestratorError",
      code: "invalid_input",
    });
    expect(adapter.complete).not.toHaveBeenCalled();
  });

  it("rejects a non-boolean locationOn without calling the adapter", async () => {
    const adapter = createMockAdapter(JSON.stringify(completePlan()));

    await expect(
      planTrip(
        {
          tripRequest: "Drive to Signal Hill",
          locationOn: "yes",
        } as unknown as PlanTripInput,
        adapter,
      ),
    ).rejects.toMatchObject({
      name: "OrchestratorError",
      code: "invalid_input",
    });
    expect(adapter.complete).not.toHaveBeenCalled();
  });

  it("does not send latitude, longitude, or coordinate fields to the adapter", async () => {
    const adapter = createMockAdapter(JSON.stringify(completePlan()));

    await planTrip(
      {
        tripRequest: "Drive to Signal Hill",
        startingAddress: "Harbourview Hotel",
        locationOn: true,
        latitude: 47.5615,
        longitude: -52.7126,
      } as unknown as PlanTripInput,
      adapter,
    );

    const input = adapterInput(adapter);
    expect(input).toEqual({
      tripRequest: "Drive to Signal Hill",
      startingAddress: "Harbourview Hotel",
      locationOn: true,
    });
    expect(input).not.toHaveProperty("latitude");
    expect(input).not.toHaveProperty("longitude");
    expect(JSON.stringify(input)).not.toMatch(/latitude/i);
    expect(JSON.stringify(input)).not.toMatch(/longitude/i);
  });

  it("rejects schema-invalid JSON, including extra coordinate keys", async () => {
    const withCoordinates = {
      ...completePlan(),
      origin: {
        queryText: "downtown",
        category: null,
        latitude: 47.5615,
        longitude: -52.7126,
      },
    };
    const adapter = createMockAdapter(JSON.stringify(withCoordinates));

    await expect(
      planTrip(
        {
          tripRequest: "Drive from downtown to Signal Hill",
          locationOn: true,
        },
        adapter,
      ),
    ).rejects.toMatchObject({
      name: "OrchestratorError",
      code: "invalid_model_plan",
      message: "Model reply did not match the trip plan schema",
    });
  });

  it("returns a clarification with proposedToolCalls and does not run tools", async () => {
    const fixture = parseTripPlan({
      ...mallClarificationPlan(),
      proposedToolCalls: [
        {
          name: "geocodePlace",
          arguments: { queryText: "the mall" },
        },
      ],
    });
    const adapter = createMockAdapter(JSON.stringify(fixture));

    const result = await planTrip(
      {
        tripRequest: "Take me to the mall.",
        locationOn: true,
      },
      adapter,
    );

    expect(result.kind).toBe("clarification");
    if (result.kind !== "clarification") {
      throw new Error("Expected a clarification result");
    }

    expect(result.question).toBe("Which mall should this trip use?");
    expect(result.plan.destination.queryText).toBe("the mall");
    expect(result.plan.proposedToolCalls).toEqual(fixture.proposedToolCalls);
  });

  it("rejects an over-cap starting address without calling the adapter", async () => {
    const adapter = createMockAdapter(JSON.stringify(completePlan()));

    await expect(
      planTrip(
        {
          tripRequest: "Drive to Signal Hill",
          startingAddress: "a".repeat(STARTING_ADDRESS_MAX_LENGTH + 1),
          locationOn: true,
        },
        adapter,
      ),
    ).rejects.toMatchObject({
      name: "OrchestratorError",
      code: "invalid_input",
    });
    expect(adapter.complete).not.toHaveBeenCalled();
  });
});

describe("resolvePlan geographic context", () => {
  it("does not send coordinates to the model adapter", async () => {
    const adapter = createMockAdapter(JSON.stringify(completePlan()));
    await planTrip(
      {
        tripRequest: "Drive from downtown to Signal Hill",
        locationOn: true,
      },
      adapter,
    );
    expect(JSON.stringify(adapter.complete.mock.calls[0]?.[0])).not.toMatch(
      /latitude|longitude|planningArea|municipality/,
    );
  });
});
