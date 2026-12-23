import { MapboxAdapterError } from "../maps/index.js";
import { ModelAdapterError } from "../models/index.js";
import { ToolRegistryError } from "../tools/errors.js";
import { OrchestratorError } from "./errors.js";

export type PlanFailureBody = {
  error: string;
  code: string;
  retryable: boolean;
};

export type PlanFailure = {
  status: number;
  body: PlanFailureBody;
};

function planFailed(): PlanFailure {
  return {
    status: 502,
    body: {
      error: "Plan request failed",
      code: "plan_failed",
      retryable: false,
    },
  };
}

export function describePlanFailure(error: unknown): PlanFailure {
  if (error instanceof ModelAdapterError) {
    if (error.code === "timeout") {
      return {
        status: 504,
        body: {
          error: "The planner took too long. Please try again.",
          code: "model_timeout",
          retryable: true,
        },
      };
    }
    if (error.code === "provider_error") {
      return {
        status: 502,
        body: {
          error: "The planner is unavailable right now. Please try again.",
          code: "model_unavailable",
          retryable: true,
        },
      };
    }
    return planFailed();
  }

  if (error instanceof OrchestratorError) {
    if (
      error.code === "invalid_model_json" ||
      error.code === "invalid_model_plan"
    ) {
      return {
        status: 502,
        body: {
          error: "The planner returned a plan we could not use. Please try again.",
          code: "invalid_plan",
          retryable: true,
        },
      };
    }
    return planFailed();
  }

  if (error instanceof MapboxAdapterError) {
    if (error.code === "timeout") {
      return {
        status: 504,
        body: {
          error: "The map service took too long. Please try again.",
          code: "maps_timeout",
          retryable: true,
        },
      };
    }
    if (error.code === "mapbox_error") {
      return {
        status: 502,
        body: {
          error: "The map service is unavailable right now. Please try again.",
          code: "maps_unavailable",
          retryable: true,
        },
      };
    }
    return planFailed();
  }

  if (error instanceof ToolRegistryError && error.code === "place_not_found") {
    return {
      status: 422,
      body: {
        error: "We could not find one of those places. Try a more specific name.",
        code: "place_not_found",
        retryable: false,
      },
    };
  }

  return planFailed();
}
