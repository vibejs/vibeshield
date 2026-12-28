import { Controller, Handle, JsonLogger, Module } from "@usevibejs/server";
import { VibeFactory } from "@usevibejs/server";
import { defineContract, get } from "@usevibejs/contract";
import * as v from "valibot";
import { afterEach, expect, it, vi } from "vitest";
import { SHIELD_INVALID_CONFIG, SHIELD_RATE_LIMITED } from "./errors.ts";
import { createShield } from "./shield.ts";
import { createMemoryStore, type ShieldStore } from "./store.ts";

const ping = defineContract("/ping", {
  get: get("/", { response: v.object({ ok: v.literal(true) }) }),
});

@Controller(ping)
class PingController {
  @Handle(ping.get)
  get(): { ok: true } {
    return { ok: true };
  }
}

@Module({ controllers: [PingController] })
class AppModule {}

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

function request(headers?: RequestInit["headers"]): Request {
  return new Request("http://localhost/ping", { headers });
}

it("limits one key and leaves another key alone", async () => {
  vi.useFakeTimers({ now: 0 });
  const shield = createShield({
    limit: 1,
    windowMs: 1000,
    key: (req) => req.headers.get("x-user") ?? "anonymous",
    headers: { frameOptions: "SAMEORIGIN" },
  });
  const handler = vi.fn<() => Promise<Response>>(
    async () => new Response("ok", { headers: { "x-frame-options": "ALLOW" } }),
  );
  const first = await shield(request({ "x-user": "a" }), handler);
  expect(await first.text()).toBe("ok");
  expect(first.headers.get("x-frame-options")).toBe("ALLOW");
  expect(first.headers.get("x-content-type-options")).toBe("nosniff");
  expect(first.headers.get("ratelimit-remaining")).toBe("0");
  const blocked = await shield(request({ "x-user": "a" }), handler);
  expect(blocked.status).toBe(429);
  expect(blocked.headers.get("content-type")).toBe("application/problem+json");
  expect(blocked.headers.get("retry-after")).toBe("1");
  expect(blocked.headers.get("x-frame-options")).toBe("SAMEORIGIN");
  expect(await blocked.json()).toMatchObject({ code: SHIELD_RATE_LIMITED, status: 429 });
  const other = await shield(request({ "x-user": "b" }), handler);
  expect(other.status).toBe(200);
  expect(handler).toHaveBeenCalledTimes(2);
  vi.setSystemTime(1000);
  const again = await shield(request({ "x-user": "a" }), handler);
  expect(again.status).toBe(200);
});

const next = async () => new Response("ok");
const from = (ip: string, headers?: RequestInit["headers"]) =>
  Object.assign(request(headers), { ip });

it("counts each address on its own and can skip security headers", async () => {
  const shield = createShield({ limit: 1, windowMs: 60_000, headers: false });
  const open = await shield(from("10.0.0.1"), next);
  expect(open.headers.get("x-content-type-options")).toBeNull();
  expect(open.headers.get("ratelimit-limit")).toBe("1");
  expect((await shield(from("10.0.0.2"), next)).status).toBe(200);
  const again = await shield(from("10.0.0.1"), next);
  expect(again.status).toBe(429);
  expect(again.headers.get("content-security-policy")).toBeNull();
});

it("counts the addresses of one IPv6 network together", async () => {
  const shield = createShield({ limit: 1, windowMs: 60_000 });
  expect((await shield(from("2001:db8::1"), next)).status).toBe(200);
  expect((await shield(from("2001:db8::2"), next)).status).toBe(429);
});

it("does not limit a call inside the process, which has no address", async () => {
  const warn = vi.spyOn(console, "warn").mockReturnValue();
  const shield = createShield({ limit: 1, windowMs: 60_000 });
  for (let i = 0; i < 3; i++) {
    const response = await shield(request(), next);
    expect(response.status).toBe(200);
    expect(response.headers.get("ratelimit-limit")).toBeNull();
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
  }
  expect(warn).not.toHaveBeenCalled();
  // A server that gives no address turns the limit off, so the shield says so.
  for (let i = 0; i < 3; i++) await shield(new Request("https://shop.example/"), next);
  expect(warn.mock.calls).toEqual([[expect.stringContaining("[SHIELD_NO_ADDRESS]")]]);
});

it("counts the address of the connection, and warns when a proxy may be in front", async () => {
  const warn = vi.spyOn(console, "warn").mockReturnValue();
  const app = await VibeFactory.create(AppModule, {
    logger: new JsonLogger({ level: "silent" }),
    middleware: [createShield({ limit: 2, windowMs: 60_000 })],
  });
  const { url } = await app.listen(0, "127.0.0.1");
  const send = async (headers?: RequestInit["headers"]) =>
    (await fetch(new URL("/ping", url), { headers })).status;
  expect(await send()).toBe(200);
  expect(warn).not.toHaveBeenCalled();
  expect(await send({ "x-forwarded-for": "1.1.1.1" })).toBe(200);
  expect(await send({ "x-forwarded-for": "2.2.2.2" })).toBe(429);
  expect(warn.mock.calls).toEqual([[expect.stringContaining("[SHIELD_PROXY_ADDRESS]")]]);
  expect(warn.mock.calls[0][0]).toContain("127.0.0.1");
  await app.close();
});

it("gives paths a limit of their own, or none", async () => {
  const shield = createShield({
    limit: 1,
    windowMs: 60_000,
    paths: { "/api/auth/*": { limit: 2, windowMs: 60_000 }, "/health": false },
  });
  const send = (path: string) =>
    shield(Object.assign(new Request(`http://localhost${path}`), { ip: "10.0.0.1" }), next);
  const statuses = async (...paths: string[]) => {
    const found: number[] = [];
    for (const path of paths) found.push((await send(path)).status);
    return found;
  };
  expect(await statuses("/a", "/b")).toEqual([200, 429]);
  expect(await statuses("/api/auth/x", "/api/auth/y", "/api/auth/z")).toEqual([200, 200, 429]);
  expect(await statuses("/health", "/health", "/health")).toEqual([200, 200, 200]);
  const health = await send("/health");
  expect(health.headers.get("ratelimit-limit")).toBeNull();
  expect(health.headers.get("x-content-type-options")).toBe("nosniff");
});

it("shares a limit between instances that share a store", async () => {
  const memory = createMemoryStore();
  // A store on the network answers later.
  const store: ShieldStore = { hit: async (key, window) => memory.hit(key, window) };
  const [one, two] = [1, 2].map(() => createShield({ limit: 2, windowMs: 60_000, store }));
  expect((await one(from("10.0.0.1"), next)).headers.get("ratelimit-remaining")).toBe("1");
  expect((await two(from("10.0.0.1"), next)).headers.get("ratelimit-remaining")).toBe("0");
  expect((await one(from("10.0.0.1"), next)).status).toBe(429);
  expect((await two(from("10.0.0.1"), next)).status).toBe(429);
});

it.each([
  { limit: 0, windowMs: 60_000 },
  { limit: 1.5, windowMs: 60_000 },
  { limit: 100, windowMs: 60 },
  { limit: 100, windowMs: 1000.5 },
])("rejects $limit requests in $windowMs ms", (window) => {
  const invalid = expect.objectContaining({ code: SHIELD_INVALID_CONFIG });
  expect(() => createShield(window)).toThrow(invalid);
  const paths = { "/api/*": window };
  expect(() => createShield({ limit: 1, windowMs: 1000, paths })).toThrow(invalid);
});

it("answers 429 through a vibe.js server", async () => {
  const app = await VibeFactory.create(AppModule, {
    logger: new JsonLogger({ level: "silent" }),
    middleware: [createShield({ limit: 1, windowMs: 60_000, key: () => "all" })],
  });
  expect((await app.request("/ping")).status).toBe(200);
  const blocked = await app.request("/ping");
  expect(blocked.status).toBe(429);
  expect(blocked.headers.get("content-type")).toContain("application/problem+json");
  expect(await blocked.json()).toMatchObject({ code: SHIELD_RATE_LIMITED });
  await app.close();
});
