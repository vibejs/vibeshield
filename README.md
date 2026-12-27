# Vibe Shield

**Sliding-window rate limits and security headers for vibe.js.**

The package name is `@usevibejs/shield`.

## Install

```bash
pnpm add @usevibejs/shield
```

## Quick start

`createShield` is fetch middleware. It counts requests in a memory sliding window and sets security headers. It does not know who the user is. A full window answers 429 with code `SHIELD_RATE_LIMITED`.

Each address of a connection has its own limit. An IPv6 address counts as its /64 network. A call inside the process, such as `app.request()`, has no address and is not limited.

Behind a proxy every connection has the address of the proxy. Pass a `key` that reads the address your proxy sets, such as `(req) => req.headers.get("x-real-ip") ?? "no proxy"`. Never trust the first entry of `x-forwarded-for`: the client can write it. A `key` that returns `undefined` does not limit the request.

```ts
import { createShield } from "@usevibejs/shield";

const shield = createShield({
  limit: 100,
  windowMs: 60_000,
  paths: {
    "/api/auth/*": { limit: 10, windowMs: 60_000 },
    "/api/health": false,
  },
});
```

A client can send 100 requests in a minute. Paths in `paths` do not count towards that: they have a limit of their own, or none with `false`. `/api/auth/*` is `/api/auth` and everything below it. The most specific path counts. Write the whole path of the URL, with the `basePath` of the app.

Each instance of the app counts in its own memory. Pass a `store` to share the limits; [docs/redis.md](docs/redis.md) has one for Redis.

## Security headers

The shield adds these headers to every response that does not have them:

| Header                      | Default                                                                                                             | Option                    |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------- | ------------------------- |
| `content-security-policy`   | `default-src 'self'; style-src-attr 'unsafe-inline'; img-src 'self' data:; base-uri 'self'; frame-ancestors 'none'` | `contentSecurityPolicy`   |
| `strict-transport-security` | `max-age=15552000`                                                                                                  | `strictTransportSecurity` |
| `x-frame-options`           | `DENY`                                                                                                              | `frameOptions`            |
| `x-content-type-options`    | `nosniff`                                                                                                           | `contentTypeOptions`      |
| `referrer-policy`           | `no-referrer`                                                                                                       | `referrerPolicy`          |
| `permissions-policy`        | `camera=(), microphone=(), geolocation=()`                                                                          | `permissionsPolicy`       |

Pass `headers` to change them. A string replaces a header and `false` drops it. `contentSecurityPolicy` takes directives: each one joins the default policy, or replaces its directive of that name. Stripe.js needs these:

```ts
const shield = createShield({
  limit: 100,
  windowMs: 60_000,
  headers: {
    contentSecurityPolicy: {
      "script-src": "'self' https://js.stripe.com https://*.js.stripe.com",
      "frame-src": "https://js.stripe.com https://*.js.stripe.com https://hooks.stripe.com",
      "connect-src": "'self' https://api.stripe.com",
    },
    reportOnly: true,
  },
});
```

The policy blocks inline scripts, `<style>` elements and everything from another origin. With `reportOnly: true` the browser prints what the policy would block to its console, and blocks nothing. Start with it, open the pages of the built app, add what they need, then remove it. The pages of `vibejs dev` do not have these headers.

When another server sends the pages, `securityHeaders(options)` returns the headers as an object.

## Error codes

See [docs/errors.md](docs/errors.md).

## Local development

```bash
pnpm install
pnpm check
```

`pnpm check` formats, lints, typechecks, and runs tests at 100% per-file coverage.

## Releases

Releases use changesets. A maintainer runs the Release workflow from main. Do not publish by hand.

## License

MIT. See [LICENSE](LICENSE) and [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).
