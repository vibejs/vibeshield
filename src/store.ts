/** How many requests one client may send in which time. */
export interface ShieldWindow {
  /** Requests allowed inside the sliding window. */
  readonly limit: number;
  /** Length of the window in milliseconds. */
  readonly windowMs: number;
}

export interface ShieldHit {
  readonly allowed: boolean;
  /** Requests left in the window after this one. */
  readonly remaining: number;
  /** Milliseconds until the next request is allowed, for a request that is not. */
  readonly retryAfterMs: number;
}

/** Counts the requests. The instances of an app share their limits when they share the store. */
export interface ShieldStore {
  /** Records a request of `key`, unless `window` is full. */
  hit(key: string, window: ShieldWindow): ShieldHit | Promise<ShieldHit>;
}

/** Bounds the memory when a client can choose its key. */
const MAX_KEYS = 100_000;

/** Counts in the memory of this process. */
export function createMemoryStore(): {
  hit(key: string, window: ShieldWindow): ShieldHit;
  /** Keys held in memory. */
  size(): number;
} {
  // The key that has been idle for longest comes first.
  const keys = new Map<string, { readonly times: number[]; readonly expires: number }>();
  return {
    size: () => keys.size,
    hit(key, { limit, windowMs }) {
      const now = Date.now();
      const times = (keys.get(key)?.times ?? []).filter((at) => at > now - windowMs);
      keys.delete(key);
      for (const [idle, { expires }] of keys) {
        if (expires > now && keys.size < MAX_KEYS) break;
        keys.delete(idle);
      }
      const allowed = times.length < limit;
      if (allowed) times.push(now);
      keys.set(key, { times, expires: times[times.length - 1] + windowMs });
      return {
        allowed,
        remaining: limit - times.length,
        retryAfterMs: allowed ? 0 : times[0] + windowMs - now,
      };
    },
  };
}
