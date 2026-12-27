import { expect, it } from "vitest";
import { securityHeaders } from "./headers.ts";

it("uses the default security headers", () => {
  expect(securityHeaders()).toEqual({
    "content-security-policy":
      "default-src 'self'; style-src-attr 'unsafe-inline'; img-src 'self' data:; base-uri 'self'; frame-ancestors 'none'",
    "strict-transport-security": "max-age=15552000",
    "x-frame-options": "DENY",
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
    "permissions-policy": "camera=(), microphone=(), geolocation=()",
  });
});

it("replaces or drops a header", () => {
  const headers = securityHeaders({ frameOptions: false, referrerPolicy: "same-origin" });
  expect(headers["x-frame-options"]).toBeUndefined();
  expect(headers["referrer-policy"]).toBe("same-origin");
  expect(headers["x-content-type-options"]).toBe("nosniff");
  const open = securityHeaders({ contentSecurityPolicy: false });
  expect(open["content-security-policy"]).toBeUndefined();
  expect(open["x-frame-options"]).toBe("DENY");
});

it("merges directives with the default policy", () => {
  const headers = securityHeaders({
    contentSecurityPolicy: {
      "script-src": "'self' https://js.stripe.com",
      "img-src": "'self'",
      "style-src-attr": false,
    },
  });
  expect(headers["content-security-policy"]).toBe(
    "default-src 'self'; img-src 'self'; base-uri 'self'; frame-ancestors 'none'; script-src 'self' https://js.stripe.com",
  );
});

it("can report what the policy would block", () => {
  const headers = securityHeaders({ reportOnly: true });
  expect(headers["content-security-policy"]).toBeUndefined();
  expect(headers["content-security-policy-report-only"]).toContain("default-src 'self'");
  expect(headers["x-frame-options"]).toBe("DENY");
});
