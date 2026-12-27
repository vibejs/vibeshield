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
