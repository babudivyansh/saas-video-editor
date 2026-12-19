"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import Script from "next/script";
import {
  META_PENDING_EVENT_COOKIE,
  marketingDeniedIn,
  metaPixelExcludedPath,
  metaPixelId,
  parsePendingEvent,
} from "@/lib/meta-pixel";
import { installFbq, trackMeta } from "./meta";

function readCookie(name: string): string | null {
  const match = document.cookie.match(new RegExp(`(?:^|; )${name}=([^;]*)`));
  return match ? decodeURIComponent(match[1]) : null;
}

/**
 * Loads the Meta Pixel and reports a PageView on every route change.
 *
 * Renders nothing until, on the client: NEXT_PUBLIC_META_PIXEL_ID is set, the
 * visitor hasn't switched Marketing off on /cookies, and the page isn't the
 * admin console. Also replays the CompleteRegistration a signup route left in
 * the `meta_evt` cookie (lib/meta-capi.ts → markMetaSignup), with the same
 * event id the server sent, so Meta keeps one copy.
 */
export default function MetaPixel() {
  const pathname = usePathname();
  const pixelId = metaPixelId();
  const [enabled, setEnabled] = useState(false);

  useEffect(() => {
    if (!pixelId) return;
    const pending = readCookie(META_PENDING_EVENT_COOKIE);
    // The cookie is single-use whatever happens next.
    if (pending !== null) document.cookie = `${META_PENDING_EVENT_COOKIE}=; path=/; max-age=0; samesite=lax`;

    const adminHost = window.location.hostname.startsWith("admin.");
    if (adminHost || metaPixelExcludedPath(pathname) || marketingDeniedIn(document.cookie)) return;

    installFbq(pixelId);
    setEnabled(true);
    const evt = parsePendingEvent(pending);
    if (evt) trackMeta(evt.name, {}, evt.eventId);
    // Deliberately once per page load: route changes are handled below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pixelId]);

  useEffect(() => {
    if (!enabled || metaPixelExcludedPath(pathname)) return;
    trackMeta("PageView");
  }, [enabled, pathname]);

  if (!enabled) return null;
  return <Script id="meta-pixel" src="https://connect.facebook.net/en_US/fbevents.js" strategy="afterInteractive" />;
}
