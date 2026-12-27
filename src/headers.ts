export interface SecurityHeaderOptions {
  /**
   * Directives by name, such as `"script-src": "'self' https://js.stripe.com"`. They join the
   * default policy or replace its directive of that name. `false` drops a directive, or the policy.
   */
  readonly contentSecurityPolicy?: Readonly<Record<string, string | false>> | false;
  /** The browser reports what the policy would block, and blocks nothing. */
  readonly reportOnly?: boolean;
  readonly strictTransportSecurity?: string | false;
  readonly frameOptions?: string | false;
  readonly contentTypeOptions?: string | false;
  readonly referrerPolicy?: string | false;
  readonly permissionsPolicy?: string | false;
}

const POLICY: Readonly<Record<string, string | false>> = {
  "default-src": "'self'",
  // A page that the server renders has style attributes, for example of `:style` and `v-show`.
  "style-src-attr": "'unsafe-inline'",
  // Vite puts small images into the CSS and the JavaScript.
  "img-src": "'self' data:",
  "base-uri": "'self'",
  "frame-ancestors": "'none'",
};

/** The response headers shield adds. `false` drops a header. A string replaces the default. */
export function securityHeaders(
  options: SecurityHeaderOptions = {},
): Readonly<Record<string, string>> {
  const { contentSecurityPolicy = {}, reportOnly } = options;
  const directives = Object.entries({ ...POLICY, ...contentSecurityPolicy })
    .filter(([, value]) => value !== false)
    .map(([name, value]) => `${name} ${value}`);
  const headers: Readonly<Record<string, string | false>> = {
    [reportOnly ? "content-security-policy-report-only" : "content-security-policy"]:
      contentSecurityPolicy && directives.join("; "),
    "strict-transport-security": options.strictTransportSecurity ?? "max-age=15552000",
    "x-frame-options": options.frameOptions ?? "DENY",
    "x-content-type-options": options.contentTypeOptions ?? "nosniff",
    "referrer-policy": options.referrerPolicy ?? "no-referrer",
    "permissions-policy": options.permissionsPolicy ?? "camera=(), microphone=(), geolocation=()",
  };
  return Object.fromEntries(
    Object.entries(headers).filter((entry): entry is [string, string] => entry[1] !== false),
  );
}
