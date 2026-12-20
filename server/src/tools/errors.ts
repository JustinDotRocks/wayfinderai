export type ToolRegistryErrorCode =
  | "unknown_tool"
  | "invalid_arguments"
  | "missing_location"
  | "place_not_found";

export class ToolRegistryError extends Error {
  readonly code: ToolRegistryErrorCode;

  constructor(code: ToolRegistryErrorCode, message: string) {
    super(message);
    this.name = "ToolRegistryError";
    this.code = code;
  }
}
