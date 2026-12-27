import { clientOf, connectionKey } from "./client.ts";
import { SHIELD_INVALID_CONFIG, SHIELD_RATE_LIMITED, ShieldError } from "./errors.ts";
import { securityHeaders, type SecurityHeaderOptions } from "./headers.ts";
import { createMemoryStore, type ShieldStore, type ShieldWindow } from "./store.ts";

/** Fetch middleware. Structurally the same as a vibe.js server middleware. */
export type ShieldMiddleware = (
  req: Request,
  next: (req?: Request) => Promise<Response>,
) => Promise<Response>;

export interface ShieldOptions extends ShieldWindow {
  /**
   * Who sent the request; `undefined` does not limit it. The default is the address of the
   * connection. A call inside the process has none. Behind a proxy, read the address that your
   * proxy sets. An IPv6 address counts as its /64 network.
   */
  readonly key?: (req: Request) => string | undefined;
  /** Where the requests are counted. The default is the memory of this process. */
  readonly store?: ShieldStore;
  /** Security headers added to every response. `false` adds none. */
  readonly headers?: SecurityHeaderOptions | false;
}

function assertWindow({ limit, windowMs }: ShieldWindow): void {
  if (!Number.isInteger(limit) || limit < 1) {
    throw new ShieldError(SHIELD_INVALID_CONFIG, "limit must be a whole number of at least 1.");
  }
  // A smaller number is a window in seconds.
  if (!Number.isInteger(windowMs) || windowMs < 1000) {
    throw new ShieldError(
      SHIELD_INVALID_CONFIG,
      "windowMs must be a whole number of milliseconds, at least 1000.",
    );
  }
}

function applyHeaders(
  target: Headers,
  headers: Readonly<Record<string, string>>,
  skipExisting: boolean,
): void {
  for (const [name, value] of Object.entries(headers)) {
    if (skipExisting && target.has(name)) continue;
    target.set(name, value);
  }
}

function limited(limit: number, retryAfterMs: number): Response {
  const retryAfter = Math.max(1, Math.ceil(retryAfterMs / 1000));
  const body = {
    type: "about:blank",
    title: "Too Many Requests",
    status: 429,
    code: SHIELD_RATE_LIMITED,
    detail: "Rate limit exceeded.",
  };
  return new Response(JSON.stringify(body), {
    status: 429,
    headers: {
      "content-type": "application/problem+json",
      "retry-after": String(retryAfter),
      "ratelimit-limit": String(limit),
      "ratelimit-remaining": "0",
    },
  });
}

/**
 * Sliding-window rate limit and security headers. The limiter does not know about authentication.
 */
export function createShield(options: ShieldOptions): ShieldMiddleware {
  const { limit, windowMs, key = connectionKey(), store = createMemoryStore() } = options;
  assertWindow(options);
  const headers = options.headers === false ? {} : securityHeaders(options.headers);
  return async (req, next) => {
    const client = key(req);
    const hit =
      client === undefined ? undefined : await store.hit(clientOf(client), { limit, windowMs });
    if (hit && !hit.allowed) {
      const response = limited(limit, hit.retryAfterMs);
      applyHeaders(response.headers, headers, false);
      return response;
    }
    const response = await next();
    const copy = new Response(response.body, response);
    applyHeaders(copy.headers, headers, true);
    if (hit) {
      copy.headers.set("ratelimit-limit", String(limit));
      copy.headers.set("ratelimit-remaining", String(hit.remaining));
    }
    return copy;
  };
}
