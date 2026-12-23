import {
  checkArrivalDeadline,
  type ConstraintCheckStatus,
} from "./arrivalDeadline.js";
import { checkMaxDetour } from "./maxDetour.js";

export type ConstraintInput = {
  type: string;
  strength: string;
  valueText: string;
};

export type EvaluatedConstraint = ConstraintInput & {
  status: ConstraintCheckStatus;
};

export function evaluateConstraints(
  constraints: ConstraintInput[],
  departAt: Date,
  durationSeconds: number,
  detourSeconds?: number | null,
): EvaluatedConstraint[] {
  return constraints.map((constraint) => ({
    type: constraint.type,
    strength: constraint.strength,
    valueText: constraint.valueText,
    status:
      constraint.type === "arrival_deadline"
        ? checkArrivalDeadline({
            valueText: constraint.valueText,
            departAt,
            durationSeconds,
          })
        : constraint.type === "max_detour"
          ? checkMaxDetour({
              valueText: constraint.valueText,
              detourSeconds: detourSeconds ?? null,
            })
          : "not_verified",
  }));
}
