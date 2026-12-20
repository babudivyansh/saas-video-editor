import jwt from "jsonwebtoken";
import { createHash, randomBytes, randomUUID } from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { redis } from "./redis";
import { prisma } from "./prisma";
import { env } from "@/lib/env";
import { describeDevice } from "@/lib/device";
import { getClientIp } from "@/lib/rate-limit";
import { effectivePlan } from "@/lib/plans/effective-plan";
import type { TierId } from "@/lib/plans/tiers";
import { LOCALE_COOKIE, isSupportedLocale } from "@/lib/i18n-locales";
import { SIGNED_IN_COOKIE } from "@/lib/client-session";

const JWT_SECRET = env.JWT_SECRET;
const SESSION_TTL = 60 * 60 * 24 * 7; // 7 days in seconds

export const SESSION_COOKIE_NAME = "session";

export interface TokenPayload {
  userId: string;
  email: string;
  sessionId: string;
}

// Pinned on both sides so a token can only ever be checked as HS256 — never
// whatever algorithm its own header happens to claim.
export function signToken(payload: TokenPayload, expiresInSec: number = SESSION_TTL, jwtid?: string): string {
  // Only the three claims: a payload decoded from an earlier token also
  // carries iat/exp, which jwt.sign refuses alongside expiresIn.
  const { userId, email, sessionId } = payload;
  return jwt.sign({ userId, email, sessionId }, JWT_SECRET, { expiresIn: expiresInSec, algorithm: "HS256", ...(jwtid ? { jwtid } : {}) });
}

export function verifyToken(token: string): TokenPayload {
  return jwt.verify(token, JWT_SECRET, { algorithms: ["HS256"] }) as TokenPayload;
}

/**
 * Sets the httpOnly session cookie — the web's only copy of the session
 * (lib/client-session.ts). Mirrors the JWT's own expiry so the cookie never
 * outlives the token it carries. The readable SIGNED_IN_COOKIE beside it holds
 * no credential; it only tells the page a session exists.
 */
export function setSessionCookie(res: NextResponse, token: string): void {
  const secure = process.env.NODE_ENV === "production";
  res.cookies.set(SESSION_COOKIE_NAME, token, { httpOnly: true, secure, sameSite: "lax", maxAge: SESSION_TTL, path: "/" });
  res.cookies.set(SIGNED_IN_COOKIE, "1", { httpOnly: false, secure, sameSite: "lax", maxAge: SESSION_TTL, path: "/" });
}

/**
 * Refreshes the `locale` cookie i18n/request.ts reads from the user's saved
 * `preferredLanguage`, so a fresh browser/device (or one whose cookie was
 * cleared) picks up their real language immediately at login instead of
 * silently falling back to English until they happen to visit Settings.
 * Every login-completing route must call this alongside setSessionCookie —
 * two of the four (reactivate, verify-otp) previously didn't, which is
 * exactly the kind of per-route copy/paste this centralizes against.
 */
export function setLocaleCookieFromUser(res: NextResponse, preferredLanguage: string | null | undefined): void {
  if (!preferredLanguage || !isSupportedLocale(preferredLanguage)) return;
  res.cookies.set(LOCALE_COOKIE, preferredLanguage, {
    maxAge: 60 * 60 * 24 * 365,
    path: "/",
    sameSite: "lax",
  });
}

export function clearSessionCookie(res: NextResponse): void {
  res.cookies.set(SESSION_COOKIE_NAME, "", { maxAge: 0, path: "/" });
  res.cookies.set(SIGNED_IN_COOKIE, "", { maxAge: 0, path: "/" });
}

// ── Multi-session support ───────────────────────────────────────────────
// A user can now have several concurrent valid sessions (one per device),
// where the old scheme had exactly one (logging in anywhere silently killed
// every other device). Each user's active sessions live under a single Redis
// key as a JSON array: lib/redis.ts's shared wrapper only exposes get/set/del
// (no native Set command, and no Set support in its in-memory fallback), so a
// read-modify-write array is the pattern that actually fits it. Every write
// goes through updateSessions (compare-and-set), so concurrent writers can't
// undo each other — above all, can't bring back a revoked session.
//
// Deploying this is a one-time breaking change for whoever's already logged
// in: existing tokens have no `sessionId` claim, getAuthUser below rejects
// those outright rather than trying to bridge old/new formats, and every
// user is prompted to log in again. Intentional — patching around it would
// add real complexity to a security-sensitive path for a self-resolving,
// one-time inconvenience.

export interface SessionInfo {
  sessionId: string;
  device: string;
  ip: string | null;
  country: string | null;
  createdAt: number; // epoch ms
  lastSeenAt: number; // epoch ms
  expiresAt: number; // epoch ms
}

interface SessionRecord extends SessionInfo {
  tokenHash: string; // sha256 of the JWT — never the raw token, so a Redis snapshot/log leak can't be replayed directly
  /** Mobile app sessions only (see the mobile section below). */
  client?: "mobile";
  refreshHash?: string;
  /** Refresh tokens already rotated away; presenting one again revokes the session. */
  retiredRefreshHashes?: string[];
}

function sessionsKey(userId: string): string {
  return `sessions:${userId}`;
}

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function parseSessions(raw: string | null): SessionRecord[] {
  if (!raw) return [];
  let records: SessionRecord[];
  try {
    records = JSON.parse(raw);
  } catch {
    return [];
  }
  const now = Date.now();
  return records.filter((r) => r.expiresAt > now);
}

// strict: revocation paths. A read that silently returned the empty fallback
// during an outage, then a write back of that, would "revoke" nothing while
// reporting success (lib/redis.ts, STRICT).
async function readSessions(userId: string, strict = false): Promise<SessionRecord[]> {
  return parseSessions(strict ? await redis.getStrict(sessionsKey(userId)) : await redis.get(sessionsKey(userId)));
}

const SESSION_UPDATE_ATTEMPTS = 8;

/**
 * The only way the session list is written. `mutate` gets the live records
 * and returns the list to store (or null to write nothing) plus a result.
 * The write is a compare-and-set against exactly what was read, retried on
 * conflict, so two writers can never lose each other's change.
 *
 * Before this, every writer was a plain GET-then-SET of the whole array. A
 * request from another device that bumped its lastSeenAt (or a login, a
 * country backfill, a mobile refresh) could read the list just before a
 * password change revoked the other sessions and write it back just after
 * — restoring every session the revoke had removed. That is how a session
 * survived "change password" (security report, 2026-12-18).
 */
async function updateSessions<T>(
  userId: string,
  mutate: (records: SessionRecord[]) => { records: SessionRecord[] | null; result: T },
  strict = false,
): Promise<T> {
  const key = sessionsKey(userId);
  for (let attempt = 0; attempt < SESSION_UPDATE_ATTEMPTS; attempt++) {
    const raw = strict ? await redis.getStrict(key) : await redis.get(key);
    const { records, result } = mutate(parseSessions(raw));
    if (records === null) return result;
    let next: string | null = null;
    let ttl: number | undefined;
    if (records.length > 0) {
      // The key lives as long as its longest session: a 60-day mobile session
      // must not vanish because a 7-day web session wrote the key last.
      const longest = Math.max(...records.map((r) => r.expiresAt));
      ttl = Math.max(1, Math.ceil((longest - Date.now()) / 1000));
      next = JSON.stringify(records);
    }
    if (await redis.compareAndSet(key, raw, next, ttl, { strict })) return result;
  }
  throw new Error(`session list for ${userId} kept changing under concurrent writes`);
}

export interface SessionMeta {
  device: string;
  ip: string | null;
  country: string | null;
}

/** Registers a newly-issued token as one active session among possibly several. */
export async function cacheSession(userId: string, sessionId: string, token: string, meta: SessionMeta): Promise<void> {
  const now = Date.now();
  const record: SessionRecord = {
    sessionId,
    tokenHash: hashToken(token),
    device: meta.device,
    ip: meta.ip,
    country: meta.country,
    createdAt: now,
    lastSeenAt: now,
    expiresAt: now + SESSION_TTL * 1000,
  };
  await updateSessions(userId, (records) => ({ records: [...records, record], result: undefined }));
}

/** Every active session for a user, newest-activity first, never exposing the token hash. */
export async function listSessions(userId: string): Promise<SessionInfo[]> {
  const records = await readSessions(userId);
  return records
    .map(({ tokenHash, ...info }) => { void tokenHash; return info; })
    .sort((a, b) => b.lastSeenAt - a.lastSeenAt);
}

export async function invalidateOneSession(userId: string, sessionId: string): Promise<void> {
  await updateSessions(userId, (records) => ({ records: records.filter((r) => r.sessionId !== sessionId), result: undefined }), true);
}

/** Kills every session, or every session except one (e.g. the one that just changed the password). */
export async function invalidateAllSessions(userId: string, exceptSessionId?: string): Promise<void> {
  if (!exceptSessionId) {
    await redis.delStrict(sessionsKey(userId));
    return;
  }
  await updateSessions(userId, (records) => ({ records: records.filter((r) => r.sessionId === exceptSessionId), result: undefined }), true);
}

// Back-compat name for admin call sites that want everything gone (suspend,
// incident-response "revoke all") — they never had per-session granularity
// and still don't need it.
export async function invalidateSession(userId: string): Promise<void> {
  await invalidateAllSessions(userId);
}

/** Best-effort activity timestamp bump — never awaited by the caller, never fails the auth check it runs alongside. */
function touchSession(userId: string, sessionId: string): void {
  updateSessions(userId, (records) => {
    const match = records.find((r) => r.sessionId === sessionId);
    // Gone (revoked meanwhile) or seen recently: write nothing. Throttles writes to once per 5min per session.
    if (!match || Date.now() - match.lastSeenAt < 5 * 60 * 1000) return { records: null, result: undefined };
    match.lastSeenAt = Date.now();
    return { records, result: undefined };
  }).catch(() => { /* best-effort */ });
}

const JWT_SHAPE = /^[\w-]+\.[\w-]+\.[\w-]+$/;
const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * Cookie-authenticated writes must come from our own pages. SameSite=Lax
 * already keeps the cookie off cross-site POST/PUT/DELETE; this is the second
 * lock: a browser that says the request is cross-site (Sec-Fetch-Site) or
 * names a foreign Origin is refused. Requests with neither header (server to
 * server, tests) carry no ambient browser cookie to abuse.
 */
function isSameOriginWrite(req: NextRequest): boolean {
  if (SAFE_METHODS.has(req.method)) return true;
  const site = req.headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") return false;
  const origin = req.headers.get("origin");
  if (!origin) return true;
  let originHost: string;
  try { originHost = new URL(origin).host; } catch { return false; }
  const allowed = new Set([req.headers.get("host"), req.nextUrl.host]);
  try { allowed.add(new URL(env.NEXT_PUBLIC_APP_URL).host); } catch { /* unset in tests */ }
  return allowed.has(originHost);
}

/**
 * Resolves the caller from a real Bearer JWT (the Android app) or, failing
 * that, the httpOnly session cookie (the web, lib/client-session.ts). A Bearer
 * value that isn't JWT-shaped — the web's placeholder, or "null" from code
 * that never had a token — is ignored rather than rejected, so the cookie
 * decides. A JWT-shaped Bearer is authoritative: if it's invalid the request
 * is unauthenticated, with no fall-through to a cookie.
 */
export async function getAuthUser(req: NextRequest): Promise<TokenPayload | null> {
  const authHeader = req.headers.get("authorization");
  const bearer = authHeader?.startsWith("Bearer ") ? authHeader.slice(7).trim() : null;
  let token: string | null = null;
  if (bearer && JWT_SHAPE.test(bearer)) {
    token = bearer;
  } else {
    token = req.cookies.get(SESSION_COOKIE_NAME)?.value ?? null;
    if (token && !isSameOriginWrite(req)) return null;
  }
  if (!token) return null;
  try {
    const payload = verifyToken(token);
    if (!payload.sessionId) return null; // pre-migration token shape — reject rather than silently trust
    const records = await readSessions(payload.userId);
    const match = records.find((r) => r.sessionId === payload.sessionId);
    if (!match || match.tokenHash !== hashToken(token)) return null;
    touchSession(payload.userId, payload.sessionId);
    return payload;
  } catch {
    return null;
  }
}

/**
 * Same verification as `getAuthUser`, but reading the httpOnly `session` cookie
 * instead of an Authorization header — so Server Components can render
 * authenticated data.
 *
 * Without this the Social Tracker is a four-hop client waterfall: HTML, then
 * hydrate, then read the token out of localStorage, then fetch. Nothing renders
 * until JavaScript runs.
 *
 * The session record check is identical and deliberately so: a valid JWT alone
 * is not enough, the server-side session must still exist and its hash must
 * match. `cookies()` is a Promise in Next 16 and must be awaited.
 */
export async function getServerAuthUser(): Promise<TokenPayload | null> {
  const { cookies } = await import("next/headers");
  const token = (await cookies()).get(SESSION_COOKIE_NAME)?.value;
  if (!token) return null;
  try {
    const payload = verifyToken(token);
    if (!payload.sessionId) return null;
    const records = await readSessions(payload.userId);
    const match = records.find((r) => r.sessionId === payload.sessionId);
    if (!match || match.tokenHash !== hashToken(token)) return null;
    touchSession(payload.userId, payload.sessionId);
    return payload;
  } catch {
    return null;
  }
}

/**
 * Server Component counterpart to `requireSubscriber`, reporting WHY access is
 * denied instead of collapsing every reason into one `null`.
 *
 * The two denials need opposite responses, and only one of them is the user's
 * own doing. `proxy.ts` gates protected pages with getOptimisticAuth, which
 * checks only that the session cookie's JWT parses and has not expired —
 * deliberately no Redis or Postgres lookup, so it stays cheap on every
 * request. A request whose *session record* is gone therefore still reaches
 * the page. That happens when the session was revoked or signed out from
 * another device, and also whenever Redis is unreachable, since lib/redis.ts
 * answers a failed GET out of an empty per-process fallback map.
 *
 * Collapsing that case into the same `null` as a lapsed subscription told a
 * paying subscriber they had no subscription during a cache outage — wrong,
 * and with nothing they could do about it. Callers must be able to tell the
 * two apart; see `requireSubscriberOrRedirect` in the Social Tracker's
 * shared.ts for the routing each one needs.
 */
export type ServerSubscriberState =
  | { status: "active"; auth: TokenPayload }
  | { status: "unsubscribed"; auth: TokenPayload }
  | { status: "unauthenticated" };

export async function getServerSubscriberState(): Promise<ServerSubscriberState> {
  const auth = await getServerAuthUser();
  if (!auth) return { status: "unauthenticated" };
  const user = await prisma.user.findUnique({
    where: { id: auth.userId },
    select: { subscriptionEndsAt: true },
  });
  const active = !!user?.subscriptionEndsAt && user.subscriptionEndsAt > new Date();
  return active ? { status: "active", auth } : { status: "unsubscribed", auth };
}

/**
 * Completes a login (password, phone/email OTP, or Google OAuth) — issues a
 * session-bound JWT and registers it with device/IP metadata. The one place
 * every login-completing route shares, so device capture and session
 * issuance can't drift between them the way duplicated inline logic would.
 *
 * Deliberately does NOT do the IP→country geo lookup here (that's a network
 * call to a third party) — login/route.ts already does that lookup itself
 * for the sign-in alert email; call updateSessionCountry from within that
 * existing fire-and-forget block instead of doubling the external request.
 */
export async function completeLogin(
  req: NextRequest,
  user: { id: string; email: string },
): Promise<{ token: string; sessionId: string; device: string; ip: string | null }> {
  const sessionId = randomUUID();
  const token = signToken({ userId: user.id, email: user.email, sessionId });
  const device = describeDevice(req.headers.get("user-agent") ?? "");
  const rawIp = getClientIp(req);
  const ip = rawIp === "unknown" ? null : rawIp;

  await cacheSession(user.id, sessionId, token, { device, ip, country: null });
  return { token, sessionId, device, ip };
}

// ── Mobile app sessions ─────────────────────────────────────────────────
// The Android app (/api/mobile/v1) signs in through the same routes and the
// same session records as the web, then converts the session it was issued:
// a 1-hour access JWT (same format, so getAuthUser is unchanged) plus an
// opaque refresh token that rotates on every use. The session slides to 60
// days from its last refresh. Presenting a refresh token that was already
// rotated away means it was copied, so the whole session is revoked.

export const MOBILE_ACCESS_TTL = 60 * 60; // 1 hour
export const MOBILE_REFRESH_TTL = 60 * 60 * 24 * 60; // 60 days, sliding
const RETIRED_REFRESH_KEPT = 20;

export interface MobileTokens {
  accessToken: string;
  refreshToken: string;
  /** Seconds until accessToken expires. */
  expiresIn: number;
}

function rotateMobileTokens(payload: TokenPayload, record: SessionRecord): MobileTokens {
  // A fresh jti per token: two refreshes in the same second would otherwise
  // mint byte-identical tokens, and the old one must stop working.
  const accessToken = signToken(payload, MOBILE_ACCESS_TTL, randomUUID());
  // userId and sessionId ride in the token so refresh can find the record
  // without a global index; the random part is what proves possession.
  const refreshToken = `${payload.userId}.${payload.sessionId}.${randomBytes(32).toString("base64url")}`;
  const now = Date.now();
  if (record.refreshHash) {
    record.retiredRefreshHashes = [record.refreshHash, ...(record.retiredRefreshHashes ?? [])].slice(0, RETIRED_REFRESH_KEPT);
  }
  record.client = "mobile";
  record.tokenHash = hashToken(accessToken);
  record.refreshHash = hashToken(refreshToken);
  record.lastSeenAt = now;
  record.expiresAt = now + MOBILE_REFRESH_TTL * 1000;
  return { accessToken, refreshToken, expiresIn: MOBILE_ACCESS_TTL };
}

/**
 * Turns a session a login route just issued (a 7-day web token) into a mobile
 * session. The web token stops working at once: its hash no longer matches.
 */
export async function convertToMobileSession(webToken: string): Promise<MobileTokens | null> {
  let payload: TokenPayload;
  try {
    payload = verifyToken(webToken);
  } catch {
    return null;
  }
  return updateSessions(payload.userId, (records) => {
    const record = records.find((r) => r.sessionId === payload.sessionId && r.tokenHash === hashToken(webToken));
    if (!record) return { records: null, result: null };
    return { records, result: rotateMobileTokens(payload, record) };
  });
}

function parseRefreshToken(token: string): { userId: string; sessionId: string } | null {
  const [userId, sessionId, secret, extra] = token.split(".");
  return userId && sessionId && secret && extra === undefined ? { userId, sessionId } : null;
}

export type MobileRefreshResult = { ok: true; tokens: MobileTokens } | { ok: false; reason: "invalid" | "reused" };

/** Swaps a refresh token for a new pair. One use per token. */
export async function refreshMobileSession(refreshToken: string): Promise<MobileRefreshResult> {
  const ids = parseRefreshToken(refreshToken);
  if (!ids) return { ok: false, reason: "invalid" };
  const records = await readSessions(ids.userId);
  const record = records.find((r) => r.sessionId === ids.sessionId && r.client === "mobile");
  if (!record) return { ok: false, reason: "invalid" };
  const hash = hashToken(refreshToken);
  const dropSession = () => updateSessions(ids.userId, (live) => ({ records: live.filter((r) => r.sessionId !== ids.sessionId), result: undefined }));
  if (record.refreshHash !== hash) {
    if (record.retiredRefreshHashes?.includes(hash)) {
      await dropSession();
      return { ok: false, reason: "reused" };
    }
    return { ok: false, reason: "invalid" };
  }
  const user = await prisma.user.findUnique({ where: { id: ids.userId }, select: { email: true, suspendedAt: true, deactivatedAt: true } });
  if (!user || user.suspendedAt || user.deactivatedAt) {
    await dropSession();
    return { ok: false, reason: "invalid" };
  }
  // Rotate against the live list: the session may have been revoked (or this
  // refresh token used by a racing call) while the user lookup ran.
  return updateSessions<MobileRefreshResult>(ids.userId, (live) => {
    const current = live.find((r) => r.sessionId === ids.sessionId && r.client === "mobile" && r.refreshHash === hash);
    if (!current) return { records: null, result: { ok: false, reason: "invalid" } };
    const tokens = rotateMobileTokens({ userId: ids.userId, email: user.email, sessionId: ids.sessionId }, current);
    return { records: live, result: { ok: true, tokens } };
  });
}

/** Ends the mobile session a refresh token (current or retired) belongs to; which one, or null. */
export async function revokeMobileSession(refreshToken: string): Promise<{ userId: string; sessionId: string } | null> {
  const ids = parseRefreshToken(refreshToken);
  if (!ids) return null;
  const hash = hashToken(refreshToken);
  return updateSessions(ids.userId, (records) => {
    const record = records.find((r) => r.sessionId === ids.sessionId && (r.refreshHash === hash || r.retiredRefreshHashes?.includes(hash)));
    if (!record) return { records: null, result: null };
    return { records: records.filter((r) => r.sessionId !== ids.sessionId), result: ids };
  }, true);
}

/** Backfills the country on an already-cached session once an async geo lookup resolves. */
export async function updateSessionCountry(userId: string, sessionId: string, country: string): Promise<void> {
  await updateSessions(userId, (records) => {
    const match = records.find((r) => r.sessionId === sessionId);
    if (!match) return { records: null, result: undefined };
    match.country = country;
    return { records, result: undefined };
  });
}

/**
 * Resolves the caller and confirms they are an ADMIN.
 * Role is read from Postgres per-request (not embedded in the JWT) so a
 * promotion/demotion takes effect immediately without re-issuing tokens.
 * Returns the token payload for admins, or null otherwise (caller should 403).
 */
export async function requireAdmin(req: NextRequest): Promise<TokenPayload | null> {
  const auth = await getAuthUser(req);
  if (!auth) return null;
  const user = await prisma.user.findUnique({
    where: { id: auth.userId },
    select: { role: true },
  });
  return user?.role === "ADMIN" ? auth : null;
}

/**
 * Resolves the caller and confirms they have an active subscription. Used to
 * gate subscriber-only features (e.g. Social Tracker). Subscription state is
 * read from Postgres per-request so expiry/upgrades take effect immediately.
 * Returns the token payload for active subscribers, or null otherwise.
 */
export async function requireSubscriber(req: NextRequest): Promise<TokenPayload | null> {
  const auth = await getAuthUser(req);
  if (!auth) return null;
  const user = await prisma.user.findUnique({
    where: { id: auth.userId },
    select: { subscriptionEndsAt: true },
  });
  const active = !!user?.subscriptionEndsAt && user.subscriptionEndsAt > new Date();
  return active ? auth : null;
}

const API_KEY_PREFIX = "sk_live_";

function hashApiKey(plaintext: string): string {
  return createHash("sha256").update(plaintext).digest("hex");
}

/**
 * Mints a new public-API key. Returns the plaintext exactly once — callers
 * must show it to the user immediately and store only `hash`/`prefix`
 * (ApiKey.keyHash/keyPrefix). There is no way to recover the plaintext later.
 */
export function generateApiKey(): { plaintext: string; hash: string; prefix: string } {
  const plaintext = `${API_KEY_PREFIX}${randomBytes(24).toString("base64url")}`;
  return { plaintext, hash: hashApiKey(plaintext), prefix: plaintext.slice(0, 12) };
}

export interface ApiKeyAuth {
  userId: string;
  apiKeyId: string;
  scopes: string[];
}

/**
 * Resolves the caller of a public /api/v1/** request via its API key —
 * separate from getAuthUser's session-cookie/JWT flow, since these are two
 * different trust boundaries (a leaked API key shouldn't grant the same
 * access surface as a browser session, even though both currently resolve to
 * "acting as this user"). A revoked or expired key always fails closed, and
 * so does a key whose owner is suspended or deactivated — login is blocked
 * for those accounts, and a key must not outlive that.
 */
export async function getApiKeyAuth(req: NextRequest): Promise<ApiKeyAuth | null> {
  const authHeader = req.headers.get("authorization");
  const key = authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : null;
  if (!key || !key.startsWith(API_KEY_PREFIX)) return null;

  const row = await prisma.apiKey.findUnique({
    where: { keyHash: hashApiKey(key) },
    include: { user: { select: { suspendedAt: true, deactivatedAt: true } } },
  });
  if (!row || row.revokedAt) return null;
  if (row.expiresAt && row.expiresAt < new Date()) return null;
  if (!row.user || row.user.suspendedAt || row.user.deactivatedAt) return null;

  // Best-effort — a slow/failed write here shouldn't fail the actual request.
  void prisma.apiKey.update({
    where: { id: row.id },
    data: { lastUsedAt: new Date(), requestCount: { increment: 1 } },
  }).catch(() => {});

  return { userId: row.userId, apiKeyId: row.id, scopes: row.scopes };
}

/**
 * Revokes every live API key a user holds. Called wherever the account's
 * credentials are reset or its access is pulled (password reset/change, 2FA
 * disable, admin suspend) — signing out sessions alone left a key minted from
 * a hijacked session working indefinitely. Takes one id or many (admin bulk
 * suspend). Returns how many keys were revoked.
 */
export async function revokeAllApiKeys(userIds: string | string[]): Promise<number> {
  const ids = Array.isArray(userIds) ? userIds : [userIds];
  if (ids.length === 0) return 0;
  const { count } = await prisma.apiKey.updateMany({
    where: { userId: { in: ids }, revokedAt: null },
    data: { revokedAt: new Date() },
  });
  return count;
}

/**
 * Resolves a user's plan tier for model-access gating (see lib/credits.ts's
 * checkModelAccess). "free" is returned for no plan, an expired subscription,
 * or a plan row with no tier (packs/addons never carry one) — it's a
 * sentinel, not a purchasable Plan row. Read from Postgres per-request, same
 * reasoning as requireAdmin/requireSubscriber above (expiry/upgrades take
 * effect immediately without re-issuing tokens).
 */
export async function getUserTier(userId: string): Promise<TierId> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { subscriptionEndsAt: true, plan: { select: { tier: true } } },
  });
  // The rule itself lives in lib/plans/effective-plan.ts so this and the
  // /api/auth/me payload and the dashboard header cannot drift apart again.
  return effectivePlan(user).tier;
}
