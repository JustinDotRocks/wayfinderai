import { z } from "zod";
import type { ModelAdapter, ModelCompleteInput } from "../models/index.js";
import { loadPlannerPrompt, PlannerPromptError } from "../prompts/index.js";
import { OrchestratorError } from "./errors.js";
import {
  STARTING_ADDRESS_MAX_LENGTH,
  TRIP_REQUEST_MAX_LENGTH,
} from "./limits.js";
import { tripPlanSchema, type TripPlan } from "./tripPlanSchema.js";

export { STARTING_ADDRESS_MAX_LENGTH, TRIP_REQUEST_MAX_LENGTH };

export type PlanTripInput = {
  tripRequest: string;
  startingAddress?: string;
  locationOn: boolean;
};

export type PlanTripResult =
  | { kind: "plan"; plan: TripPlan }
  | {
      kind: "clarification";
      question: string;
      options: string[];
      plan: TripPlan;
    };

const planTripInputSchema = z.object({
  tripRequest: z.string().trim().min(1).max(TRIP_REQUEST_MAX_LENGTH),
  startingAddress: z
    .string()
    .trim()
    .max(STARTING_ADDRESS_MAX_LENGTH)
    .optional()
    .transform((value) => {
      if (value === undefined || value === "") {
        return undefined;
      }
      return value;
    }),
  locationOn: z.boolean(),
});

export async function planTrip(
  input: PlanTripInput,
  adapter: ModelAdapter,
): Promise<PlanTripResult> {
  const parsedInput = planTripInputSchema.safeParse(input);
  if (!parsedInput.success) {
    throw new OrchestratorError("invalid_input", "Trip request is invalid");
  }

  try {
    loadPlannerPrompt();
  } catch (error) {
    if (error instanceof PlannerPromptError) {
      throw new OrchestratorError("prompt_error", error.message);
    }
    throw error;
  }

  const completeInput: ModelCompleteInput = {
    tripRequest: parsedInput.data.tripRequest,
    locationOn: parsedInput.data.locationOn,
  };
  if (parsedInput.data.startingAddress !== undefined) {
    completeInput.startingAddress = parsedInput.data.startingAddress;
  }

  const maxAttempts = 2;
  let previousError: string | undefined;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const attemptInput: ModelCompleteInput = { ...completeInput };
    if (previousError !== undefined) {
      attemptInput.previousError = previousError;
    }

    const reply = await adapter.complete(attemptInput);

    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(reply);
    } catch {
      if (attempt < maxAttempts) {
        previousError = "The reply was not valid JSON.";
        continue;
      }
      throw new OrchestratorError(
        "invalid_model_json",
        "Model reply was not valid JSON",
      );
    }

    const parsedPlan = tripPlanSchema.safeParse(parsedJson);
    if (!parsedPlan.success) {
      if (attempt < maxAttempts) {
        previousError = "The reply did not match the trip plan schema.";
        continue;
      }
      throw new OrchestratorError(
        "invalid_model_plan",
        "Model reply did not match the trip plan schema",
      );
    }

    const plan = parsedPlan.data;
    if (plan.clarification !== null) {
      return {
        kind: "clarification",
        question: plan.clarification.question,
        options: plan.clarification.options,
        plan,
      };
    }

    return { kind: "plan", plan };
  }

  throw new OrchestratorError(
    "invalid_model_plan",
    "Model reply did not match the trip plan schema",
  );
}
