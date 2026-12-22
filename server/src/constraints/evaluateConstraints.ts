import {
  checkArrivalDeadline,
  type ConstraintCheckStatus,
} from "./arrivalDeadline.js";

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
        : "not_verified",
  }));
}
