export type OrchestratorErrorCode =
  | "invalid_input"
  | "invalid_model_json"
  | "invalid_model_plan"
  | "prompt_error";

export class OrchestratorError extends Error {
  readonly code: OrchestratorErrorCode;

  constructor(code: OrchestratorErrorCode, message: string) {
    super(message);
    this.name = "OrchestratorError";
    this.code = code;
  }
}
