// redis.compareAndSet against a REAL Redis: the Lua script is the part a mock
// can't check. lib/auth.ts writes every session list through it, so a script
// that wrongly answered "applied" would drop sessions, and one that wrongly
// wrote on a mismatch would bring back a revoked session (the 2026-12-18
// password-change report). CI runs redis:7; skips cleanly when no Redis that
// actually runs Lua is reachable (e.g. the scratch mini-redis).

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "crypto";
import Redis from "ioredis";

const url = process.env.REDIS_URL ?? "redis://localhost:6379";
const probe = new Redis(url, { lazyConnect: true, maxRetriesPerRequest: 1, connectTimeout: 2000, retryStrategy: () => null });
const key = `cas-test:${randomUUID()}`;
let up = false;

beforeAll(async () => {
  try {
    await probe.connect();
    up = (await probe.eval("return 7", 0)) === 7;
  } catch {
    up = false;
  }
});

afterAll(async () => {
  if (up) await probe.del(key).catch(() => {});
  probe.disconnect();
});

describe("redis.compareAndSet (real Redis)", () => {
  it("writes only over exactly the value that was read", async () => {
    // CI has a real redis:7 service: never let this skip there unnoticed.
    if (process.env.GITHUB_ACTIONS) expect(up).toBe(true);
    if (!up) return;
    const { redis } = await import("@/lib/redis");

    // Absent key: only an "expected absent" write lands.
    expect(await redis.compareAndSet(key, "something", "v1", 60)).toBe(false);
    expect(await probe.get(key)).toBeNull();
    expect(await redis.compareAndSet(key, null, "v1", 60)).toBe(true);
    expect(await probe.get(key)).toBe("v1");
    expect(await probe.ttl(key)).toBeGreaterThan(50);

    // A stale read (someone wrote in between) writes nothing.
    expect(await redis.compareAndSet(key, null, "v2", 60)).toBe(false);
    expect(await redis.compareAndSet(key, "v0", "v2", 60)).toBe(false);
    expect(await probe.get(key)).toBe("v1");

    // A current read writes, with JSON-ish payloads intact.
    const json = JSON.stringify([{ sessionId: "a", device: "Chrome on Windows — ü" }]);
    expect(await redis.compareAndSet(key, "v1", json, 120)).toBe(true);
    expect(await probe.get(key)).toBe(json);

    // next = null deletes, again only over the current value.
    expect(await redis.compareAndSet(key, "v1", null)).toBe(false);
    expect(await probe.get(key)).toBe(json);
    expect(await redis.compareAndSet(key, json, null, undefined, { strict: true })).toBe(true);
    expect(await probe.exists(key)).toBe(0);
  });
});
