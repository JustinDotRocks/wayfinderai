import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { env } from "../config/env.js";

const VERSION_PATTERN = /^v[1-9]\d*$/;
const promptsDir = path.dirname(fileURLToPath(import.meta.url));

export class PlannerPromptError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PlannerPromptError";
  }
}

function promptFilename(version: string): string {
  return `planner_${version}.md`;
}

function assertValidVersion(version: string): void {
  if (!VERSION_PATTERN.test(version)) {
    throw new PlannerPromptError(`Invalid planner prompt version: ${version}`);
  }
}

function isNodeError(error: unknown): error is NodeJS.ErrnoException {
  return error instanceof Error && "code" in error;
}

function resolvePromptPath(version: string, filename: string): string {
  const filePath = path.resolve(promptsDir, filename);
  const relative = path.relative(promptsDir, filePath);

  if (relative.startsWith("..") || path.isAbsolute(relative)) {
    throw new PlannerPromptError(`Invalid planner prompt version: ${version}`);
  }

  return filePath;
}

export function loadPlannerPrompt(version?: string): string {
  const resolvedVersion = version ?? env.PROMPT_VERSION;
  assertValidVersion(resolvedVersion);

  const filename = promptFilename(resolvedVersion);
  const filePath = resolvePromptPath(resolvedVersion, filename);

  try {
    return readFileSync(filePath, "utf8");
  } catch (error) {
    if (isNodeError(error) && error.code === "ENOENT") {
      throw new PlannerPromptError(
        `Missing planner prompt file for version ${resolvedVersion}: ${filename}`,
      );
    }

    throw new PlannerPromptError(
      `Could not read planner prompt file for version ${resolvedVersion}: ${filename}`,
    );
  }
}
