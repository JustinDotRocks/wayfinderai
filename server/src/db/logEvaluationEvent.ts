import { Prisma } from "@prisma/client";
import { prisma } from "./prisma.js";

const LOCATION_KEY =
  /^(lat|lng|lon|latitude|longitude|coordinates?|geometry|gps|currentLocation|fullAddress|planningArea|municipality|region|country|regionName|regionCode|regionCodeFull|countryName|countryCode|placeName|localityName|neighborhoodName|districtName|near|proximity|reverseGeocode)$/i;

export const LIVE_PLAN_MODEL_PARAMETERS = {
  format: { type: "json_object" },
} as const;

export type EvaluationLogInput = {
  tripId?: string | null;
  model: string;
  modelParameters: unknown;
  promptVersion: string;
  latencyMs: number;
  toolCalls: unknown;
  outcome: "planned" | "clarification" | "error";
  errorType?: string | null;
};

export async function logEvaluationEvent(
  input: EvaluationLogInput,
): Promise<void> {
  await prisma.evaluationEvent.create({
    data: {
      tripId: input.tripId ?? null,
      caseId: "live-plan",
      model: input.model,
      modelParameters: sanitizeJson(
        input.modelParameters,
      ) as Prisma.InputJsonValue,
      promptVersion: input.promptVersion,
      latencyMs: input.latencyMs,
      toolCallsJson: sanitizeJson(input.toolCalls ?? []) as Prisma.InputJsonValue,
      outcome: input.outcome,
      errorType: input.errorType ?? null,
    },
  });
}

export function livePlanConfig(): {
  model: string;
  promptVersion: string;
  modelParameters: typeof LIVE_PLAN_MODEL_PARAMETERS;
} {
  return {
    model: process.env.OPENAI_MODEL?.trim() || "gpt-6-luna",
    promptVersion: process.env.PROMPT_VERSION?.trim() || "v1",
    modelParameters: LIVE_PLAN_MODEL_PARAMETERS,
  };
}

function sanitizeJson(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(sanitizeJson);
  }
  if (value && typeof value === "object") {
    const sanitized: Record<string, unknown> = {};
    for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
      if (LOCATION_KEY.test(key)) continue;
      sanitized[key] = sanitizeJson(nested);
    }
    return sanitized;
  }
  return value;
}
