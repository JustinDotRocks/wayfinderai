import { parseDurationPhrase } from "./durationPhrase.js";

export type ConstraintCheckStatus = "met" | "not_met" | "not_verified";

export type DeadlineBound = "by" | "before";

export type ParsedArrivalDeadline = {
  hour: number; // 0-23
  minute: number; // 0-59
  bound: DeadlineBound;
};

const PREFIXES: ReadonlyArray<{ text: string; bound: DeadlineBound }> = [
  { text: "arrive before", bound: "before" },
  { text: "arrive by", bound: "by" },
  { text: "before", bound: "before" },
  { text: "by", bound: "by" },
];

const TWELVE_HOUR_TIME =
  /^(1[0-2]|[1-9])(?::([0-5]\d))?\s?(am|pm)$/;
const TWENTY_FOUR_HOUR_TIME = /^([01]\d|2[0-3]):([0-5]\d)$/;

function normalizeValueText(valueText: string): string {
  return valueText.trim().replace(/\s+/g, " ").toLowerCase();
}

function parseTwelveHourClock(
  clockText: string,
): { hour: number; minute: number } | null {
  const match = TWELVE_HOUR_TIME.exec(clockText);
  if (!match) return null;

  const hour12 = Number(match[1]);
  const minute = match[2] === undefined ? 0 : Number(match[2]);
  const meridiem = match[3];

  if (hour12 < 1 || hour12 > 12 || minute < 0 || minute > 59) {
    return null;
  }

  let hour = hour12 % 12;
  if (meridiem === "pm") {
    hour += 12;
  }

  return { hour, minute };
}

function parseTwentyFourHourClock(
  clockText: string,
): { hour: number; minute: number } | null {
  const match = TWENTY_FOUR_HOUR_TIME.exec(clockText);
  if (!match) return null;

  const hour = Number(match[1]);
  const minute = Number(match[2]);

  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) {
    return null;
  }

  return { hour, minute };
}

function parseClockTime(
  clockText: string,
): { hour: number; minute: number } | null {
  return parseTwelveHourClock(clockText) ?? parseTwentyFourHourClock(clockText);
}

function splitPrefix(normalized: string): {
  bound: DeadlineBound;
  clockText: string;
} | null {
  for (const prefix of PREFIXES) {
    if (normalized === prefix.text) {
      return null;
    }
    const withSpace = `${prefix.text} `;
    if (normalized.startsWith(withSpace)) {
      return {
        bound: prefix.bound,
        clockText: normalized.slice(withSpace.length),
      };
    }
  }

  return { bound: "by", clockText: normalized };
}

export function parseArrivalDeadline(
  valueText: string,
): ParsedArrivalDeadline | null {
  if (typeof valueText !== "string") {
    return null;
  }

  const normalized = normalizeValueText(valueText);
  if (normalized.length === 0) {
    return null;
  }

  const split = splitPrefix(normalized);
  if (split === null || split.clockText.length === 0) {
    return null;
  }

  const clock = parseClockTime(split.clockText);
  if (clock === null) {
    return null;
  }

  return {
    hour: clock.hour,
    minute: clock.minute,
    bound: split.bound,
  };
}

function localSecondsFromMidnight(departAt: Date): number {
  return (
    departAt.getHours() * 3600 +
    departAt.getMinutes() * 60 +
    departAt.getSeconds() +
    departAt.getMilliseconds() / 1000
  );
}

export function isRelativeDeadline(valueText: string): boolean {
  if (typeof valueText !== "string") {
    return false;
  }
  const normalized = normalizeValueText(valueText);
  return (
    (normalized.startsWith("in ") ||
      normalized.startsWith("arrive in ") ||
      normalized.startsWith("within ")) &&
    parseDurationPhrase(normalized) !== null
  );
}

export function checkArrivalDeadline(input: {
  valueText: string;
  departAt: Date;
  durationSeconds: number;
}): ConstraintCheckStatus {
  if (isRelativeDeadline(input.valueText)) {
    const limitSeconds = parseDurationPhrase(input.valueText);
    if (
      limitSeconds === null ||
      !Number.isFinite(input.durationSeconds) ||
      input.durationSeconds < 0
    ) {
      return "not_verified";
    }
    return input.durationSeconds <= limitSeconds ? "met" : "not_met";
  }

  const parsed = parseArrivalDeadline(input.valueText);
  if (parsed === null) {
    return "not_verified";
  }

  if (!(input.departAt instanceof Date) || Number.isNaN(input.departAt.getTime())) {
    return "not_verified";
  }

  if (!Number.isFinite(input.durationSeconds) || input.durationSeconds < 0) {
    return "not_verified";
  }

  const arrivalSeconds =
    localSecondsFromMidnight(input.departAt) + input.durationSeconds;
  const deadlineSeconds = parsed.hour * 3600 + parsed.minute * 60;

  if (parsed.bound === "by") {
    return arrivalSeconds <= deadlineSeconds ? "met" : "not_met";
  }

  return arrivalSeconds < deadlineSeconds ? "met" : "not_met";
}

export function overrunSeconds(input: {
  valueText: string;
  departAt: Date;
  totalSeconds: number;
}): number | null {
  if (
    !(input.departAt instanceof Date) ||
    Number.isNaN(input.departAt.getTime())
  ) {
    return null;
  }

  if (!Number.isFinite(input.totalSeconds) || input.totalSeconds < 0) {
    return null;
  }

  if (isRelativeDeadline(input.valueText)) {
    const limitSeconds = parseDurationPhrase(input.valueText);
    if (limitSeconds === null) {
      return null;
    }
    return input.totalSeconds - limitSeconds;
  }

  const parsed = parseArrivalDeadline(input.valueText);
  if (parsed === null) {
    return null;
  }

  const arrivalSeconds =
    localSecondsFromMidnight(input.departAt) + input.totalSeconds;
  const deadlineSeconds = parsed.hour * 3600 + parsed.minute * 60;
  return arrivalSeconds - deadlineSeconds;
}
