"use client";

import { useState } from "react";
import Link from "next/link";
import { useBillingOverlay, type BillingTab, type BillingView } from "@/app/components/billing/BillingOverlayContext";
import { useAssistant } from "./AssistantContext";

/**
 * A link out of the chat. Closes the overlay on the way, since the place it
 * opens is behind it. Billing is an overlay that only reads its address once,
 * so it's opened directly; Settings links are caught by SettingsOverlayProvider.
 * Help articles are outside the dashboard and open in a tab of their own.
 */
export function AssistantLink({ href, className, children }: { href: string; className?: string; children: React.ReactNode }) {
  const assistant = useAssistant();
  const { openBilling } = useBillingOverlay();
  if (href.startsWith("/api/social/connect/")) return <ConnectButton href={href} className={className}>{children}</ConnectButton>;
  if (href.startsWith("/help/")) {
    return <a href={href} target="_blank" rel="noopener" className={className}>{children}</a>;
  }
  const query = href.startsWith("/dashboard?") ? new URLSearchParams(href.split("?")[1]) : null;
  if (query?.get("billing") === "1") {
    return (
      <button
        type="button"
        className={className}
        onClick={() => {
          assistant?.close();
          openBilling({ tab: (query.get("tab") as BillingTab | null) ?? undefined, view: (query.get("view") as BillingView | null) ?? undefined });
        }}
      >
        {children}
      </button>
    );
  }
  return <Link href={href} onClick={() => assistant?.close()} className={className}>{children}</Link>;
}

/**
 * Signing in to YouTube, Instagram or Facebook: the same endpoint the Social
 * Tracker uses, which answers with the platform's own sign-in page. The
 * person signs in there and comes back to the chat.
 */
function ConnectButton({ href, className, children }: { href: string; className?: string; children: React.ReactNode }) {
  const [going, setGoing] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  return (
    <>
      <button
        type="button"
        disabled={going}
        aria-busy={going}
        className={className}
        onClick={async () => {
          setGoing(true);
          setFailed(null);
          try {
            const res = await fetch(href);
            const body = (await res.json().catch(() => null)) as { url?: string; error?: string } | null;
            if (res.ok && body?.url) return window.location.assign(body.url);
            setFailed(body?.error ?? "Couldn’t start. Try again.");
          } catch {
            setFailed("Couldn’t start. Try again.");
          }
          setGoing(false);
        }}
      >
        {children}
      </button>
      {failed && <p role="alert" className="px-4 pb-2 text-xs text-error">{failed}</p>}
    </>
  );
}
