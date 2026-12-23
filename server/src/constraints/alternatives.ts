import {
  isRelativeDeadline,
  overrunSeconds,
  parseArrivalDeadline,
} from "./arrivalDeadline.js";
import { estimateStopDurationMin } from "./stopDurations.js";

export type AlternativeKind =
  | "depart_earlier"
  | "drop_stop"
  | "later_deadline";

export type Alternative = {
  kind: AlternativeKind;
  label: string;
};

export type AlternativeConstraint = {
  type: string;
  strength: string;
  valueText: string;
  status: string;
};

export type AlternativeStop = {
  queryText: string;
  category: string | null;
};

export function buildAlternatives(input: {
  constraints: AlternativeConstraint[];
  departAt: Date;
  totalSeconds: number;
  stops: AlternativeStop[];
}): Alternative[] {
  const failed = input.constraints.find(
    (constraint) =>
      constraint.type === "arrival_deadline" &&
      constraint.strength === "must" &&
      constraint.status === "not_met",
  );
  if (!failed) {
    return [];
  }

  const overrun = overrunSeconds({
    valueText: failed.valueText,
    departAt: input.departAt,
    totalSeconds: input.totalSeconds,
  });
  const parsedClock = parseArrivalDeadline(failed.valueText);
  if (
    overrun === null ||
    overrun < 0 ||
    (overrun === 0 && parsedClock?.bound !== "before")
  ) {
    return [];
  }

  const alternatives: Alternative[] = [];
  let leaveMinutes = Math.ceil(overrun / 60);
  if (parsedClock?.bound === "before") {
    leaveMinutes += 1;
  }
  alternatives.push({
    kind: "depart_earlier",
    label: `Leave ${leaveMinutes} min earlier`,
  });

  const hasMustStopOrder = input.constraints.some(
    (constraint) =>
      constraint.type === "stop_order" && constraint.strength === "must",
  );
  if (!hasMustStopOrder) {
    for (const stop of input.stops) {
      const minutes = estimateStopDurationMin(stop.category);
      if (minutes * 60 >= overrun) {
        alternatives.push({
          kind: "drop_stop",
          label: `Drop ${stop.queryText} (saves about ${minutes} min of visit time; drive time is not recalculated)`,
        });
      }
    }
  }

  if (!isRelativeDeadline(failed.valueText) && parsedClock !== null) {
    const laterMinutes = Math.ceil(overrun / 60);
    const newMinutesFromMidnight =
      parsedClock.hour * 60 + parsedClock.minute + laterMinutes;
    if (newMinutesFromMidnight < 24 * 60) {
      alternatives.push({
        kind: "later_deadline",
        label: `Arrive by ${formatClock(newMinutesFromMidnight)} instead`,
      });
    }
  }

  return alternatives;
}

function formatClock(minutesFromMidnight: number): string {
  const hour24 = Math.floor(minutesFromMidnight / 60);
  const minute = minutesFromMidnight % 60;
  const meridiem = hour24 >= 12 ? "pm" : "am";
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
  return `${hour12}:${String(minute).padStart(2, "0")} ${meridiem}`;
}
