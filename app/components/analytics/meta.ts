import { marketingDeniedIn, metaPixelId, type MetaEventName } from "@/lib/meta-pixel";

type Fbq = ((...args: unknown[]) => void) & {
  callMethod?: (...args: unknown[]) => void;
  queue: unknown[][];
  push: Fbq;
  loaded: boolean;
  version: string;
};

declare global {
  interface Window {
    fbq?: Fbq;
    _fbq?: Fbq;
  }
}

/**
 * Meta's base-code stub, as plain code instead of an inline <script>: calls
 * made before fbevents.js arrives are queued and replayed by it. Created only
 * once the visitor's consent has been checked (MetaPixel.tsx), so on a page
 * where the Pixel is off `window.fbq` never exists and trackMeta is a no-op.
 */
export function installFbq(pixelId: string): void {
  if (window.fbq) return;
  const fbq = function (...args: unknown[]) {
    if (fbq.callMethod) fbq.callMethod(...args);
    else fbq.queue.push(args);
  } as Fbq;
  fbq.push = fbq;
  fbq.loaded = true;
  fbq.version = "2.0";
  fbq.queue = [];
  window.fbq = fbq;
  window._fbq ??= fbq;
  fbq("init", pixelId);
}

/**
 * Fire a standard Meta event from the browser. Never throws, never blocks.
 * `eventId` must match the id the server sends through the Conversions API
 * for the same event, so Meta counts it once.
 */
export function trackMeta(name: MetaEventName, params?: Record<string, unknown>, eventId?: string): void {
  if (typeof window === "undefined" || !window.fbq || !metaPixelId()) return;
  // Consent can be withdrawn on /cookies after the Pixel loaded; honour it
  // without waiting for a reload.
  if (marketingDeniedIn(document.cookie)) return;
  try {
    window.fbq("track", name, params ?? {}, eventId ? { eventID: eventId } : undefined);
  } catch {
    /* best-effort */
  }
}
