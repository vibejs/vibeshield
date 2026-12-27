import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { defineContract, get } from "@usevibejs/contract";
import {
  Controller,
  cors,
  Handle,
  JsonLogger,
  Module,
  VibeFactory,
  type AppOptions,
} from "@usevibejs/server";
import * as v from "valibot";
import { afterEach, expect, it, vi } from "vitest";
import { SHIELD_INVALID_CONFIG, SHIELD_RATE_LIMITED } from "./errors.ts";
import { createShield, type ShieldOptions } from "./shield.ts";
import { createMemoryStore, type ShieldStore } from "./store.ts";

const ping = defineContract("/ping", {
  get: get("/", { access: "public", response: v.object({ ok: v.literal(true) }) }),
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

const cleanup: (() => unknown)[] = [];

afterEach(async () => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  for (const task of cleanup.splice(0)) await task();
});

async function createApp(options: AppOptions) {
  const logger = new JsonLogger({ level: "silent" });
  const app = await VibeFactory.create(AppModule, { logger, ...options });
  cleanup.push(() => app.close());
  return app;
}

/** Sends requests to an app whose shield stands in front of a middleware that answers itself. */
async function serve(options: ShieldOptions, last = async () => new Response("ok")) {
  const { fetch } = await createApp({ middleware: [createShield(options), last] });
  return (ip?: string, url = "http://localhost/", headers?: Record<string, string>) =>
    fetch(Object.assign(new Request(url, { headers }), ip && { ip }));
}

/** Sends requests to an app that listens. */
async function listen(options: AppOptions) {
  const app = await createApp(options);
  const { url } = await app.listen(0, "127.0.0.1");
  return (path: string, headers?: Record<string, string>) => fetch(new URL(path, url), { headers });
}

it("limits one key and leaves another key alone", async () => {
  vi.useFakeTimers({ now: 0 });
  const last = vi.fn<() => Promise<Response>>(
    async () => new Response("ok", { headers: { "x-frame-options": "ALLOW" } }),
  );
  const options = {
    limit: 1,
    windowMs: 1000,
    key: (req: Request) => req.headers.get("x-user") ?? "nobody",
    headers: { frameOptions: "SAMEORIGIN" },
  };
  const request = await serve(options, last);
  const send = (user: string) => request("10.0.0.1", undefined, { "x-user": user });
  const first = await send("a");
  expect(await first.text()).toBe("ok");
  expect(first.headers.get("x-frame-options")).toBe("ALLOW");
  expect(first.headers.get("x-content-type-options")).toBe("nosniff");
  expect(first.headers.get("ratelimit-remaining")).toBe("0");
  const blocked = await send("a");
  expect(blocked.status).toBe(429);
  expect(blocked.headers.get("content-type")).toBe("application/problem+json");
  expect(blocked.headers.get("retry-after")).toBe("1");
  expect(blocked.headers.get("x-frame-options")).toBe("SAMEORIGIN");
  expect(await blocked.json()).toMatchObject({
    code: SHIELD_RATE_LIMITED,
    status: 429,
    requestId: blocked.headers.get("x-request-id"),
  });
  expect((await send("b")).status).toBe(200);
  expect(last).toHaveBeenCalledTimes(2);
  vi.setSystemTime(1000);
  expect((await send("a")).status).toBe(200);
});

it("counts each address on its own and can skip security headers", async () => {
  const request = await serve({ limit: 1, windowMs: 60_000, headers: false });
  const open = await request("10.0.0.1");
  expect(open.headers.get("x-content-type-options")).toBeNull();
  expect(open.headers.get("ratelimit-limit")).toBe("1");
  expect((await request("10.0.0.2")).status).toBe(200);
  const again = await request("10.0.0.1");
  expect(again.status).toBe(429);
  expect(again.headers.get("content-security-policy")).toBeNull();
});

it("counts the addresses of one IPv6 network together", async () => {
  const request = await serve({ limit: 1, windowMs: 60_000 });
  expect((await request("2001:db8::1")).status).toBe(200);
  expect((await request("2001:db8::2")).status).toBe(429);
});

it("does not limit a call inside the process, which has no address", async () => {
  const warn = vi.spyOn(console, "warn").mockReturnValue();
  const request = await serve({ limit: 1, windowMs: 60_000 });
  for (let i = 0; i < 3; i++) {
    const response = await request();
    expect(response.status).toBe(200);
    expect(response.headers.get("ratelimit-limit")).toBeNull();
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
  }
  expect(warn).not.toHaveBeenCalled();
  // A server that gives no address turns the limit off, so the shield says so.
  for (let i = 0; i < 3; i++) await request(undefined, "https://shop.example/");
  expect(warn.mock.calls).toEqual([[expect.stringContaining("[SHIELD_NO_ADDRESS]")]]);
});

it("counts the address of the connection, and warns when a proxy may be in front", async () => {
  const warn = vi.spyOn(console, "warn").mockReturnValue();
  const request = await listen({ middleware: [createShield({ limit: 2, windowMs: 60_000 })] });
  expect((await request("/ping")).status).toBe(200);
  expect(warn).not.toHaveBeenCalled();
  expect((await request("/ping", { "x-forwarded-for": "1.1.1.1" })).status).toBe(200);
  expect((await request("/ping", { "x-forwarded-for": "2.2.2.2" })).status).toBe(429);
  expect(warn.mock.calls).toEqual([[expect.stringContaining("[SHIELD_PROXY_ADDRESS]")]]);
  expect(warn.mock.calls[0][0]).toContain("127.0.0.1");
});

it("counts each visitor behind a trusted proxy", async () => {
  const warn = vi.spyOn(console, "warn").mockReturnValue();
  const middleware = [
    cors({ origin: ["https://shop.example"] }),
    createShield({ limit: 1, windowMs: 60_000 }),
  ];
  const request = await listen({ trustProxy: "loopback", middleware });
  const from = (address: string) =>
    request("/ping", { "x-forwarded-for": address, origin: "https://shop.example" });
  expect((await from("1.1.1.1")).status).toBe(200);
  expect((await from("2.2.2.2")).status).toBe(200);
  // The client wrote the first address and the proxy added the second one.
  const again = await from("3.3.3.3, 1.1.1.1");
  expect(again.status).toBe(429);
  expect(again.headers.get("access-control-allow-origin")).toBe("https://shop.example");
  expect(warn).not.toHaveBeenCalled();
});

it("counts the API calls of a rendered page for its visitor", async () => {
  const root = mkdtempSync(join(tmpdir(), "vibeshield-"));
  cleanup.push(() => rmSync(root, { recursive: true }));
  writeFileSync(join(root, "index.html"), "");
  const entry = join(root, "entry.js");
  const render = 'async ({ fetch }) => ({ html: `API ${(await fetch("/api/ping")).status}` })';
  writeFileSync(entry, `export const render = ${render};`);
  const request = await listen({
    basePath: "/api",
    trustProxy: "loopback",
    static: { root, render: { entry } },
    middleware: [createShield({ limit: 3, windowMs: 60_000 })],
  });
  const visit = async (address: string) => {
    const page = await request("/", { "x-forwarded-for": address, accept: "text/html" });
    return page.status === 200 ? page.text() : page.status;
  };
  // Each page is a request with one call.
  expect(await visit("1.1.1.1")).toBe("API 200");
  expect(await visit("1.1.1.1")).toBe("API 429");
  expect(await visit("1.1.1.1")).toBe(429);
  expect(await visit("2.2.2.2")).toBe("API 200");
});

it("gives paths a limit of their own, or none", async () => {
  const request = await serve({
    limit: 1,
    windowMs: 60_000,
    paths: { "/api/auth/*": { limit: 2, windowMs: 60_000 }, "/health": false },
  });
  const send = (path: string) => request("10.0.0.1", `http://localhost${path}`);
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
  const one = await serve({ limit: 2, windowMs: 60_000, store });
  const two = await serve({ limit: 2, windowMs: 60_000, store });
  expect((await one("10.0.0.1")).headers.get("ratelimit-remaining")).toBe("1");
  expect((await two("10.0.0.1")).headers.get("ratelimit-remaining")).toBe("0");
  expect((await one("10.0.0.1")).status).toBe(429);
  expect((await two("10.0.0.1")).status).toBe(429);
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
