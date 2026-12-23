import type { ConstraintCheckStatus } from "./arrivalDeadline.js";
import { parseDurationPhrase } from "./durationPhrase.js";

export function checkMaxDetour(input: {
  valueText: string;
  detourSeconds: number | null;
}): ConstraintCheckStatus {
  const limit = parseDurationPhrase(input.valueText);
  if (
    limit === null ||
    input.detourSeconds === null ||
    !Number.isFinite(input.detourSeconds) ||
    input.detourSeconds < 0
  ) {
    return "not_verified";
  }

  return input.detourSeconds <= limit ? "met" : "not_met";
}
