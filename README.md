# Vibe Shield

**Sliding-window rate limits and security headers for vibe.js.**

The package name is `@usevibejs/shield`.

## Install

```bash
pnpm add @usevibejs/shield
```

## Quick start

Add `createShield()` to the middleware of the app. This is the root module of [examples/contact](https://github.com/vibejs/vibeshield/tree/main/examples/contact), a small app with a contact form:

```ts
// server/src/app.module.ts
import { cors, Module, type AppOptions } from "@usevibejs/server";
import { createShield } from "@usevibejs/shield";
import { ContactModule } from "./contact/contact.module.ts";

@Module({ imports: [ContactModule] })
export class AppModule {}

export const appOptions: AppOptions = {
  basePath: "/api",
  middleware: [
    cors({ origin: ["https://shop.example"], exposeHeaders: ["retry-after"] }),
    createShield({
      limit: 100,
      windowMs: 60_000,
      paths: {
        "/api/contact": { limit: 3, windowMs: 60_000 },
        "/api/contact/topics": false,
      },
    }),
  ],
};
```

The order matters:

1. `cors()`, when other origins call the API. It comes first, so that their pages can read the answers of the shield.
2. `createShield()`.
3. Everything that costs time, such as `createAuthMiddleware(auth)` of `@usevibejs/auth`. The shield then also limits the sign-in.

## Limits

A client can send `limit` requests in any `windowMs` milliseconds. The next one gets status 429 with the code `SHIELD_RATE_LIMITED` and the header `retry-after`. With the typed client, check for `error.status === 429`.

`paths` gives a path a limit of its own, or none with `false`. The requests to it do not count towards `limit`. `/api/auth/*` is `/api/auth` and everything below it. The most specific path counts. Write the whole path of the URL, with the `basePath` of the app.

With `static` the app also sends the files of the UI, and each one counts. Give them a limit of their own when a page loads many, such as `"/assets/*": { limit: 1000, windowMs: 60_000 }`.

A client is the address of a connection. An IPv6 address counts as its /64 network. The API calls of a page that the server renders count for the visitor of the page. A call inside the process, such as `app.request()`, has no address and is not limited.

Behind a proxy every connection has the address of the proxy, so all visitors share one limit. Name the proxy in `trustProxy` of the app options, such as `trustProxy: ["10.0.0.2"]`. The shield then counts the address that the proxy adds to `x-forwarded-for`.

Pass a `key` to count something else. A `key` that returns `undefined` does not limit the request.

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

```js
createShield({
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

[docs/errors.md](docs/errors.md) says how to fix each one. So does `vibejs explain <code>`.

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
