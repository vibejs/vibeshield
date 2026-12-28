import { SHIELD_INVALID_CONFIG, ShieldError } from "./errors.ts";
import type { ShieldWindow } from "./store.ts";

/** Limits by path, or `false` for no limit. `/api/*` is `/api` and everything below it. */
export type ShieldPaths = Readonly<Record<string, ShieldWindow | false>>;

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

/**
 * The segments of a path as the router of vibe.js reads them: `%61` is an `a`, and a slash at the
 * end does not count. Otherwise a client could write a path so that it misses its limit.
 */
function split(path: string): string[] {
  const segments = path.replace(/\/$/, "").split("/");
  try {
    return segments.map((segment) => decodeURIComponent(segment));
  } catch {
    // The router answers a bad escape with 400.
    return segments;
  }
}

/** Finds the limit of a URL path: the one of the most specific path in `paths`. */
export function createLimits(paths: { readonly "/*": ShieldWindow } & ShieldPaths) {
  const limits = Object.entries(paths)
    .map(([path, window]) => {
      if (window) assertWindow(window);
      const below = path.endsWith("/*");
      const start = below ? path.slice(0, -2) : path;
      if (!path.startsWith("/") || start.includes("*")) {
        throw new ShieldError(
          SHIELD_INVALID_CONFIG,
          `The path "${path}" must start with a slash and can have "/*" only at the end.`,
        );
      }
      return { path, window, below, segments: split(start) };
    })
    .sort((a, b) => b.segments.length - a.segments.length || Number(a.below) - Number(b.below));
  return (pathname: string) => {
    const segments = split(pathname);
    // `/*` covers every path.
    return limits.find(
      (limit) =>
        (limit.below || limit.segments.length === segments.length) &&
        limit.segments.every((segment, i) => segment === segments[i]),
    )!;
  };
}
