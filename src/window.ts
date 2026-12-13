import { SHIELD_INVALID_CONFIG, ShieldError } from "./errors.ts";

export interface WindowDecision {
  readonly allowed: boolean;
  readonly limit: number;
  readonly remaining: number;
  readonly retryAfterMs: number;
}

/**
 * An in-memory sliding window. A hit ages out `windowMs` after it was recorded.
 * The store is process-local and does not call the network.
 */
export function createMemoryWindow(options: {
  readonly limit: number;
  readonly windowMs: number;
}): {
  hit(key: string, now: number): WindowDecision;
  /** Keys held in memory. */
  size(): number;
} {
  if (!Number.isInteger(options.limit) || options.limit < 1) {
    throw new ShieldError(SHIELD_INVALID_CONFIG, "limit must be a positive integer.");
  }
  if (!Number.isInteger(options.windowMs) || options.windowMs < 1) {
    throw new ShieldError(SHIELD_INVALID_CONFIG, "windowMs must be a positive integer.");
  }
  const hits = new Map<string, number[]>();
  let swept = Number.NEGATIVE_INFINITY;
  return {
    size: () => hits.size,
    hit(key, now) {
      const from = now - options.windowMs;
      // Drops idle keys at most once per window, so memory follows the active keys only.
      if (now - swept >= options.windowMs) {
        swept = now;
        for (const [name, times] of hits) if (times[times.length - 1] <= from) hits.delete(name);
      }
      const recent = (hits.get(key) ?? []).filter((at) => at > from);
      if (recent.length >= options.limit) {
        hits.set(key, recent);
        return {
          allowed: false,
          limit: options.limit,
          remaining: 0,
          retryAfterMs: recent[0] + options.windowMs - now,
        };
      }
      recent.push(now);
      hits.set(key, recent);
      return {
        allowed: true,
        limit: options.limit,
        remaining: options.limit - recent.length,
        retryAfterMs: 0,
      };
    },
  };
}
