import { expect, it } from "vitest";
import { SHIELD_INVALID_CONFIG } from "./errors.ts";
import { createLimits } from "./paths.ts";

const window = { limit: 1, windowMs: 1000 };
const limitOf = createLimits({
  "/*": window,
  "/api/*": window,
  "/api/auth/*": window,
  "/api/auth/session": false,
  "/health": false,
});

it.each([
  ["/api/notes", "/api/*"],
  ["/api", "/api/*"],
  ["/api/auth/sign-in/email", "/api/auth/*"],
  ["/api/auth/session", "/api/auth/session"],
  ["/health", "/health"],
  // The router reads these as the same paths.
  ["/api/%61uth/sign-in", "/api/auth/*"],
  ["/health/", "/health"],
  ["/", "/*"],
  ["/apis", "/*"],
  ["/health/more", "/*"],
  ["/api%2Fnotes", "/*"],
  ["/%", "/*"],
])("gives %s the limit of %s", (pathname, path) => {
  expect(limitOf(pathname).path).toBe(path);
});

it.each(["api/*", "/api*", "/*/notes"])("rejects the path %s", (path) => {
  expect(() => createLimits({ "/*": window, [path]: false })).toThrow(
    expect.objectContaining({ code: SHIELD_INVALID_CONFIG }),
  );
});
