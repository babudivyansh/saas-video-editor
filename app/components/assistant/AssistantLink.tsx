"use client";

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
