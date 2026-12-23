const STOP_DURATION_MIN: Record<string, number> = {
  fuel: 5,
  coffee: 10,
  pharmacy: 10,
  grocery: 15,
};

const DEFAULT_STOP_DURATION_MIN = 5;

export function estimateStopDurationMin(category: string | null): number {
  if (category === null) {
    return DEFAULT_STOP_DURATION_MIN;
  }

  const key = category.trim().toLowerCase();
  return STOP_DURATION_MIN[key] ?? DEFAULT_STOP_DURATION_MIN;
}
