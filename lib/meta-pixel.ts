// Meta (Facebook/Instagram) Pixel — the client-safe half. Server-side
// Conversions API sends live in lib/meta-capi.ts.
//
// Off unless NEXT_PUBLIC_META_PIXEL_ID is set (inlined at build time, so
// rebuild after setting it). Consent follows the site's existing marketing
// switch on /cookies: absence of `cookie_consent_marketing` means allowed,
// only an explicit "denied" opts out — the same rule proxy.ts, track.ts and
// CookiePreferences.tsx already apply.
//
// Every conversion is sent from BOTH sides with one shared event id: the
// browser Pixel (fbq) and the server (Conversions API). Meta keeps one copy
// per (event name, event id), so a sale is counted once while ad blockers
// and Safari's tracking limits no longer hide it.
//   CompleteRegistration — id minted by the signup route, handed to the
//     browser in the META_PENDING_EVENT_COOKIE cookie (signup ends in a
//     redirect for Google sign-in, so there's no client callback to use).
//   Purchase / StartTrial — id is the Razorpay payment id, known to both the
//     checkout handler and the verify routes.

export const MARKETING_CONSENT_COOKIE = "cookie_consent_marketing";

/** Short-lived, script-readable cookie: "<EventName>.<eventId>". */
export const META_PENDING_EVENT_COOKIE = "meta_evt";

export type MetaEventName = "PageView" | "CompleteRegistration" | "InitiateCheckout" | "Purchase" | "StartTrial";

/** The events a signup route may hand to the browser through the cookie. */
const PENDING_EVENTS = new Set<MetaEventName>(["CompleteRegistration"]);

export function metaPixelId(): string | null {
  // Literal property access so Next inlines it into client bundles.
  const id = process.env.NEXT_PUBLIC_META_PIXEL_ID?.trim();
  return id && /^\d{5,20}$/.test(id) ? id : null;
}

/** True when a cookie header / document.cookie string carries an explicit opt-out. */
export function marketingDeniedIn(cookieString: string | null | undefined): boolean {
  if (!cookieString) return false;
  return cookieString.split(/;\s*/).includes(`${MARKETING_CONSENT_COOKIE}=denied`);
}

/** Paths the Pixel never loads on: the admin console and the auth handshake. */
export function metaPixelExcludedPath(pathname: string): boolean {
  return pathname === "/admin" || pathname.startsWith("/admin/") || pathname.startsWith("/api/");
}

export function encodePendingEvent(name: MetaEventName, eventId: string): string {
  return `${name}.${eventId}`;
}

export function parsePendingEvent(raw: string | null | undefined): { name: MetaEventName; eventId: string } | null {
  if (!raw) return null;
  const dot = raw.indexOf(".");
  if (dot <= 0) return null;
  const name = raw.slice(0, dot) as MetaEventName;
  const eventId = raw.slice(dot + 1);
  if (!PENDING_EVENTS.has(name) || !/^[A-Za-z0-9_-]{8,64}$/.test(eventId)) return null;
  return { name, eventId };
}

/** Razorpay amounts are in minor units; Meta wants the major-unit value. */
export function minorToMajor(minor: number): number {
  return Math.round(minor) / 100;
}
