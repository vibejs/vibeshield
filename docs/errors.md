# Error codes

These codes belong to `@usevibejs/shield`. The `VIBE` codes belong to vibe.js.

## `SHIELD_INVALID_CONFIG`

An option is wrong. `createShield()` throws, so the app does not start. The message names the option.

- `limit` is a whole number, at least 1.
- `windowMs` is a whole number of milliseconds, at least 1000. A minute is `60_000`.
- A path in `paths` starts with a slash and has `/*` only at the end.

## `SHIELD_RATE_LIMITED`

The client sent more requests than the limit allows. It gets status 429, and the header `retry-after` with the seconds to wait.

- In the UI, check for `error.status === 429` and ask the user to try again later.
- When it happens in normal use, raise `limit`, or give the busy path a limit of its own in `paths`.
- When all visitors get it at once, they share one limit. See `SHIELD_PROXY_ADDRESS`.

## `SHIELD_PROXY_ADDRESS`

A warning, printed once. A request has the header `x-forwarded-for`, but the rate limit counts the address of the connection.

- Behind a proxy, pass a `key` that reads the address your proxy sets, such as `(req) => req.headers.get("x-real-ip") ?? "no proxy"`. Without it, all visitors share the limit of the proxy.
- Without a proxy, ignore the warning: a client wrote the header itself.

## `SHIELD_NO_ADDRESS`

A warning, printed once. A request has no client address, so the rate limit did not count it.

- When another server calls `app.fetch`, pass a `key` that reads the address that this server gives you.
- When your own code calls the app with a full URL, ignore the warning. A call inside the process is not limited.
