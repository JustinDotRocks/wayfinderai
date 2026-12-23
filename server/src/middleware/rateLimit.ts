import type { NextFunction, Request, Response } from "express";

type RateLimitEntry = {
  windowStart: number;
  count: number;
};

export function createRateLimit(options: {
  limit: number;
  windowMs: number;
  now?: () => number;
}) {
  const { limit, windowMs } = options;
  const now = options.now ?? Date.now;
  const hits = new Map<string, RateLimitEntry>();

  return function rateLimit(
    req: Request,
    res: Response,
    next: NextFunction,
  ): void {
    const current = now();

    for (const [key, entry] of hits) {
      if (current - entry.windowStart >= windowMs) {
        hits.delete(key);
      }
    }

    const key = req.sessionId ?? req.ip ?? "unknown";
    const existing = hits.get(key);
    const entry = existing ?? { windowStart: current, count: 0 };
    entry.count += 1;
    if (!existing) {
      hits.set(key, entry);
    }

    if (entry.count <= limit) {
      next();
      return;
    }

    const retryAfterSeconds = Math.max(
      1,
      Math.ceil((entry.windowStart + windowMs - current) / 1000),
    );
    res.setHeader("Retry-After", String(retryAfterSeconds));
    res.status(429).json({
      error: "Too many plan requests. Try again shortly.",
      code: "rate_limited",
      retryAfterSeconds,
    });
  };
}
