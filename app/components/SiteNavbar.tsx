"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useAuth } from "@/app/components/AuthContext";
import { ChevronDownIcon } from "@/app/components/landing/icons";
import ClipiroLogo from "@/app/components/ClipiroLogo";
import { SaleLogo } from "@/app/components/sale/SaleLogo";
import { useSaleSeason } from "@/app/components/sale/useSaleSeason";
import SiteLaunchTicker, { SITE_TICKER_HEIGHT, useSiteTicker } from "@/app/components/campaign/SiteLaunchTicker";
import { HolidayGarland } from "@/app/components/campaign/HolidayDecor";
import {
  FREE_FEATURES, VIDEO_TOOLS, AI_TOOLS, RESOURCES, toNavLink, toolPath,
  type FeatureLink, type NavLink as NavItem, type ToolIcon as ToolIconName,
} from "@/app/components/featureLinks";
import { ToolIcon } from "@/app/components/toolIcons";

/** The tool's glyph on a small tile, ahead of its name in the Features menus. */
function ToolTile({ name, size = "md" }: { name: ToolIconName; size?: "sm" | "md" }) {
  return (
    <span
      aria-hidden="true"
      className={`flex shrink-0 items-center justify-center rounded-lg bg-surface-2 text-fg ring-1 ring-line transition-colors group-hover:bg-surface-3 group-hover:text-brand-deep ${size === "sm" ? "h-8 w-8" : "h-9 w-9"}`}
    >
      <ToolIcon name={name} className={size === "sm" ? "h-4 w-4" : "h-[18px] w-[18px]"} />
    </span>
  );
}

// Renders a dropdown row (an optional icon tile, then title + description),
// handling internal vs external links.
function DropdownItem({ item, icon, onNavigate }: { item: NavItem; icon?: ToolIconName; onNavigate: () => void }) {
  const className =
    "flex items-start gap-3 rounded-xl px-3 py-2.5 transition-colors hover:bg-surface-2 group";
  const content = (
    <>
      {icon && <ToolTile name={icon} />}
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="text-sm font-semibold text-fg group-hover:text-brand-deep transition-colors">{item.title}</span>
        <span className="text-xs leading-snug text-fg-muted">{item.desc}</span>
      </span>
    </>
  );
  if (item.external) {
    return (
      <a href={item.href} target="_blank" rel="noopener noreferrer" onClick={onNavigate} className={className}>
        {content}
      </a>
    );
  }
  return (
    <Link href={item.href} onClick={onNavigate} className={className}>
      {content}
    </Link>
  );
}

// Generic dropdown shell. Opens on hover (and click, for touch) and closes when
// the cursor leaves the trigger+panel, with a small delay so crossing the gap
// between them doesn't flicker it shut. `align` controls anchoring: "center"
// (default, narrow menu sits under its trigger) or "screen" (wide mega-menu is
// centred on the viewport via fixed positioning, just below the 64px header).
function NavDropdown({
  label,
  children,
  width,
  align = "center",
}: {
  label: string;
  children: React.ReactNode;
  width: number;
  align?: "center" | "screen";
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const cancelClose = () => {
    if (closeTimer.current) {
      clearTimeout(closeTimer.current);
      closeTimer.current = null;
    }
  };
  const scheduleClose = () => {
    cancelClose();
    closeTimer.current = setTimeout(() => setOpen(false), 140);
  };

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    if (open) document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [open]);

  // Clear any pending close timer on unmount.
  useEffect(() => cancelClose, []);

  const positionClass =
    align === "screen"
      ? "fixed top-[var(--site-nav-h,80px)] left-1/2 -translate-x-1/2"
      : "absolute top-full mt-3 left-1/2 -translate-x-1/2";

  return (
    <div
      className="relative"
      ref={ref}
      onMouseEnter={() => {
        cancelClose();
        setOpen(true);
      }}
      onMouseLeave={scheduleClose}
    >
      <button
        onClick={() => setOpen((p) => !p)}
        className="flex items-center gap-1 text-base font-semibold text-fg hover:text-fg transition-colors"
      >
        {label}
        <ChevronDownIcon className={`w-4 h-4 transition-transform duration-150 ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div
          className={`${positionClass} rounded-2xl border border-line bg-panel shadow-xl z-50`}
          style={{ width, maxWidth: "calc(100vw - 1.5rem)" }}
        >
          <div onClick={() => setOpen(false)}>{children}</div>
        </div>
      )}
    </div>
  );
}

// Shared marketing/public navbar. Used by the home, pricing, billing, about,
// blog, and legal pages. `solid` forces the white background regardless of
// scroll position — use on pages that don't sit over a hero.
export default function SiteNavbar({ solid = false }: { solid?: boolean }) {
  const saleSeason = useSaleSeason();
  const [menuOpen, setMenuOpen] = useState(false);
  const [mobileSection, setMobileSection] = useState<string | null>(null);
  const [scrolled, setScrolled] = useState(false);
  const { user, openAuthModal } = useAuth();
  const ticker = useSiteTicker();

  useEffect(() => {
    if (solid) return;
    const onScroll = () => setScrolled(window.scrollY > 10);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [solid]);

  // Navbar background: a translucent gradient of the page colour that fades to
  // transparent toward the bottom, with the backdrop-blur masked to fade out
  // too. The bar dissolves into the page — no border, no shadow, no hard line.
  // It cross-fades in on scroll (and is always shown on `solid` pages).
  //
  // `color-mix` against --bg rather than a literal rgba, so the same gradient
  // is a white veil on the light theme and a near-black one under the emerald
  // theme. A hard bottom border was considered and left out: the mask fades
  // this edge deliberately, and a 1px line across it would undo that.
  const showBar = solid || scrolled;
  const barStyle: React.CSSProperties = {
    background:
      "linear-gradient(to bottom, color-mix(in srgb, var(--bg) 88%, transparent) 0%, color-mix(in srgb, var(--bg) 72%, transparent) 70%, color-mix(in srgb, var(--bg) 40%, transparent) 95%, transparent 100%)",
    backdropFilter: "blur(12px)",
    WebkitBackdropFilter: "blur(12px)",
    maskImage: "linear-gradient(to bottom, black 0%, black 90%, transparent 100%)",
    WebkitMaskImage: "linear-gradient(to bottom, black 0%, black 90%, transparent 100%)",
  };
  const closeMobile = () => setMenuOpen(false);

  // Lock background scroll while the mobile drawer is open — without this,
  // a touch/wheel scroll that reaches the top or bottom of the drawer's own
  // overflow-y-auto chains through to the page behind it (the drawer is
  // `fixed`, so it visually stays put, but the page underneath silently
  // scrolls and you land at a random position once you close the menu).
  // Same technique as app/components/ui/Modal.tsx.
  useEffect(() => {
    if (!menuOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [menuOpen]);

  return (
    <header
      className="sticky top-0 z-50 font-sans"
      // The fixed mega-menu and mobile menu sit just below the header; the
      // Diwali launch ticker (until 15 Nov 2026) makes it taller.
      style={{ "--site-nav-h": `${80 + (ticker.visible ? SITE_TICKER_HEIGHT : 0)}px` } as React.CSSProperties}
    >
      <div
        className={`absolute inset-0 transition-opacity duration-300 ${showBar ? "opacity-100" : "opacity-0"}`}
        style={barStyle}
      />
      {ticker.visible && (
        <div className="relative">
          <SiteLaunchTicker onDismiss={ticker.dismiss} />
        </div>
      )}
      <div className="w-full relative px-4 sm:px-6 pt-3">
        <div className="flex items-center justify-between h-16">

          {/* Logo */}
          <Link href="/" className="flex items-center" aria-label="Clipiro home">
            {saleSeason ? <SaleLogo season={saleSeason} height={52} /> : <ClipiroLogo className="h-13" />}
          </Link>

          {/* Desktop nav */}
          <nav className="hidden md:flex items-center gap-8">
            {/* Features mega-menu — full product surface, grouped. AI Tools has
                the most entries, so it spans two sub-columns to keep every
                column roughly the same height (no lopsided gap). */}
            <NavDropdown label="Features" width={1060} align="screen">
              <div className="grid grid-cols-4 gap-0 p-3">
                <div className="p-2">
                  <p className="px-3 mb-1 text-[11px] font-bold uppercase tracking-widest text-brand-deep">Video Tools</p>
                  <div className="space-y-0.5">
                    {VIDEO_TOOLS.map((item) => (
                      <DropdownItem key={item.title} item={toNavLink(item)} icon={item.icon} onNavigate={() => { }} />
                    ))}
                  </div>
                </div>
                <div className="col-span-2 p-2 border-l border-line">
                  <p className="px-3 mb-1 text-[11px] font-bold uppercase tracking-widest text-brand-deep">AI Tools</p>
                  <div className="grid grid-cols-2 gap-x-1">
                    <div className="space-y-0.5">
                      {AI_TOOLS.slice(0, Math.ceil(AI_TOOLS.length / 2)).map((item) => (
                        <DropdownItem key={item.title} item={toNavLink(item)} icon={item.icon} onNavigate={() => { }} />
                      ))}
                    </div>
                    <div className="space-y-0.5">
                      {AI_TOOLS.slice(Math.ceil(AI_TOOLS.length / 2)).map((item) => (
                        <DropdownItem key={item.title} item={toNavLink(item)} icon={item.icon} onNavigate={() => { }} />
                      ))}
                    </div>
                  </div>
                </div>
                <div className="rounded-2xl bg-gradient-to-b from-brand/[0.04] to-transparent p-2 border-l border-line">
                  <p className="px-3 mb-1 text-[11px] font-bold uppercase tracking-widest text-fg-subtle">Free Tools</p>
                  <div className="space-y-0.5">
                    {FREE_FEATURES.map((item) => (
                      <DropdownItem key={item.title} item={toNavLink(item)} icon={item.icon} onNavigate={() => { }} />
                    ))}
                  </div>
                </div>
              </div>
            </NavDropdown>

            {/* Resources dropdown */}
            <NavDropdown label="Resources" width={340}>
              <div className="p-3 space-y-0.5">
                {RESOURCES.map((item) => (
                  <DropdownItem key={item.title} item={item} onNavigate={() => { }} />
                ))}
              </div>
            </NavDropdown>

            <Link href="/pricing" className="text-base font-semibold text-fg hover:text-fg transition-colors">Pricing</Link>
            <Link href="/blog" className="text-base font-semibold text-fg hover:text-fg transition-colors">Blog</Link>
            <Link href="/about" className="text-base font-semibold text-fg hover:text-fg transition-colors">About</Link>
          </nav>

          {/* CTA */}
          <div className="hidden md:flex items-center gap-2">
            {user ? (
              <Link
                href="/dashboard"
                className="flex items-center gap-1.5 bg-brand text-on-primary hover:bg-brand-dark text-base font-bold px-5 py-2.5 rounded-full transition-transform duration-200 hover:scale-[1.02]"
              >
                Dashboard
              </Link>
            ) : (
              <>
                <button
                  onClick={() => openAuthModal("login")}
                  className="text-base font-semibold text-fg hover:text-fg px-4 py-2.5 rounded-full transition-colors cursor-pointer"
                >
                  Sign In
                </button>
                <button
                  onClick={() => openAuthModal("register")}
                  className="flex items-center gap-1.5 bg-brand text-on-primary hover:bg-brand-dark text-base font-bold px-5 py-2.5 rounded-full transition-transform duration-200 hover:scale-[1.02] cursor-pointer"
                >
                  Start Free
                </button>
              </>
            )}
          </div>

          {/* Mobile hamburger */}
          <button className="md:hidden p-2 rounded-md text-fg-muted hover:text-fg" onClick={() => setMenuOpen(!menuOpen)} aria-label="Toggle menu">
            <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              {menuOpen
                ? <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                : <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" />}
            </svg>
          </button>
        </div>
      </div>

      {/* Mobile menu — fixed and independently scrollable, mirroring
          DashboardHeader.tsx's mobile drawer. Previously this was an
          in-flow block inside the `sticky top-0` header, so expanding
          Features (15+ items) made the header itself ~1500px tall while
          the viewport was ~800px: the sticky top stayed pinned at 0, the
          box had no overflow-y-auto of its own, and page scroll only moved
          content behind the stuck header — most of the menu (and all of
          Resources/Pricing/Blog/About/Sign-in below it) was unreachable,
          and any scrolling while it was open just scrolled the background
          page instead, landing you at a random scroll position once closed. */}
      {menuOpen && (
        <div className="md:hidden fixed inset-x-0 top-[var(--site-nav-h,80px)] z-50 max-h-[calc(100vh-var(--site-nav-h,80px))] overflow-y-auto overscroll-contain border-t border-line bg-panel px-4 py-4 space-y-1">
          {/* Features */}
          <button onClick={() => setMobileSection(mobileSection === "features" ? null : "features")} className="flex items-center justify-between w-full text-sm font-semibold text-fg py-2">
            Features
            <ChevronDownIcon className={`w-4 h-4 transition-transform ${mobileSection === "features" ? "rotate-180" : ""}`} />
          </button>
          {mobileSection === "features" && (
            <div className="pl-3 pb-1">
              {([["Video Tools", VIDEO_TOOLS], ["AI Tools", AI_TOOLS], ["Free Tools", FREE_FEATURES]] as const).map(([group, items]) => (
                <div key={group}>
                  <p className="text-[10px] font-bold uppercase tracking-widest text-brand-deep mt-2 mb-1">{group}</p>
                  {items.map((item: FeatureLink) => (
                    <Link key={item.title} href={toolPath(item)} onClick={closeMobile} className="group flex items-start gap-3 py-1.5">
                      <ToolTile name={item.icon} size="sm" />
                      <span className="min-w-0">
                        <span className="block text-sm font-medium text-fg group-hover:text-brand-deep">{item.title}</span>
                        <span className="block text-xs text-fg-subtle">{item.desc}</span>
                      </span>
                    </Link>
                  ))}
                </div>
              ))}
            </div>
          )}

          {/* Resources */}
          <button onClick={() => setMobileSection(mobileSection === "resources" ? null : "resources")} className="flex items-center justify-between w-full text-sm font-semibold text-fg py-2">
            Resources
            <ChevronDownIcon className={`w-4 h-4 transition-transform ${mobileSection === "resources" ? "rotate-180" : ""}`} />
          </button>
          {mobileSection === "resources" && (
            <div className="pl-3 pb-1">
              {RESOURCES.map((item) =>
                item.external ? (
                  <a key={item.title} href={item.href} target="_blank" rel="noopener noreferrer" onClick={closeMobile} className="block py-1.5">
                    <span className="block text-sm font-medium text-fg hover:text-brand-deep">{item.title}</span>
                    <span className="block text-xs text-fg-subtle">{item.desc}</span>
                  </a>
                ) : (
                  <Link key={item.title} href={item.href} onClick={closeMobile} className="block py-1.5">
                    <span className="block text-sm font-medium text-fg hover:text-brand-deep">{item.title}</span>
                    <span className="block text-xs text-fg-subtle">{item.desc}</span>
                  </Link>
                ),
              )}
            </div>
          )}

          <Link href="/pricing" className="block text-sm font-semibold text-fg hover:text-brand-deep py-2" onClick={closeMobile}>Pricing</Link>
          <Link href="/blog" className="block text-sm font-semibold text-fg hover:text-brand-deep py-2" onClick={closeMobile}>Blog</Link>
          <Link href="/about" className="block text-sm font-semibold text-fg hover:text-brand-deep py-2" onClick={closeMobile}>About</Link>

          <div className="pt-2 border-t border-line mt-1 space-y-2">
            {user ? (
              <Link href="/dashboard" onClick={closeMobile} className="w-full flex items-center justify-center gap-1.5 bg-brand text-on-primary hover:bg-brand-dark text-sm font-semibold px-4 py-2.5 rounded-full">
                Dashboard
              </Link>
            ) : (
              <>
                <button onClick={() => { closeMobile(); openAuthModal("login"); }} className="w-full text-sm font-semibold text-fg border border-line px-4 py-2.5 rounded-full">Sign In</button>
                <button onClick={() => { closeMobile(); openAuthModal("register"); }} className="w-full flex items-center justify-center gap-1.5 bg-brand text-on-primary hover:bg-brand-dark text-sm font-semibold px-4 py-2.5 rounded-full">
                  Start Free
                </button>
              </>
            )}
          </div>
        </div>
      )}
      {/* Christmas lights / New Year bunting hung under the nav during the sales. */}
      <HolidayGarland />
    </header>
  );
}
