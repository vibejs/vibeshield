import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createMemoryStore } from "./store.ts";

beforeEach(() => {
  vi.useFakeTimers({ now: 0 });
});

afterEach(() => {
  vi.useRealTimers();
});

it("allows requests inside the window and drops the ones that age out", () => {
  const store = createMemoryStore();
  const hit = (key: string) => store.hit(key, { limit: 2, windowMs: 1000 });
  expect(hit("a")).toEqual({ allowed: true, remaining: 1, retryAfterMs: 0 });
  vi.setSystemTime(100);
  expect(hit("a")).toEqual({ allowed: true, remaining: 0, retryAfterMs: 0 });
  vi.setSystemTime(500);
  expect(hit("a")).toEqual({ allowed: false, remaining: 0, retryAfterMs: 500 });
  expect(hit("b")).toMatchObject({ allowed: true, remaining: 1 });
  vi.setSystemTime(1000);
  expect(hit("a")).toMatchObject({ allowed: true, remaining: 0 });
});

it("forgets keys that have been idle for a whole window", () => {
  const store = createMemoryStore();
  const window = { limit: 1, windowMs: 1000 };
  for (let i = 0; i < 50; i++) store.hit(`k${i}`, window);
  vi.setSystemTime(900);
  store.hit("live", window);
  expect(store.size()).toBe(51);
  vi.setSystemTime(1500);
  store.hit("live", window);
  expect(store.size()).toBe(1);
});

it("keeps at most 100 000 keys and forgets the one that has been idle for longest", () => {
  const store = createMemoryStore();
  const window = { limit: 1, windowMs: 1000 };
  store.hit("first", window);
  store.hit("second", window);
  for (let i = 0; i < 99_998; i++) store.hit(`k${i}`, window);
  // Refused, and so not idle.
  expect(store.hit("first", window)).toMatchObject({ allowed: false });
  store.hit("one more", window);
  expect(store.size()).toBe(100_000);
  expect(store.hit("first", window)).toMatchObject({ allowed: false });
  expect(store.hit("second", window)).toMatchObject({ allowed: true });
});
