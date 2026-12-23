import {
  parseArrivalDeadline,
  type ConstraintCheckStatus,
} from "./arrivalDeadline.js";
import { parseDurationPhrase } from "./durationPhrase.js";

export type ExplainRouteConstraint = {
  type: string;
  strength: string;
  valueText: string;
  status: ConstraintCheckStatus;
};

function normalizeValueText(valueText: string): string {
  return valueText.trim().replace(/\s+/g, " ").toLowerCase();
}

function wholeMinutes(seconds: number): number {
  return Math.round(seconds / 60);
}

function isRelativeDeadline(valueText: string): boolean {
  const normalized = normalizeValueText(valueText);
  return (
    (normalized.startsWith("in ") ||
      normalized.startsWith("arrive in ") ||
      normalized.startsWith("within ")) &&
    parseDurationPhrase(normalized) !== null
  );
}

function formatClock(hour: number, minute: number): string {
  const meridiem = hour >= 12 ? "pm" : "am";
  const hour12 = hour % 12 === 0 ? 12 : hour % 12;
  if (minute === 0) {
    return `${hour12} ${meridiem}`;
  }
  return `${hour12}:${String(minute).padStart(2, "0")} ${meridiem}`;
}

function statusWord(status: ConstraintCheckStatus): "met" | "not met" {
  return status === "met" ? "met" : "not met";
}

export function explainRoute(input: {
  driveSeconds: number;
  visitSeconds: number;
  detourSeconds: number | null;
  constraints: ExplainRouteConstraint[];
}): string {
  const driveMin = wholeMinutes(input.driveSeconds);
  const visitMin = wholeMinutes(input.visitSeconds);
  const totalMin = wholeMinutes(input.driveSeconds + input.visitSeconds);
  const parts = [
    `Driving takes ${driveMin} min and stops add ${visitMin} min, ${totalMin} min in total.`,
  ];

  for (const constraint of input.constraints) {
    if (constraint.type !== "arrival_deadline") {
      continue;
    }
    if (constraint.status === "not_verified") {
      continue;
    }

    if (isRelativeDeadline(constraint.valueText)) {
      const limitSeconds = parseDurationPhrase(constraint.valueText);
      if (limitSeconds === null) {
        continue;
      }
      parts.push(
        `Arrival deadline (in ${wholeMinutes(limitSeconds)} min): ${statusWord(constraint.status)}.`,
      );
      continue;
    }

    const parsed = parseArrivalDeadline(constraint.valueText);
    if (parsed === null) {
      continue;
    }
    parts.push(
      `Arrival deadline (${parsed.bound} ${formatClock(parsed.hour, parsed.minute)}): ${statusWord(constraint.status)}.`,
    );
  }

  if (input.detourSeconds !== null) {
    for (const constraint of input.constraints) {
      if (constraint.type !== "max_detour") {
        continue;
      }
      if (constraint.status === "not_verified") {
        continue;
      }
      const limitSeconds = parseDurationPhrase(constraint.valueText);
      if (limitSeconds === null) {
        continue;
      }
      const limitMin = wholeMinutes(limitSeconds);
      if (constraint.status === "met") {
        parts.push(`Max detour (${limitMin} min): met.`);
      } else {
        parts.push(
          `Max detour (${limitMin} min): not met, the route adds ${wholeMinutes(input.detourSeconds)} min over the direct route.`,
        );
      }
    }
  }

  const unverifiedCount = input.constraints.filter(
    (constraint) => constraint.status === "not_verified",
  ).length;
  if (unverifiedCount === 1) {
    parts.push("1 constraint could not be verified.");
  } else if (unverifiedCount > 1) {
    parts.push(`${unverifiedCount} constraints could not be verified.`);
  }

  return parts.join(" ");
}
