import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { env } from "../config/env.js";
import {
  ModelAdapterError,
  type ModelAdapter,
  type ModelAdapterConfig,
  type ModelCompleteInput,
} from "./types.js";

const OPENAI_RESPONSES_URL = "https://api.openai.com/v1/responses";
const DEFAULT_TIMEOUT_MS = 10000;
const PROMPTS_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../prompts",
);

type FetchFn = typeof fetch;

export type CreateModelAdapterOptions = {
  apiKey?: string;
  model?: string;
  fetchFn?: FetchFn;
  timeoutMs?: number;
  promptText?: string;
};

export function getModelAdapterConfig(): ModelAdapterConfig {
  return { model: env.OPENAI_MODEL };
}

export function createModelAdapter(
  options: CreateModelAdapterOptions = {},
): ModelAdapter {
  const apiKey = options.apiKey ?? env.OPENAI_API_KEY;
  const model = options.model ?? env.OPENAI_MODEL;
  const fetchFn = options.fetchFn ?? fetch;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  let promptPromise: Promise<string> | undefined;

  async function getPromptText(): Promise<string> {
    if (options.promptText !== undefined) {
      return options.promptText;
    }
    promptPromise ??= loadPlannerPrompt();
    return promptPromise;
  }

  return {
    async complete(input: ModelCompleteInput): Promise<string> {
      if (input.tripRequest.trim() === "") {
        throw new ModelAdapterError(
          "invalid_input",
          "Trip request must not be empty",
        );
      }

      const instructions = await getPromptText();
      const body = JSON.stringify({
        model,
        instructions,
        input: buildTripInput(input),
        text: { format: { type: "json_object" } },
      });

      let response: Response;
      try {
        response = await fetchFn(OPENAI_RESPONSES_URL, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${apiKey}`,
            "Content-Type": "application/json",
          },
          body,
          signal: AbortSignal.timeout(timeoutMs),
        });
      } catch (error) {
        throwIfTimeout(error);
        throw new ModelAdapterError("provider_error", "OpenAI request failed");
      }

      if (response.status < 200 || response.status > 299) {
        throw new ModelAdapterError(
          "provider_error",
          "OpenAI request failed",
          response.status,
        );
      }

      let payload: unknown;
      try {
        payload = await response.json();
      } catch (error) {
        throwIfTimeout(error);
        throw new ModelAdapterError("provider_error", "OpenAI request failed");
      }

      const text = extractOutputText(payload);
      if (text === undefined) {
        throw new ModelAdapterError("provider_error", "OpenAI request failed");
      }
      return text;
    },
  };
}

function buildTripInput(input: ModelCompleteInput): string {
  const lines = ["Return JSON only.", "", "Trip request:", input.tripRequest, ""];
  if (input.previousError !== undefined) {
    lines.push(
      `Previous reply was rejected: ${input.previousError}`,
      "Return JSON only that matches the schema.",
    );
  }
  const startingAddress = input.startingAddress?.trim() ?? "";
  if (startingAddress !== "") {
    lines.push("Starting address:", startingAddress, "");
  }
  lines.push(`Location is on: ${input.locationOn ? "true" : "false"}`);
  return lines.join("\n");
}

async function loadPlannerPrompt(): Promise<string> {
  const version = env.PROMPT_VERSION;
  const filePath = path.resolve(PROMPTS_DIR, `planner_${version}.md`);
  if (!filePath.startsWith(PROMPTS_DIR + path.sep)) {
    throw new ModelAdapterError(
      "provider_error",
      `Missing planner prompt version ${version}`,
    );
  }

  try {
    return await readFile(filePath, "utf8");
  } catch {
    throw new ModelAdapterError(
      "provider_error",
      `Missing planner prompt version ${version}`,
    );
  }
}

function extractOutputText(payload: unknown): string | undefined {
  if (!isRecord(payload) || !Array.isArray(payload.output)) {
    return undefined;
  }

  const parts: string[] = [];
  for (const item of payload.output) {
    if (!isRecord(item) || item.type !== "message" || !Array.isArray(item.content)) {
      continue;
    }
    for (const part of item.content) {
      if (
        isRecord(part) &&
        part.type === "output_text" &&
        typeof part.text === "string"
      ) {
        parts.push(part.text);
      }
    }
  }

  if (parts.length === 0) {
    return undefined;
  }
  return parts.join("");
}

function throwIfTimeout(error: unknown): void {
  if (isAbortOrTimeout(error)) {
    throw new ModelAdapterError("timeout", "OpenAI request timed out");
  }
}

function isAbortOrTimeout(error: unknown): boolean {
  if (!error || typeof error !== "object" || !("name" in error)) {
    return false;
  }
  return error.name === "AbortError" || error.name === "TimeoutError";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}
