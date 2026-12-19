"use client";

// The actual chrome for /dashboard/*: the full-height ToolsSidebar (grouped
// nav + plan card) with DashboardHeader beside it, wrapping every page's own
// content. Split out from
// app/dashboard/layout.tsx (now a Server Component, so it can resolve the
// i18n locale/messages server-side) since usePathname() needs a Client
// Component boundary.
//
// Three route families opt out entirely and render bare (no header/sidebar):
// /dashboard/editor and /dashboard/captions (deliberately full-screen, each
// with its own top bar) and /dashboard/admin (a separate internal admin
// surface, not part of the end-user dashboard chrome).

import { usePathname } from "next/navigation";
import DashboardHeader from "@/app/components/DashboardHeader";
import { AppTopBar } from "@/app/components/AppTopBar";
import DashboardOfferStrip from "@/app/components/campaign/DashboardOfferStrip";
import ToolsSidebar from "@/app/components/ToolsSidebar";
import { CreditModalProvider } from "@/app/components/billing/CreditModalContext";
import { BillingOverlayProvider, useBillingOverlay } from "@/app/components/billing/BillingOverlayContext";
import { ReviewPromptProvider } from "@/app/components/reviews/ReviewPromptProvider";
import { SettingsOverlayProvider, useSettingsOverlay } from "@/app/components/settings/SettingsOverlayContext";
import { AssistantProvider } from "@/app/components/assistant/AssistantContext";
import { SkipLink } from "@/app/components/ui/SkipLink";
import { NewUserReplay } from "@/app/components/analytics/NewUserReplay";

const CHROMELESS_PREFIXES = ["/dashboard/editor", "/dashboard/admin", "/dashboard/captions"];

// Mirrors ToolsSidebar.tsx's NAV/BOTTOM_NAV ids — longest-prefix match first
// so e.g. "/dashboard/create/auto-clip" resolves to "create", not falling
// through to the "/dashboard" catch-all.
const ROUTE_ACTIVE: { prefix: string; id: string }[] = [
  { prefix: "/dashboard/assistant", id: "assistant" },
  { prefix: "/dashboard/assets", id: "assets" },
  { prefix: "/dashboard/social-tracker", id: "social" },
  { prefix: "/dashboard/referral", id: "earn" },
  { prefix: "/dashboard/create/auto-clip", id: "autoclip" },
  { prefix: "/dashboard/tools", id: "create" },
  { prefix: "/dashboard/create", id: "create" },
  { prefix: "/dashboard/cut-and-crop", id: "create" },
  { prefix: "/dashboard/projects", id: "projects" },
  { prefix: "/dashboard/clips", id: "projects" },
  { prefix: "/dashboard/profile", id: "settings" },
];

function activeIdFor(pathname: string): string {
  if (pathname === "/dashboard") return "home";
  const match = ROUTE_ACTIVE.find((r) => pathname.startsWith(r.prefix));
  return match?.id ?? "home";
}

// Billing and Settings have no routes of their own any more, so the sidebar's
// active state can't come from the pathname for them — it comes from whether
// their overlay is showing. This has to be a child of both providers to read that.
function ShellChrome({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { isBillingOpen } = useBillingOverlay();
  const { isSettingsOpen } = useSettingsOverlay();

  return (
    // h-[100dvh], not h-screen: 100vh is the address-bar-RETRACTED height on
    // mobile, so the shell sits 50-120px taller than what is actually visible
    // and the document picks up a second scrollbar underneath this one. dvh
    // tracks the real viewport.
    // Sidebar runs the full height; the header sits beside it, over the page.
    <div className="flex h-[100dvh] overflow-hidden bg-surface text-ink">
      <SkipLink />
      <ToolsSidebar active={isBillingOpen ? "billing" : isSettingsOpen ? "settings" : activeIdFor(pathname)} />
      <div className="flex flex-1 min-w-0 flex-col overflow-hidden">
        {/* Below xl: the header (menu drawer, logo, credits, account).
            From xl up: a slim top bar — search plus the status cluster — on
            every page but Home, which renders its own (HomeTopBar). */}
        {/* Diwali 2026 offer strip — nothing outside 8–15 Nov. */}
        <DashboardOfferStrip />
        <DashboardHeader />
        {pathname !== "/dashboard" && <AppTopBar />}
        {/*
          `relative` is not cosmetic — it makes this pane the containing block
          for the absolutely-positioned boxes inside it, and `sr-only` is
          exactly that (position:absolute, 1×1, clipped). Without it, a 1px
          screen-reader box resolves against the DOCUMENT at its static offset,
          so one sitting 1,300px down a scrolled pane drags the document out to
          1,300px tall. Measured in production: 386px of phantom document
          scroll from twelve of them, on top of this pane's own scrolling.
          One declaration fixes every sr-only on every dashboard page.

          overscroll-contain then stops a scroll that reaches the end of this
          pane from chaining out to whatever is behind it.
        */}
        <main id="main" tabIndex={-1} className="relative flex-1 overflow-y-auto overscroll-contain bg-surface outline-none">{children}</main>
      </div>
    </div>
  );
}

export default function DashboardShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();

  // CreditModalProvider and ReviewPromptProvider wrap both branches so the
  // chromeless editor gets the shared insufficient-credits (402) modal and
  // the review-prompt system too — the editor's own export-success trigger
  // lives inside this chromeless subtree.
  // Order is load-bearing. Each provider renders its overlay as a *sibling* of
  // children, so an overlay can only use contexts from providers above it:
  //   ReviewPrompt  — needs only useAuth, from the root layout
  //   BillingOverlay — its panel calls useReviewPromptTrigger, so it sits inside
  //   CreditModal   — its 402 modal links into billing, so it sits inside that
  //   SettingsOverlay — its Billing item opens billing, so it sits inside that too
  //   Assistant — its links open any of the above, so it sits innermost. In
  //     the editor too, opened from its command bar (PRD S9-1); not in admin
  //     or Caption Studio
  if (CHROMELESS_PREFIXES.some((p) => pathname.startsWith(p))) {
    const inEditor = pathname.startsWith("/dashboard/editor");
    return (
      <ReviewPromptProvider>
        <BillingOverlayProvider>
          <CreditModalProvider>
            <SettingsOverlayProvider>{inEditor ? <AssistantProvider>{children}</AssistantProvider> : children}</SettingsOverlayProvider>
          </CreditModalProvider>
        </BillingOverlayProvider>
      </ReviewPromptProvider>
    );
  }

  return (
    <ReviewPromptProvider>
      <BillingOverlayProvider>
        <CreditModalProvider>
          <SettingsOverlayProvider>
            <AssistantProvider>
              <NewUserReplay />
              <ShellChrome>{children}</ShellChrome>
            </AssistantProvider>
          </SettingsOverlayProvider>
        </CreditModalProvider>
      </BillingOverlayProvider>
    </ReviewPromptProvider>
  );
}
