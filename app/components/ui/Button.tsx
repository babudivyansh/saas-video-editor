import Link from "next/link";

type ButtonVariant = "primary" | "secondary" | "ghost" | "inverse" | "danger" | "link";
type ButtonSize = "sm" | "md" | "lg";

interface ButtonProps {
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** Renders a next/link instead of a <button> when present. */
  href?: string;
  /** Trailing icon (e.g. chevron). */
  icon?: React.ReactNode;
  onClick?: () => void;
  disabled?: boolean;
  /**
   * In-flight state: shows a spinner, sets aria-busy and blocks clicks, so a
   * double-click can't submit twice. Callers used to hand-roll this (or skip it).
   */
  loading?: boolean;
  className?: string;
  children: React.ReactNode;
  /**
   * Native <button> type — omitted by default, which means the browser's own
   * default ("submit") applies exactly as before this prop existed. Pass
   * "button" for anything inside a <form> that must NOT trigger submission
   * (e.g. a Cancel action next to a submit button).
   */
  type?: "button" | "submit" | "reset";
  /** Forwarded to next/link when `href` is set. Omitted keeps Next's default. */
  prefetch?: boolean;
}

const VARIANT: Record<ButtonVariant, string> = {
  // `text-on-primary` rather than `text-white`: the emerald theme fills this
  // with lime, and white on lime is 1.6:1. The token is white on the light
  // theme and near-black on lime, so the fill and its text stay in step.
  primary: "grad-brand text-on-primary shadow-glow hover:shadow-glow-hover hover:brightness-105",
  secondary: "bg-panel border border-card-border text-ink hover:bg-tint-blue",
  // ghost is designed for use on gradient/hero surfaces. On a white card it is
  // white-on-white and effectively invisible — which is exactly how the Social
  // Tracker's Disconnect button shipped. Use `danger` for destructive actions
  // on light surfaces instead of reaching for this one.
  ghost: "bg-white/15 text-white border border-white/25 hover:bg-white/25",
  // Deliberately INVERTED against the page, in both themes — dark chip on a
  // light page, light chip on a dark one. Mapping this to `bg-panel` would
  // make it identical to `secondary` and lose the variant entirely.
  inverse: "bg-fg text-bg shadow-card hover:shadow-card-hover",
  // Destructive. Outlined rather than filled: a solid red button pulls more
  // attention than "Disconnect" deserves sitting next to a routine "Re-sync",
  // but it must still read as dangerous before the click. Transparent rather
  // than panel-filled so it works on a card and on a page background alike.
  danger: "bg-transparent border border-error/40 text-error hover:bg-error/10 hover:border-error/60",
  // Borderless inline text action, for dense tables with several row-level
  // actions (e.g. admin's Suspend/Ban/Release/Reject) where a pill per
  // action is too heavy. No default color — callers set one via className
  // (e.g. text-error) to carry the action's own semantic weight, same as
  // the existing className color overrides on the other variants.
  link: "bg-transparent hover:underline",
};

// Every variant needs a visible keyboard focus ring, and the browser default is
// a blue halo that belongs to neither theme. `ring-offset-*` uses the page
// background so the ring reads as a gap rather than a smear on both themes.
const FOCUS =
  "outline-none focus-visible:ring-2 focus-visible:ring-primary/70 focus-visible:ring-offset-2 focus-visible:ring-offset-bg";

const SIZE: Record<ButtonSize, string> = {
  // ~28px tall visually; the ::before pad extends the hit area to ~40px so it
  // is still an adequate touch target, without changing layout.
  sm: "text-xs px-3 py-1.5 gap-1 relative before:absolute before:-inset-1.5 before:content-['']",
  md: "text-sm px-4 py-2 gap-1.5",
  lg: "text-sm px-6 py-3 gap-2",
};

function Spinner() {
  return (
    <svg className="w-4 h-4 animate-spin motion-reduce:animate-none" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <g className="holiday-hide">
        <circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity="0.25" strokeWidth="3" />
        <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
      </g>
      {/* A snowflake during the Christmas / New Year sales (globals.css). */}
      <path className="holiday-only" d="M12 1v22M2.5 6.5l19 11M21.5 6.5l-19 11M12 5l-3-2.5M12 5l3-2.5M12 19l-3 2.5M12 19l3 2.5" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
    </svg>
  );
}

export function Button({ variant = "primary", size = "md", href, icon, onClick, disabled, loading, className = "", children, type, prefetch }: ButtonProps) {
  const inert = disabled || loading;
  const cls = variant === "link"
    ? `inline-flex items-center font-semibold whitespace-nowrap text-xs rounded-sm ${FOCUS} ${VARIANT.link} ${inert ? "opacity-50 pointer-events-none" : ""} ${className}`
    : `inline-flex items-center justify-center font-semibold rounded-full transition-all whitespace-nowrap ${FOCUS} ${VARIANT[variant]} ${SIZE[size]} ${inert ? "opacity-50 pointer-events-none" : ""} ${className}`;
  if (href) {
    // onClick is forwarded here too: next/link accepts it natively, and
    // dropping it silently meant a tracked or instrumented link rendered fine
    // and simply never fired its handler. Passing onClick from a *server*
    // component is still a build error, as it should be.
    return (
      <Link href={href} className={cls} onClick={onClick} prefetch={prefetch}>
        {children}
        {icon}
      </Link>
    );
  }
  return (
    <button type={type} onClick={onClick} disabled={inert} aria-busy={loading || undefined} className={cls}>
      {loading && <Spinner />}
      {children}
      {!loading && icon}
    </button>
  );
}
