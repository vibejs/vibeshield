import { HttpError, type Middleware } from "@usevibejs/server";
import { clientOf, connectionKey } from "./client.ts";
import { SHIELD_RATE_LIMITED } from "./errors.ts";
import { securityHeaders, type SecurityHeaderOptions } from "./headers.ts";
import { createLimits, type ShieldPaths } from "./paths.ts";
import { createMemoryStore, type ShieldStore, type ShieldWindow } from "./store.ts";

/** `limit` and `windowMs` count all requests of a client together, except those of `paths`. */
export interface ShieldOptions extends ShieldWindow {
  /**
   * Paths with a limit of their own, or `false` for none. `/api/auth/*` is `/api/auth` and
   * everything below it. The most specific path counts.
   */
  readonly paths?: ShieldPaths;
  /**
   * Who sent the request; `undefined` does not limit it. The default is the address of the client,
   * which needs `trustProxy` in the app options behind a proxy. A call inside the process has none.
   * An IPv6 address counts as its /64 network.
   */
  readonly key?: (req: Request) => string | undefined;
  /** Where the requests are counted. The default is the memory of this process. */
  readonly store?: ShieldStore;
  /** Security headers added to every response. `false` adds none. */
  readonly headers?: SecurityHeaderOptions | false;
}

/**
 * Sliding-window rate limit and security headers. The limiter does not know about authentication.
 */
export function createShield(options: ShieldOptions): Middleware {
  const { limit, windowMs, key = connectionKey(), store = createMemoryStore() } = options;
  const limitOf = createLimits({ "/*": { limit, windowMs }, ...options.paths });
  const headers = options.headers === false ? {} : securityHeaders(options.headers);
  return async (req, next) => {
    const { path, window } = limitOf(new URL(req.url).pathname);
    const client = window ? key(req) : undefined;
    const hit =
      window && client !== undefined && (await store.hit(`${path} ${clientOf(client)}`, window));
    if (hit && !hit.allowed) {
      throw new HttpError(429, SHIELD_RATE_LIMITED, "Rate limit exceeded.", {
        headers: {
          ...headers,
          "retry-after": String(Math.max(1, Math.ceil(hit.retryAfterMs / 1000))),
          "ratelimit-limit": String(window.limit),
          "ratelimit-remaining": "0",
        },
      });
    }
    const response = await next();
    const copy = new Response(response.body, response);
    for (const [name, value] of Object.entries(headers)) {
      if (!copy.headers.has(name)) copy.headers.set(name, value);
    }
    if (hit) {
      copy.headers.set("ratelimit-limit", String(window.limit));
      copy.headers.set("ratelimit-remaining", String(hit.remaining));
    }
    return copy;
  };
}
