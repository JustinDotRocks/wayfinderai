import { env } from "../config/env.js";

export type ModelAdapterConfig = {
  model: string;
};

export interface ModelAdapter {
  complete(input: string): Promise<string>;
}

export function getModelAdapterConfig(): ModelAdapterConfig {
  return { model: env.OPENAI_MODEL };
}
