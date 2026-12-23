export type ModelCompleteInput = {
  tripRequest: string;
  startingAddress?: string;
  locationOn: boolean;
  previousError?: string;
};

export type ModelAdapterErrorCode = "timeout" | "provider_error" | "invalid_input";

export class ModelAdapterError extends Error {
  readonly code: ModelAdapterErrorCode;
  readonly status?: number;

  constructor(code: ModelAdapterErrorCode, message: string, status?: number) {
    super(message);
    this.name = "ModelAdapterError";
    this.code = code;
    if (status !== undefined) {
      this.status = status;
    }
  }
}

export interface ModelAdapter {
  complete(input: ModelCompleteInput): Promise<string>;
}

export type ModelAdapterConfig = {
  model: string;
};
