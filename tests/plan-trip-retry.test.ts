import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  ModelAdapterError,
  type ModelAdapter,
  type ModelCompleteInput,
} from "../server/src/models/index.ts";
import {
  parseTripPlan,
  planTrip,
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

function createSequenceAdapter(
  replies: Array<string | ModelAdapterError>,
): ModelAdapter & {
  complete: ReturnType<typeof vi.fn<ModelAdapter["complete"]>>;
} {
  let index = 0;
  return {
    complete: vi.fn<ModelAdapter["complete"]>(async () => {
      const next = replies[index];
      index += 1;
      if (next === undefined) {
        throw new Error("Unexpected extra complete call");
      }
      if (next instanceof ModelAdapterError) {
        throw next;
      }
      return next;
    }),
  };
}

function completeInput(
  adapter: ReturnType<typeof createSequenceAdapter>,
  callIndex: number,
): ModelCompleteInput {
  const input = adapter.complete.mock.calls[callIndex]?.[0];
  if (!input) {
    throw new Error(`Expected adapter.complete call ${callIndex + 1}`);
  }
  return input;
}

const tripInput = {
  tripRequest: "Drive from downtown to Signal Hill",
  locationOn: true,
};

describe("planTrip retry on bad planner JSON", () => {
  it("retries once after invalid JSON and returns a valid plan", async () => {
    const fixture = completePlan();
    const badReply = "this is not json";
    const adapter = createSequenceAdapter([
      badReply,
      JSON.stringify(fixture),
    ]);

    const result = await planTrip(tripInput, adapter);

    expect(result).toEqual({ kind: "plan", plan: fixture });
    expect(adapter.complete).toHaveBeenCalledTimes(2);
    expect(completeInput(adapter, 0)).toEqual({
      tripRequest: tripInput.tripRequest,
      locationOn: true,
    });
    expect(completeInput(adapter, 0)).not.toHaveProperty("previousError");
    expect(completeInput(adapter, 1)).toEqual({
      tripRequest: tripInput.tripRequest,
      locationOn: true,
      previousError: "The reply was not valid JSON.",
    });
    expect(completeInput(adapter, 1).previousError).not.toBe(badReply);
  });

  it("retries once after a schema-invalid plan and returns a valid plan", async () => {
    const fixture = completePlan();
    const schemaInvalid = JSON.stringify({
      ...fixture,
      origin: {
        queryText: "downtown",
        category: null,
        latitude: 47.5615,
        longitude: -52.7126,
      },
    });
    const adapter = createSequenceAdapter([
      schemaInvalid,
      JSON.stringify(fixture),
    ]);

    const result = await planTrip(tripInput, adapter);

    expect(result).toEqual({ kind: "plan", plan: fixture });
    expect(adapter.complete).toHaveBeenCalledTimes(2);
    expect(completeInput(adapter, 1).previousError).toBe(
      "The reply did not match the trip plan schema.",
    );
  });

  it("throws invalid_model_json after two invalid JSON replies", async () => {
    const adapter = createSequenceAdapter([
      "this is not json",
      "still not json",
    ]);

    await expect(planTrip(tripInput, adapter)).rejects.toMatchObject({
      name: "OrchestratorError",
      code: "invalid_model_json",
      message: "Model reply was not valid JSON",
    });
    expect(adapter.complete).toHaveBeenCalledTimes(2);
  });

  it("throws invalid_model_plan after two schema-invalid replies", async () => {
    const schemaInvalid = JSON.stringify({ objective: "fastest" });
    const adapter = createSequenceAdapter([schemaInvalid, schemaInvalid]);

    await expect(planTrip(tripInput, adapter)).rejects.toMatchObject({
      name: "OrchestratorError",
      code: "invalid_model_plan",
      message: "Model reply did not match the trip plan schema",
    });
    expect(adapter.complete).toHaveBeenCalledTimes(2);
  });

  it("returns a valid first plan after exactly one model call", async () => {
    const fixture = completePlan();
    const adapter = createSequenceAdapter([JSON.stringify(fixture)]);

    const result = await planTrip(tripInput, adapter);

    expect(result).toEqual({ kind: "plan", plan: fixture });
    expect(adapter.complete).toHaveBeenCalledTimes(1);
    expect(completeInput(adapter, 0)).not.toHaveProperty("previousError");
  });

  it("returns a valid first clarification after exactly one model call", async () => {
    const fixture = mallClarificationPlan();
    const adapter = createSequenceAdapter([JSON.stringify(fixture)]);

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
    expect(result.plan).toEqual(fixture);
    expect(adapter.complete).toHaveBeenCalledTimes(1);
  });

  it("does not retry an adapter timeout and rethrows the same error", async () => {
    const timeoutError = new ModelAdapterError(
      "timeout",
      "OpenAI request timed out",
    );
    const adapter = createSequenceAdapter([timeoutError]);

    await expect(planTrip(tripInput, adapter)).rejects.toBe(timeoutError);
    expect(adapter.complete).toHaveBeenCalledTimes(1);
  });
});
