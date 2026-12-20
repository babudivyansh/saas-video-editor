import Redis from "ioredis";
import { env } from "@/lib/env";
import { logger } from "@/lib/logger";

const globalForRedis = globalThis as unknown as {
  redis: Redis;
  redisFallback: Map<string, { value: string; expiresAt: number | null }>;
};

// In-memory fallback used when Redis is unreachable (dev without Docker)
const fallback =
  globalForRedis.redisFallback ?? new Map<string, { value: string; expiresAt: number | null }>();
if (process.env.NODE_ENV !== "production") globalForRedis.redisFallback = fallback;

// Separate fallback store for counters (incrWithExpire) — kept apart from the
// string get/set map above since counters need numeric increment semantics.
const globalForCounters = globalThis as unknown as {
  redisCounterFallback: Map<string, { count: number; expiresAt: number }>;
};
const counterFallback =
  globalForCounters.redisCounterFallback ?? new Map<string, { count: number; expiresAt: number }>();

// Fallback store for list ops (metrics ring buffers), kept separate from the
// string and counter maps for the same reason those are separate from each
// other: different value shapes, different lifetimes.
const globalForLists = globalThis as unknown as { redisListFallback: Map<string, string[]> };
const listFallback = globalForLists.redisListFallback ?? new Map<string, string[]>();
globalForLists.redisListFallback = listFallback;
if (process.env.NODE_ENV !== "production") globalForCounters.redisCounterFallback = counterFallback;

function fallbackIncr(key: string, ttlSeconds: number): number {
  const now = Date.now();
  const entry = counterFallback.get(key);
  if (!entry || entry.expiresAt <= now) {
    counterFallback.set(key, { count: 1, expiresAt: now + ttlSeconds * 1000 });
    return 1;
  }
  entry.count += 1;
  return entry.count;
}

function fallbackGet(key: string): string | null {
  const entry = fallback.get(key);
  if (!entry) return null;
  if (entry.expiresAt !== null && Date.now() > entry.expiresAt) {
    fallback.delete(key);
    return null;
  }
  return entry.value;
}
function fallbackSet(key: string, value: string, ttlSeconds?: number) {
  fallback.set(key, {
    value,
    expiresAt: ttlSeconds ? Date.now() + ttlSeconds * 1000 : null,
  });
}
function fallbackDel(key: string) {
  fallback.delete(key);
}

// TLS handshake Hostinger -> Upstash measured ~4.5s on a cold start
// (2026-11-13: boot 20:03:02, "connected" 20:03:06.5).
const CONNECT_TIMEOUT_MS = 5000;

const isNewClient = !globalForRedis.redis;
const client =
  globalForRedis.redis ??
  new Redis(env.REDIS_URL ?? "redis://localhost:6379", {
    // Looser than a local-dev Redis needs, since production talks to a remote
    // instance over the public internet (Hostinger -> Upstash) where a single
    // transient blip shouldn't immediately drop to the in-memory fallback.
    maxRetriesPerRequest: 3,
    lazyConnect: true,
    enableOfflineQueue: false,
    connectTimeout: CONNECT_TIMEOUT_MS,
    // Force IPv4 DNS resolution. ioredis defaults to `family: 0`, which lets the
    // resolver hand back an AAAA (IPv6) address for a dual-stack Upstash endpoint
    // — and this Hostinger host has no working IPv6 egress, so that connection
    // hangs until connectTimeout fires. That is a different failure from the
    // cold-start handshake race the ready() gate below closes: here the socket
    // never connects at all, so gating on the handshake can't help — every
    // command still times out into the in-memory fallback. Same IPv6 dead-end
    // that forces lib/prisma.ts onto the IPv4 Supabase pooler on this host.
    family: 4,
  });

if (process.env.NODE_ENV !== "production") globalForRedis.redis = client;

// Resolves once the initial handshake has settled, either way.
//
// `client.connect()` was previously fire-and-forget, so despite the comment
// below claiming the race was closed, ANY command issued between module
// evaluation and the completed handshake still failed instantly with
// "Stream isn't writeable and enableOfflineQueue options is false" and dropped
// to the in-memory fallback. On a cold start that is every early request —
// including the maintenance-mode check the proxy runs on every single one.
// Awaiting this before the first command closes the race for real.
let connectSettled: Promise<void> = Promise.resolve();

// When a live connection last dropped (0: none pending), for ready() below.
let everReady = false;
let droppedAt = 0;

// Connection-state visibility. `client.on("error", () => {})` silenced every
// Redis error, so a real outage — wrong URL, TLS mismatch, quota lockout,
// connection limit — was indistinguishable from a working cache, and the only
// symptom was the throttled per-command log with no underlying cause. These
// log each transition once so the next incident says what actually happened.
let lastState = "";
function logState(state: string, detail?: unknown) {
  if (state === lastState) return;
  lastState = state;
  if (state === "ready") logger.info("redis", "connected");
  // A close + reconnect is routine (Upstash drops idle connections) and
  // ioredis recovers by itself; as errors they were 130+ Sentry events of
  // noise (CLIPIRO-WEB-7/-8). A real outage still reports: the "error" event
  // stays an error, and so does every command that falls back (logFallback).
  else if (state === "closed" || state === "reconnecting") logger.warn("redis", `connection ${state}`, detail);
  else if (state === "error" && isNetworkBlip(detail)) {
    // One connect timeout / reset that ioredis recovers from on its own is a
    // blip, not an outage (CLIPIRO-WEB-F: a lone ETIMEDOUT, reconnected
    // fine). Warn now; report an error only if still not back after
    // OUTAGE_AFTER_MS — a real outage still pages, and every command that
    // falls back reports too (logFallback). Anything else (WRONGPASS, TLS,
    // quota) is an error straight away.
    logger.warn("redis", "connection error", detail);
    if (!outageTimer) {
      outageTimer = setTimeout(() => {
        outageTimer = null;
        if (client.status !== "ready") logger.error("redis", `still not connected ${OUTAGE_AFTER_MS / 1000}s after a connection error`, detail);
      }, OUTAGE_AFTER_MS);
      outageTimer.unref?.();
    }
  } else logger.error("redis", `connection ${state}`, detail);
}

const OUTAGE_AFTER_MS = 30_000;
const NETWORK_BLIP_CODES = new Set(["ETIMEDOUT", "ECONNRESET", "EPIPE", "ECONNABORTED", "EAI_AGAIN", "EHOSTUNREACH", "ENETUNREACH"]);
function isNetworkBlip(err: unknown): boolean {
  const e = err as { code?: unknown; message?: unknown } | null;
  if (typeof e?.code === "string" && NETWORK_BLIP_CODES.has(e.code)) return true;
  return typeof e?.message === "string" && /(ETIMEDOUT|ECONNRESET|EPIPE)/.test(e.message);
}
let outageTimer: ReturnType<typeof setTimeout> | null = null;

if (isNewClient) {
  // Still swallow the event itself (an unhandled 'error' would crash the
  // process), but no longer silently.
  client.on("error", (err) => logState("error", err));
  client.on("close", () => {
    if (everReady && !droppedAt) droppedAt = Date.now();
    logState("closed");
  });
  client.on("reconnecting", () => logState("reconnecting"));
  client.on("ready", () => {
    everReady = true;
    droppedAt = 0;
    logState("ready");
  });

  // Eagerly open the connection at startup. If Redis is genuinely down this
  // rejects and commands fall back to the in-memory map as before.
  connectSettled = client.connect().then(() => {}, () => {});
}

/**
 * Await the initial handshake before issuing a command.
 *
 * Bounded: a Redis that never comes up must not hold requests open. After the
 * first settle this is an already-resolved promise, so the cost is one
 * microtask.
 */
async function ready(): Promise<void> {
  try {
    await Promise.race([
      connectSettled,
      // The handshake itself is bounded by connectTimeout, so this cap only
      // matters if ioredis never settles. It used to be 2s — shorter than a
      // cold-start handshake (~4.5s), so every request in that gap failed
      // into the fallback (CLIPIRO-WEB-5/-6/-H/-J, all at process start).
      new Promise<void>((resolve) => setTimeout(resolve, CONNECT_TIMEOUT_MS + 1000).unref?.()),
    ]);
  } catch { /* fall through to the command, which will use the fallback */ }
  // The handshake above only covers the FIRST connection. Upstash drops idle
  // connections; while ioredis reconnects, a command fails instantly (offline
  // queue off) into the fallback (Sentry CLIPIRO-WEB-5/-6). Wait out THAT
  // reconnect — a working connection that dropped moments ago, which comes
  // back in well under a second. Not a Redis that is genuinely down: there
  // every command (the proxy's maintenance check runs on every request) would
  // pay the wait, so after a few seconds, or with no connection ever, it fails
  // fast into the fallback exactly as before.
  if (droppedAt && Date.now() - droppedAt < FRESH_DROP_MS && RECONNECTING.has(client.status)) {
    await untilReady(1000);
  }
}

const FRESH_DROP_MS = 5000;

// States from which ioredis is on its way back to "ready" by itself. ("end"
// means it gave up, "wait" that nothing ever connected: waiting is pointless.)
const RECONNECTING = new Set(["connecting", "connect", "reconnecting", "close"]);

function untilReady(ms: number): Promise<void> {
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      client.off("ready", done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    timer.unref?.();
    client.once("ready", done);
  });
}

// The fallback is per-process, so a write that lands there is invisible to a
// later read that reaches the real Redis — under sustained failure (e.g. an
// Upstash quota lockout rejecting writes while reads still work) every session
// written via cacheSession silently vanishes and all auth breaks with no error
// anywhere. Log the underlying Redis error so the outage is visible, but
// throttled to once a minute per operation to keep a hot path from flooding
// stdout/Sentry.
const lastFallbackLog = new Map<string, number>();
function logFallback(op: string, err: unknown) {
  const now = Date.now();
  const last = lastFallbackLog.get(op) ?? 0;
  if (now - last < 60_000) return;
  lastFallbackLog.set(op, now);
  // Startup grace. Each bundle that imports this module (the proxy has its own)
  // opens its own connection, and a boot-time handshake can outlast ready()'s
  // cap: CLIPIRO-WEB-5 regressed 21s after the 2026-11-16 deploy, from the
  // proxy's maintenance check, which then fell back harmlessly. Before the
  // first connection ever succeeds, a fallback is a warning; an error is
  // reported only if Redis is still not connected STARTUP_GRACE_MS after load.
  if (!everReady && now - moduleLoadedAt < STARTUP_GRACE_MS) {
    logger.warn("redis", `${op} fell back to memory before the first connection`, err);
    armStartupCheck();
    return;
  }
  logger.error("redis", `${op} failed, using in-memory fallback (throttled: at most one log/min per op)`, err);
}

const moduleLoadedAt = Date.now();
const STARTUP_GRACE_MS = 30_000;
let startupCheckArmed = false;
function armStartupCheck() {
  if (startupCheckArmed) return;
  startupCheckArmed = true;
  const t = setTimeout(() => {
    if (!everReady) logger.error("redis", `not connected ${STARTUP_GRACE_MS / 1000}s after start (status: ${client.status}); commands are using the in-memory fallback`);
  }, Math.max(0, moduleLoadedAt + STARTUP_GRACE_MS - Date.now()));
  t.unref?.();
}

// Revoking a session (logout, password reset, admin suspend) must not
// "succeed" into the per-process fallback: the real Redis would still hold the
// session record and the token would keep working. In production with Redis
// configured, the *Strict methods retry briefly and then throw, so the caller
// reports a failure instead of a false success. Without REDIS_URL (local dev,
// tests) the fallback IS the store, so they behave like the plain methods.
const STRICT = process.env.NODE_ENV === "production" && Boolean(env.REDIS_URL);

export class RedisUnavailableError extends Error {
  constructor(op: string, cause: unknown) {
    super(`Redis ${op} failed after retries`, { cause });
    this.name = "RedisUnavailableError";
  }
}

async function strictly<T>(op: string, run: () => Promise<T>, fallbackRun: () => T): Promise<T> {
  if (!STRICT) {
    try {
      await ready();
      return await run();
    } catch (err) {
      logFallback(op, err);
      return fallbackRun();
    }
  }
  let lastErr: unknown;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      await ready();
      return await run();
    } catch (err) {
      lastErr = err;
      await new Promise((r) => setTimeout(r, 150 * attempt));
    }
  }
  logger.error("redis", `${op} (strict) failed after 3 attempts`, lastErr);
  throw new RedisUnavailableError(op, lastErr);
}

// KEYS[1] key; ARGV: hasExpected, expected, hasNext, next, ttlSeconds (0 = none).
const CAS_SCRIPT = `
local cur = redis.call('GET', KEYS[1])
if ARGV[1] == '0' then
  if cur then return 0 end
elseif cur ~= ARGV[2] then
  return 0
end
if ARGV[3] == '0' then
  redis.call('DEL', KEYS[1])
elseif tonumber(ARGV[5]) > 0 then
  redis.call('SET', KEYS[1], ARGV[4], 'EX', tonumber(ARGV[5]))
else
  redis.call('SET', KEYS[1], ARGV[4])
end
return 1
`;

// Thin wrapper that transparently falls back to in-memory when Redis is down
export const redis = {
  /** GET that throws instead of reading the fallback (see STRICT above). */
  getStrict(key: string): Promise<string | null> {
    return strictly("GET", () => client.get(key), () => fallbackGet(key));
  },
  /** SET [EX] that throws instead of writing the fallback (see STRICT above). */
  setStrict(key: string, value: string, ttlSeconds?: number): Promise<void> {
    return strictly(
      "SET",
      async () => { if (ttlSeconds) await client.set(key, value, "EX", ttlSeconds); else await client.set(key, value); },
      () => fallbackSet(key, value, ttlSeconds),
    );
  },
  /** DEL that throws instead of deleting from the fallback (see STRICT above). */
  delStrict(key: string): Promise<void> {
    return strictly("DEL", async () => { await client.del(key); }, () => fallbackDel(key));
  },
  /**
   * Compare-and-set, atomically: writes `next` (or deletes the key when
   * `next` is null) only while the key still holds exactly `expected` (null =
   * key absent). Returns false, writing nothing, when someone else changed
   * the key since the caller read it — the caller re-reads and tries again.
   *
   * This is what stops a read-modify-write from undoing another writer's
   * change: lib/auth.ts's session list used plain GET-then-SET, so an
   * activity bump that read the list before a revoke and wrote it after put
   * the revoked session straight back. `strict` throws instead of falling
   * back, like the *Strict methods above.
   */
  compareAndSet(key: string, expected: string | null, next: string | null, ttlSeconds?: number, { strict = false } = {}): Promise<boolean> {
    const run = async () => {
      const applied = await client.eval(CAS_SCRIPT, 1, key, expected === null ? "0" : "1", expected ?? "", next === null ? "0" : "1", next ?? "", String(ttlSeconds ?? 0));
      return applied === 1;
    };
    const local = () => {
      if (fallbackGet(key) !== expected) return false;
      if (next === null) fallbackDel(key);
      else fallbackSet(key, next, ttlSeconds);
      return true;
    };
    if (strict) return strictly("CAS", run, local);
    return (async () => {
      try {
        await ready();
        return await run();
      } catch (err) {
        logFallback("CAS", err);
        return local();
      }
    })();
  },
  async get(key: string): Promise<string | null> {
    try {
      await ready();
      return await client.get(key);
    } catch (err) {
      logFallback("GET", err);
      return fallbackGet(key);
    }
  },
  async set(key: string, value: string, ex?: "EX", ttl?: number): Promise<void> {
    try {
      await ready();
      if (ex === "EX" && ttl) await client.set(key, value, "EX", ttl);
      else await client.set(key, value);
    } catch (err) {
      logFallback("SET", err);
      fallbackSet(key, value, ttl);
    }
  },
  async del(key: string): Promise<void> {
    try {
      await ready();
      await client.del(key);
    } catch (err) {
      logFallback("DEL", err);
      fallbackDel(key);
    }
  },
  /** SET NX EX: true when this call created the key, false when it already existed. */
  async setNx(key: string, value: string, ttlSeconds: number): Promise<boolean> {
    try {
      await ready();
      return (await client.set(key, value, "EX", ttlSeconds, "NX")) === "OK";
    } catch (err) {
      logFallback("SETNX", err);
      if (fallbackGet(key) !== null) return false;
      fallbackSet(key, value, ttlSeconds);
      return true;
    }
  },
  /**
   * Reads and deletes in one step, for single-use tokens: of two concurrent
   * callers only one gets the value. Servers older than Redis 6.2 (no GETDEL)
   * get a GET+DEL instead, which is no worse than what callers did before.
   */
  async getdel(key: string): Promise<string | null> {
    try {
      await ready();
      try {
        return await client.getdel(key);
      } catch (err) {
        if (!/unknown command/i.test(String(err))) throw err;
        const value = await client.get(key);
        if (value !== null) await client.del(key);
        return value;
      }
    } catch (err) {
      logFallback("GETDEL", err);
      const value = fallbackGet(key);
      fallbackDel(key);
      return value;
    }
  },
  /**
   * Atomically increments a counter and returns its new value, setting a TTL
   * the first time the key is created (fixed-window counter). Used for rate
   * limiting — a small race on the very first increment (INCR then EXPIRE,
   * not a single atomic op) is an accepted tradeoff for a rate limiter.
   *
   * Admin-audit note (accepted tradeoff, not changed): this same fallback
   * path backs the admin elevation OTP's rate limits (lib/admin/elevation.ts)
   * and the withAdmin() per-route limits (lib/rate-limit.ts). During a real
   * Redis outage, counters become per-instance instead of shared, narrowing
   * (not removing) those limits on a multi-instance deploy. Already logged
   * above (logFallback, throttled to 1/min/op); deliberately not made to
   * fail closed, since that would lock every admin out of /admin whenever
   * Redis has any outage, for any reason.
   */
  async incrWithExpire(key: string, ttlSeconds: number): Promise<number> {
    try {
      await ready();
      const count = await client.incr(key);
      if (count === 1) await client.expire(key, ttlSeconds);
      return count;
    } catch (err) {
      logFallback("INCR", err);
      return fallbackIncr(key, ttlSeconds);
    }
  },
  /**
   * Gives back one unit taken by incrWithExpire — for a quota slot consumed by
   * a request that then did not go ahead. Never takes a counter below zero,
   * and leaves the TTL alone so the window doesn't reset.
   */
  async decrFloor(key: string): Promise<void> {
    try {
      await ready();
      const n = await client.decr(key);
      if (n < 0) await client.set(key, "0", "KEEPTTL");
    } catch (err) {
      logFallback("DECR", err);
      const entry = counterFallback.get(key);
      if (entry && entry.count > 0) entry.count -= 1;
    }
  },
  // ── List ops ──────────────────────────────────────────────────────────
  // Used by lib/pipeline-metrics.ts for bounded ring buffers of stage
  // samples. The in-memory fallback keeps the same shape so a Redis outage
  // degrades metrics rather than breaking the pipeline that emits them.
  async lpush(key: string, value: string): Promise<void> {
    try {
      await ready();
      await client.lpush(key, value);
    } catch (err) {
      logFallback("LPUSH", err);
      const list = listFallback.get(key) ?? [];
      list.unshift(value);
      listFallback.set(key, list);
    }
  },
  /**
   * Push onto a capped ring buffer in ONE round trip.
   *
   * LPUSH + LTRIM + EXPIRE as three separate awaits costs three round trips
   * and three commands per sample, which on a metered/remote Redis is three
   * times the load for no benefit — they always occur together.
   */
  async pipelineRingPush(key: string, value: string, maxLen: number, ttlSeconds: number): Promise<void> {
    try {
      await ready();
      await client.pipeline()
        .lpush(key, value)
        .ltrim(key, 0, maxLen - 1)
        .expire(key, ttlSeconds)
        .exec();
    } catch (err) {
      logFallback("PIPELINE", err);
      const list = listFallback.get(key) ?? [];
      list.unshift(value);
      listFallback.set(key, list.slice(0, maxLen));
    }
  },
  async ltrim(key: string, start: number, stop: number): Promise<void> {
    try {
      await ready();
      await client.ltrim(key, start, stop);
    } catch (err) {
      logFallback("LTRIM", err);
      const list = listFallback.get(key);
      if (list) listFallback.set(key, list.slice(start, stop + 1));
    }
  },
  async lrange(key: string, start: number, stop: number): Promise<string[]> {
    try {
      await ready();
      return await client.lrange(key, start, stop);
    } catch (err) {
      logFallback("LRANGE", err);
      return (listFallback.get(key) ?? []).slice(start, stop + 1);
    }
  },
  async expire(key: string, ttlSeconds: number): Promise<void> {
    try {
      await ready();
      await client.expire(key, ttlSeconds);
    } catch (err) {
      logFallback("EXPIRE", err);
      // The fallback map is process-local and short-lived anyway.
    }
  },

  /**
   * Real connectivity check with no in-memory fallback — used by the health
   * endpoint. Every other method above intentionally swallows a down Redis
   * into the fallback map, which would make a health check lie about an
   * actual outage. Probes with a real SET, not PING: a write-locked instance
   * (e.g. Upstash free-tier quota lockout) answers PING fine while rejecting
   * every write, which once let /api/health report a healthy Redis during a
   * total auth outage (sessions could never be stored).
   */
  async ping(): Promise<boolean> {
    try {
      await client.set("health:write-probe", "1", "EX", 60);
      return true;
    } catch {
      return false;
    }
  },
};
