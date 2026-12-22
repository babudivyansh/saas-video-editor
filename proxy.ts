import { randomUUID } from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { SESSION_COOKIE_NAME, verifyToken } from "@/lib/auth";
import { publicPathForAppPath } from "@/app/components/featureLinks";
import { getSafeNextPath, withNextParam } from "@/lib/safe-redirect";
import { isPublicApiRoute } from "@/lib/api-public-routes";
import { ATTRIBUTION_COOKIE, FIRST_TOUCH_COOKIE, attributionFromParams, buildFirstTouchCookie, isAssetPath } from "@/lib/marketing-attribution";

/** The site's public host (clipiro.com), whatever host the request arrived on. */
function publicHost(): string {
  try {
    return new URL(process.env.NEXT_PUBLIC_APP_URL || "https://clipiro.com").hostname;
  } catch {
    return "clipiro.com";
  }
}
import { prefersMarkdown } from "@/lib/agent/accept";
import { rateLimit } from "@/lib/rate-limit";
import { buildCsp } from "@/lib/csp";
import { adminOrigin, isAdminApiPath, isAdminHostAuthPage, isAdminPagePath, isStaticFilePath, requestHost } from "@/lib/admin-host";
import { featureForApiCall, featureForPagePath } from "@/lib/feature-maintenance-registry";

// Where a page of a feature in maintenance is rewritten to (app/dashboard/maintenance).
const MAINTENANCE_PAGE = "/dashboard/maintenance";

// Sets the enforcing CSP (see lib/csp.ts) on every response this file returns,
// API responses included.
function withCsp(response: NextResponse, csp: string): NextResponse {
  response.headers.set("Content-Security-Policy", csp);
  return response;
}

// Group-level rate limits for route families where abuse-resistance matters
// more than per-route cost tuning (unlike generate/*, tools/*, which use
// lib/with-rate-limit.ts per-route since their cost varies by AI provider
// call). Applied here, not per-file, so no admin/social/billing route can be
// missed as new ones are added.
const GROUP_LIMITS: { prefix: string; name: string; limit: number; windowSec: number }[] = [
  { prefix: "/api/admin/", name: "admin", limit: 60, windowSec: 60 },
  { prefix: "/api/social/", name: "social", limit: 60, windowSec: 60 },
  { prefix: "/api/billing/", name: "billing", limit: 30, windowSec: 60 },
  { prefix: "/api/affiliate/", name: "affiliate", limit: 30, windowSec: 60 },
];

// Auth-gated app surfaces: unauthenticated visitors get bounced to /login
// before the page ever renders, instead of relying on each page's own
// client-side check (previously inconsistent — e.g. /dashboard had none at
// all, so a signed-out visitor just saw an empty shell).
// /billing is no longer a route — it redirects to /dashboard?billing=1, which
// this list already covers. redirects() runs before the proxy, so a signed-out
// hit on /billing lands on /dashboard and is bounced to /login from there.
const PROTECTED_PAGE_PREFIXES = ["/dashboard", "/editor"];
// Signed-out-only entry points: once authenticated, redirect straight into
// the app instead of re-showing the landing/login/register screen.
const SIGNED_OUT_ONLY_PATHS = ["/", "/login", "/register"];

/**
 * Optimistic auth check — session cookie present + signature/expiry valid,
 * no Postgres/session-revocation lookup, so it stays cheap on every request.
 * Shared by both the /api and page-routing branches of proxy() below. This
 * is a safety net, not a replacement for requireAdmin/requireSubscriber's
 * (or getAuthUser's) authoritative per-route DB checks.
 */
function getOptimisticAuth(request: NextRequest, { bearer = false }: { bearer?: boolean } = {}): { userId: string } | null {
  const header = request.headers.get("authorization");
  // API routes also take `Authorization: Bearer <jwt>`: the Android app
  // (/api/mobile/v1) has no cookie jar. Same check as the cookie; pages
  // still read only the cookie, which is all a browser navigation carries.
  const session = request.cookies.get(SESSION_COOKIE_NAME)?.value ?? (bearer && header?.startsWith("Bearer ") ? header.slice(7) : undefined);
  if (!session) return null;
  try {
    return { userId: verifyToken(session).userId };
  } catch {
    return null;
  }
}

/**
 * Single proxy.ts (only one is supported per project) covering three
 * unrelated concerns, branched on pathname:
 *  - /api/*: the optimistic auth gate (see getOptimisticAuth) plus
 *    group-level rate limits for admin/social/billing (GROUP_LIMITS above).
 *  - protected pages (/dashboard, /billing): redirect to /login when the
 *    optimistic check fails.
 *  - signed-out-only pages (/, /login, /register): redirect to /dashboard
 *    when the optimistic check succeeds.
 *  - everything else: first-click affiliate attribution cookie.
 */
// www.clipiro.com served the whole site as a 200 duplicate of the apex (the
// canonical tag pointed home, but links and AI citations still split across
// two hosts). Permanent redirect, keeping path and query; 308 for anything but
// GET/HEAD so a stray POST isn't turned into a GET.
const WWW_HOST = "www.clipiro.com";

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if (requestHost(request) === WWW_HOST) {
    const target = new URL(`${pathname}${request.nextUrl.search}`, "https://clipiro.com");
    const status = request.method === "GET" || request.method === "HEAD" ? 301 : 308;
    return NextResponse.redirect(target, status);
  }
  const nonce = Buffer.from(randomUUID()).toString("base64");
  const csp = buildCsp();

  const admin = adminOrigin();
  const onAdminHost = admin !== null && requestHost(request) === admin.host;

  if (pathname.startsWith("/api/")) {
    // Once the admin console has its own host, its API answers only there:
    // a session cookie from the main site can't reach it. (Nothing outside
    // app/admin calls /api/admin.)
    if (admin && !onAdminHost && isAdminApiPath(pathname)) {
      return withCsp(NextResponse.json({ error: "Not found" }, { status: 404 }), csp);
    }
    if (isPublicApiRoute(pathname)) {
      return withCsp(NextResponse.next(), csp);
    }

    // Maintenance mode: block non-admin API traffic with a clear 503. Admin
    // routes and /api/health stay reachable so it can be turned off and
    // monitored. Reads a 15s in-process cache over one Redis key — negligible
    // hot-path cost (lib/flags.ts). Admins bypass this block automatically.
    if (!pathname.startsWith("/api/admin/") && pathname !== "/api/health") {
      const { getMaintenanceModeCached } = await import("@/lib/flags");
      const maint = await getMaintenanceModeCached();
      if (maint.on) {
        let isAdmin = false;
        try {
          const { requireAdmin } = await import("@/lib/auth");
          const adminAuth = await requireAdmin(request);
          if (adminAuth) {
            isAdmin = true;
          }
        } catch {
          // Fail secure (non-admin) on database/Redis query error
        }

        if (!isAdmin) {
          return withCsp(NextResponse.json(
            { error: maint.message || "Clipiro is briefly down for maintenance — back shortly.", maintenance: true },
            { status: 503, headers: { "Retry-After": "300" } },
          ), csp);
        }
      }
    }

    const auth = getOptimisticAuth(request, { bearer: true });
    if (!auth) {
      return withCsp(NextResponse.json({ error: "Unauthorized" }, { status: 401 }), csp);
    }

    // Per-feature maintenance (admin Ops → Maintenance): a call that would
    // start new work for a switched-off feature gets the 503 before its route
    // runs, so nothing is charged. Reads stay open; admins pass. The store is
    // only loaded when the path belongs to a feature.
    const feature = featureForApiCall(pathname, request.method);
    if (feature) {
      const { featureMaintenanceGate } = await import("@/lib/feature-maintenance");
      const refused = await featureMaintenanceGate(request, feature.id);
      if (refused) return withCsp(refused, csp);
    }

    const group = GROUP_LIMITS.find((g) => pathname.startsWith(g.prefix));
    if (group) {
      const result = await rateLimit(`${group.name}:user:${auth.userId}`, group.limit, group.windowSec);
      if (!result.allowed) {
        return withCsp(NextResponse.json(
          { error: "Too many requests. Please try again later." },
          { status: 429, headers: { "Retry-After": String(group.windowSec) } },
        ), csp);
      }
    }

    return withCsp(NextResponse.next(), csp);
  }

  const auth = getOptimisticAuth(request);

  // Admin console on its own host (lib/admin-host.ts). The main site sends
  // /admin there; the admin host serves /admin plus the sign-in pages it
  // needs, and hands everything else back to the main site.
  if (admin && !onAdminHost && isAdminPagePath(pathname)) {
    return withCsp(NextResponse.redirect(new URL(pathname + request.nextUrl.search, admin), 308), csp);
  }
  if (onAdminHost && !isStaticFilePath(pathname)) {
    // "/" is the subdomain's front door; "/dashboard" is where /login sends
    // anyone who arrived without a ?next=.
    if (pathname === "/" || pathname === "/dashboard") {
      return withCsp(NextResponse.redirect(new URL("/admin", request.url)), csp);
    }
    if (isAdminPagePath(pathname) && !auth) {
      // The real /login, not the console's inline form: that one can't finish a 2FA sign-in.
      return withCsp(NextResponse.redirect(new URL(withNextParam("/login", pathname + request.nextUrl.search), request.url)), csp);
    }
    if (isAdminHostAuthPage(pathname) && auth) {
      return withCsp(NextResponse.redirect(new URL("/admin", request.url)), csp);
    }
    if (!isAdminPagePath(pathname) && !isAdminHostAuthPage(pathname)) {
      const mainSite = process.env.NEXT_PUBLIC_APP_URL || "https://clipiro.com";
      return withCsp(NextResponse.redirect(new URL(pathname + request.nextUrl.search, mainSite)), csp);
    }
  }

  const isProtectedPage = PROTECTED_PAGE_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`));
  if (isProtectedPage && !auth) {
    const originalDestination = pathname + request.nextUrl.search;
    // A bare tool path (no query string) is ambiguous browsing — send them to
    // that tool's public marketing page rather than a bare login form: they
    // clicked "AI Voiceover" wanting to know what it is, and the marketing
    // page answers that and then offers the sign-up. But a query string (e.g.
    // ?projectId=... on the editor) signals genuine intent to reach a specific
    // resource, not idle browsing — skip the marketing detour and preserve the
    // exact destination through /login?next= instead, since the tool page's
    // own sign-in CTA has no way to carry that state onward.
    const publicPage = request.nextUrl.search ? undefined : publicPathForAppPath(pathname);
    const target = publicPage ?? withNextParam("/login", originalDestination);
    return withCsp(NextResponse.redirect(new URL(target, request.url)), csp);
  }

  // A feature in maintenance shows its maintenance state in place of the page
  // (same URL, inside the dashboard shell) to everyone but admins.
  const pageFeature = auth && isProtectedPage ? featureForPagePath(pathname) : undefined;
  if (pageFeature) {
    const { shouldShowFeatureMaintenance } = await import("@/lib/feature-maintenance");
    if (await shouldShowFeatureMaintenance(request, pageFeature.id)) {
      const target = new URL(`${MAINTENANCE_PAGE}?feature=${encodeURIComponent(pageFeature.id)}`, request.url);
      const headers = new Headers(request.headers);
      headers.set("x-nonce", nonce);
      return withCsp(NextResponse.rewrite(target, { request: { headers } }), csp);
    }
  }

  const isSignedOutOnlyPage = SIGNED_OUT_ONLY_PATHS.includes(pathname);
  if (isSignedOutOnlyPage && auth) {
    // Marketing pages link into the app through /register?next=<app path>
    // (signupHref): a signed-in visitor goes straight to that path.
    const next = pathname === "/" ? null : getSafeNextPath(request.nextUrl.searchParams.get("next"));
    return withCsp(NextResponse.redirect(new URL(next ?? "/dashboard", request.url)), csp);
  }

  // The homepage as Markdown for an agent that asks for it (app/index.md).
  // The HTML version can't carry `Vary: Accept`: Next overwrites Vary on every
  // page. If the CDN is ever set to cache "/", it must key on Accept.
  if (pathname === "/" && (request.method === "GET" || request.method === "HEAD") && prefersMarkdown(request.headers.get("accept"))) {
    return withCsp(NextResponse.rewrite(new URL("/index.md", request.url)), csp);
  }

  // Page responses additionally get a nonce threaded through as a request
  // header. Nothing reads it yet and the policy doesn't list it (lib/csp.ts
  // says why); it's there for a future nonce-based policy.
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  const response = withCsp(NextResponse.next({ request: { headers: requestHeaders } }), csp);
  const params = new URL(request.url).searchParams;
  const ref = params.get("ref");

  // Set affiliate cookie on first click only (don't overwrite existing
  // attribution), unless the visitor explicitly opted out of marketing
  // cookies on /cookies (app/cookies/CookiePreferences.tsx). Absence of the
  // consent cookie — everyone who never visits that page — defaults to
  // allowed, matching today's behavior for the overwhelming majority.
  const marketingConsent = request.cookies.get("cookie_consent_marketing")?.value;
  if (ref && marketingConsent !== "denied" && !request.cookies.get("affiliate_ref")) {
    response.cookies.set("affiliate_ref", ref, {
      maxAge: 30 * 24 * 60 * 60, // 30 days
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      httpOnly: true,
      path: "/",
    });
  }

  // Campaign attribution, on exactly the same terms as affiliate_ref above:
  // first touch wins, 30 days, httpOnly, and skipped entirely when marketing
  // consent is denied.
  //
  // One cookie holding all three values rather than three separate cookies —
  // three can expire or be cleared independently and leave a half-attributed
  // signup, whereas one is atomic. Consumed and cleared at registration; see
  // lib/marketing-attribution.ts.
  if (marketingConsent !== "denied" && !request.cookies.get(ATTRIBUTION_COOKIE)) {
    const attribution = attributionFromParams(params);
    if (attribution) {
      response.cookies.set(ATTRIBUTION_COOKIE, attribution, {
        maxAge: 30 * 24 * 60 * 60, // 30 days
        sameSite: "lax",
        secure: process.env.NODE_ENV === "production",
        httpOnly: true,
        path: "/",
      });
    }
  }

  // First touch for every visitor, UTM or not (lib/marketing-attribution.ts):
  // referring host + landing path. Signed-out page views only — an API call or
  // a signed-in user's navigation says nothing about where a signup came from.
  if (
    marketingConsent !== "denied" &&
    !auth &&
    request.method === "GET" &&
    !pathname.startsWith("/api/") &&
    !isAssetPath(pathname) &&
    !request.cookies.get(FIRST_TOUCH_COOKIE)
  ) {
    response.cookies.set(
      FIRST_TOUCH_COOKIE,
      buildFirstTouchCookie(request.headers.get("referer"), [request.nextUrl.hostname, publicHost()], pathname),
      {
        maxAge: 30 * 24 * 60 * 60, // 30 days
        sameSite: "lax",
        secure: process.env.NODE_ENV === "production",
        httpOnly: true,
        path: "/",
      },
    );
  }

  // The admin host's sign-in pages are copies of the main site's; keep them out of search.
  if (onAdminHost) response.headers.set("X-Robots-Tag", "noindex, nofollow");

  return response;
}

// The tool upload routes are kept OUT of the proxy. For any request the proxy
// sees, Next tees the body into two in-memory copies (one for the proxy, one
// for the route) as fast as the socket delivers it, up to
// proxyClientMaxBodySize (500 MB) — before the route can look at its size.
// This proxy never reads a body, so each upload sat in RAM, possibly twice,
// even when the route was about to reject it. What the proxy gave these routes
// is replicated where they read the body (readUploadForm in
// lib/upload-policy.ts: maintenance gate, then a size check before buffering);
// each route does its own real auth. A new upload route must call
// readUploadForm AND be listed here — lib/upload-policy.proxy.test.ts checks.
// /api/upload (the Asset Library) is excluded the same way, through
// readMultipartWithin; `(?![a-z0-9/_-])` keeps the match to that exact path,
// so /api/upload-policy and the small JSON /api/upload/multipart/* routes
// still run through the proxy.
// The matcher has to be a literal: Next reads it statically.
export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|api/upload(?![a-z0-9/_-])|api/tools/audio-balancer|api/tools/mp3-converter|api/tools/video-compressor|api/tools/background-remover|api/tools/face-swap|api/tools/subtitle-remover|api/tools/voice-changer|api/tools/vocal-remover|api/tools/enhance-speech|api/tools/cut-and-crop).*)",
  ],
};
