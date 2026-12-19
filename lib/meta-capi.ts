// Meta Conversions API — the server-side half of the Pixel (lib/meta-pixel.ts
// explains the browser + server pairing and the shared event ids).
//
// Sent only from requests the visitor's own browser makes (the signup routes
// and the two billing verify routes), never from the Razorpay webhook: those
// requests carry the consent cookie, Meta's _fbp/_fbc cookies, the IP and the
// user agent, which is what lets Meta match the event to an ad click. A
// webhook has none of them, and no way to know whether the buyer opted out.
//
// Never throws and never delays the response it rides on: callers `void` it.

import crypto from "crypto";
import type { NextRequest, NextResponse } from "next/server";
import { logger } from "./logger";
import { getClientIp } from "./rate-limit";
import {
  META_PENDING_EVENT_COOKIE,
  MARKETING_CONSENT_COOKIE,
  encodePendingEvent,
  metaPixelId,
  type MetaEventName,
} from "./meta-pixel";

/** Graph API version for /events. Kept in step with lib/social/meta.ts's v22.0 era. */
const GRAPH_VERSION = "v22.0";
const TIMEOUT_MS = 4000;

type CookieReader = { cookies: { get(name: string): { value: string } | undefined } };

export interface MetaServerEvent {
  eventName: MetaEventName;
  /** Same id the browser Pixel fires with, so Meta keeps one copy. */
  eventId: string;
  user: { id: string; email?: string | null };
  /** Major units (₹499, not 49900). */
  value?: number;
  currency?: string;
  /** The page the conversion belongs to. */
  sourceUrl?: string;
}

const sha256 = (s: string) => crypto.createHash("sha256").update(s).digest("hex");

export function marketingDenied(req: CookieReader): boolean {
  return req.cookies.get(MARKETING_CONSENT_COOKIE)?.value === "denied";
}

/** True when there is a Pixel to send to and a token to send with. */
export function metaCapiConfigured(): boolean {
  return metaPixelId() !== null && !!process.env.META_CAPI_ACCESS_TOKEN?.trim();
}

/** The request body Meta's /events endpoint takes. Exported for tests. */
export function buildCapiPayload(req: NextRequest, evt: MetaServerEvent, nowSec = Math.floor(Date.now() / 1000)) {
  const ip = getClientIp(req);
  const userData: Record<string, unknown> = {
    external_id: [sha256(evt.user.id)],
    client_user_agent: req.headers.get("user-agent") ?? undefined,
    client_ip_address: ip === "unknown" ? undefined : ip,
    fbp: req.cookies.get("_fbp")?.value,
    fbc: req.cookies.get("_fbc")?.value,
  };
  const email = evt.user.email?.trim().toLowerCase();
  if (email) userData.em = [sha256(email)];
  for (const k of Object.keys(userData)) if (userData[k] === undefined) delete userData[k];

  const customData: Record<string, unknown> = {};
  if (evt.value !== undefined) customData.value = evt.value;
  if (evt.currency) customData.currency = evt.currency;

  const testCode = process.env.META_CAPI_TEST_EVENT_CODE?.trim();
  return {
    data: [
      {
        event_name: evt.eventName,
        event_time: nowSec,
        event_id: evt.eventId,
        action_source: "website",
        ...(evt.sourceUrl ? { event_source_url: evt.sourceUrl } : {}),
        user_data: userData,
        ...(Object.keys(customData).length ? { custom_data: customData } : {}),
      },
    ],
    ...(testCode ? { test_event_code: testCode } : {}),
  };
}

/** Send one event through the Conversions API. Resolves either way. */
export async function sendMetaServerEvent(req: NextRequest, evt: MetaServerEvent): Promise<void> {
  if (!metaCapiConfigured() || marketingDenied(req)) return;
  const pixelId = metaPixelId()!;
  const token = process.env.META_CAPI_ACCESS_TOKEN!.trim();
  try {
    const res = await fetch(`https://graph.facebook.com/${GRAPH_VERSION}/${pixelId}/events`, {
      method: "POST",
      // Token in the body, not the URL, so it never lands in a proxy/access log.
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...buildCapiPayload(req, evt), access_token: token }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      logger.warn("meta-capi", `${evt.eventName} rejected (${res.status}): ${detail.slice(0, 300)}`);
    }
  } catch (e) {
    logger.warn("meta-capi", `${evt.eventName} send failed`, e);
  }
}

/**
 * A new account was created. Sends CompleteRegistration server-side and hands
 * the same event id to the browser in a short-lived cookie, which MetaPixel
 * replays on the next page load (Google sign-in ends in a redirect, so there
 * is no client callback to fire from). Never throws.
 */
export function markMetaSignup(req: NextRequest, res: NextResponse, user: { id: string; email?: string | null }): void {
  if (!metaPixelId() || marketingDenied(req)) return;
  try {
    const eventId = crypto.randomUUID().replace(/-/g, "");
    res.cookies.set(META_PENDING_EVENT_COOKIE, encodePendingEvent("CompleteRegistration", eventId), {
      path: "/",
      maxAge: 600,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      httpOnly: false, // read by MetaPixel.tsx
    });
    void sendMetaServerEvent(req, { eventName: "CompleteRegistration", eventId, user, sourceUrl: appPage(req, "/register") });
  } catch (e) {
    logger.warn("meta-capi", "markMetaSignup failed", e);
  }
}

/** Absolute URL on the app's own origin, for event_source_url. */
export function appPage(req: NextRequest, path: string): string {
  const base = process.env.NEXT_PUBLIC_APP_URL || req.nextUrl.origin;
  return new URL(path, base).toString();
}
