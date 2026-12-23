const PREFIXES = [
  "arrive in ",
  "no more than ",
  "at most ",
  "within ",
  "arrive ",
  "up to ",
  "in ",
] as const;

const DURATION_PATTERN =
  /^(\d{1,3}) (min|mins|minute|minutes|h|hr|hrs|hour|hours)$/;

const HOUR_UNITS = new Set(["h", "hr", "hrs", "hour", "hours"]);

function normalizeDurationText(text: string): string {
  return text.trim().replace(/\s+/g, " ").toLowerCase();
}

export function parseDurationPhrase(text: string): number | null {
  if (typeof text !== "string") {
    return null;
  }

  let normalized = normalizeDurationText(text);
  if (normalized.length === 0) {
    return null;
  }

  for (const prefix of PREFIXES) {
    if (normalized.startsWith(prefix)) {
      normalized = normalized.slice(prefix.length);
      break;
    }
  }

  const match = DURATION_PATTERN.exec(normalized);
  if (!match) {
    return null;
  }

  const count = Number(match[1]);
  const unit = match[2]!;
  return HOUR_UNITS.has(unit) ? count * 3600 : count * 60;
}
