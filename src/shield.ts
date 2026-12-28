import { clientOf, connectionKey } from "./client.ts";
import { SHIELD_RATE_LIMITED } from "./errors.ts";
import { securityHeaders, type SecurityHeaderOptions } from "./headers.ts";
import { createLimits, type ShieldPaths } from "./paths.ts";
import { createMemoryStore, type ShieldStore, type ShieldWindow } from "./store.ts";

/** Fetch middleware. Structurally the same as a vibe.js server middleware. */
export type ShieldMiddleware = (
  req: Request,
  next: (req?: Request) => Promise<Response>,
) => Promise<Response>;

/** `limit` and `windowMs` count all requests of a client together, except those of `paths`. */
export interface ShieldOptions extends ShieldWindow {
  /**
   * Paths with a limit of their own, or `false` for none. `/api/auth/*` is `/api/auth` and
   * everything below it. The most specific path counts.
   */
  readonly paths?: ShieldPaths;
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
  const limitOf = createLimits({ "/*": { limit, windowMs }, ...options.paths });
  const headers = options.headers === false ? {} : securityHeaders(options.headers);
  return async (req, next) => {
    const { path, window } = limitOf(new URL(req.url).pathname);
    const client = window ? key(req) : undefined;
    const hit =
      window && client !== undefined && (await store.hit(`${path} ${clientOf(client)}`, window));
    if (hit && !hit.allowed) {
      const response = limited(window.limit, hit.retryAfterMs);
      applyHeaders(response.headers, headers, false);
      return response;
    }
    const response = await next();
    const copy = new Response(response.body, response);
    applyHeaders(copy.headers, headers, true);
    if (hit) {
      copy.headers.set("ratelimit-limit", String(window.limit));
      copy.headers.set("ratelimit-remaining", String(hit.remaining));
    }
    return copy;
  };
}
