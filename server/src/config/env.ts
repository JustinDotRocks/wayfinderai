import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import { z } from "zod";

const repoRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../..",
);
const envPath = path.join(repoRoot, ".env");

if (existsSync(envPath)) {
  dotenv.config({ path: envPath });
}

const requiredString = z.string().min(1);

function emptyToUndefined(value: unknown): unknown {
  return value === "" ? undefined : value;
}

const envSchema = z.object({
  DATABASE_URL: requiredString,
  MAPBOX_TOKEN: requiredString,
  OPENAI_API_KEY: requiredString,
  OPENAI_MODEL: z.preprocess(
    emptyToUndefined,
    requiredString.default("gpt-6-luna"),
  ),
  PROMPT_VERSION: z.preprocess(emptyToUndefined, requiredString.default("v1")),
  PORT: z.preprocess(
    emptyToUndefined,
    z.coerce.number().int().positive().max(65535).default(3000),
  ),
});

const requiredNames = new Set([
  "DATABASE_URL",
  "MAPBOX_TOKEN",
  "OPENAI_API_KEY",
]);

function formatEnvErrors(error: z.ZodError): string {
  const names = [
    ...new Set(
      error.issues
        .map((issue) => issue.path[0])
        .filter((name): name is string => typeof name === "string"),
    ),
  ];

  return names
    .map((name) =>
      requiredNames.has(name)
        ? `Missing required environment variable: ${name}`
        : `Invalid environment variable: ${name}`,
    )
    .join("\n");
}

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error(formatEnvErrors(parsed.error));
  process.exit(1);
}

export const env = parsed.data;
