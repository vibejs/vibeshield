# Count in Redis

Each instance of an app counts in its own memory, so three instances allow three times the limit. Give them one store to share the limit. A store is an object with one method:

```txt
hit(key: string, window: { limit: number; windowMs: number }):
  { allowed: boolean; remaining: number; retryAfterMs: number } | Promise<…>
```

It records a request of `key`, unless `limit` requests of the last `windowMs` milliseconds are there already. When it throws, the request gets status 500.

This store counts in Redis with the [`redis`](https://www.npmjs.com/package/redis) client, version 6:

```ts
// server/src/redis-store.ts
import { setTimeout } from "node:timers/promises";
import { createMemoryStore, type ShieldStore } from "@usevibejs/shield";
import { createClient } from "redis";

// A sorted set for each key, with one member for each request in the window. Redis runs nothing
// else during a script, and all instances count with its clock.
const HIT = `
local time = redis.call('TIME')
local now = time[1] * 1000 + math.floor(time[2] / 1000)
local limit, windowMs = tonumber(ARGV[1]), tonumber(ARGV[2])
redis.call('ZREMRANGEBYSCORE', KEYS[1], 0, now - windowMs)
local used = redis.call('ZCARD', KEYS[1])
if used >= limit then
  local first = redis.call('ZRANGE', KEYS[1], 0, 0, 'WITHSCORES')
  return { 0, 0, first[2] + windowMs - now }
end
redis.call('ZADD', KEYS[1], now, time[1] .. '.' .. time[2])
redis.call('PEXPIRE', KEYS[1], windowMs)
return { 1, limit - used - 1, 0 }`;

async function late(): Promise<never> {
  await setTimeout(500, undefined, { ref: false });
  throw new Error("Redis did not answer within 500 ms.");
}

/** Counts in Redis. While Redis does not answer, each instance counts in its own memory. */
export function redisStore(url: string): ShieldStore {
  const memory = createMemoryStore();
  // Without the option, requests wait until Redis is back.
  const client = createClient({ url, disableOfflineQueue: true });
  // Without a listener, a lost connection stops the process.
  client.on("error", (error: Error) => console.error("redis:", error.message));
  let connected: Promise<unknown> | undefined;
  return {
    async hit(key, window) {
      connected ??= client.connect();
      const args = [String(window.limit), String(window.windowMs)];
      try {
        const answer = client.eval(HIT, { keys: [`shield:${key}`], arguments: args });
        const [allowed, remaining, retryAfterMs] = (await Promise.race([
          answer,
          late(),
        ])) as number[];
        return { allowed: allowed === 1, remaining, retryAfterMs };
      } catch {
        return memory.hit(key, window);
      }
    },
  };
}
```

Pass it to the shield:

```txt
createShield({ limit: 100, windowMs: 60_000, store: redisStore(url) })
```

The store connects with the first request. Give each app its own prefix instead of `shield:` when they share a Redis.
