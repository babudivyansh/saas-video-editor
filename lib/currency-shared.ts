// Client-safe currency helpers — no prisma import, safe to use from "use
// client" components. Server-side config (FX rate, USD price-book overrides)
// lives in lib/currency.ts; the client only ever consumes prices /api/plans
// already computed (DbPlan.usdPriceInCents), never computes FX itself.

export type Currency = "INR" | "USD";

/** A stored/foreign currency string as a Currency, or null if it isn't one. */
export function parseCurrency(value: unknown): Currency | null {
  const v = typeof value === "string" ? value.toUpperCase() : "";
  return v === "INR" || v === "USD" ? v : null;
}

export function formatMoney(minorUnits: number, currency: Currency): string {
  const major = minorUnits / 100;
  if (currency === "USD") {
    return `$${major.toLocaleString("en-US", { minimumFractionDigits: major % 1 === 0 ? 0 : 2, maximumFractionDigits: 2 })}`;
  }
  return `₹${Math.round(major).toLocaleString("en-IN")}`;
}

/** Format a stored Purchase amount (minor units of its own currency). Unknown
 *  or missing currency strings fall back to INR, the column's default. */
export function formatStoredMoney(minorUnits: number, currency: string | null | undefined): string {
  return formatMoney(minorUnits, parseCurrency(currency) ?? "INR");
}

/** Sum stored amounts per currency — never across them. */
export function totalsByCurrency(rows: Array<{ amountInPaise: number; currency?: string | null }>): Record<Currency, number> {
  const out: Record<Currency, number> = { INR: 0, USD: 0 };
  for (const r of rows) out[parseCurrency(r.currency) ?? "INR"] += r.amountInPaise;
  return out;
}

/** "₹12,340 + $58" — each currency in its own symbol, zero ones dropped. */
export function formatMoneyTotals(totals: Partial<Record<Currency, number>>): string {
  const parts = (["INR", "USD"] as const)
    .filter((c) => (totals[c] ?? 0) !== 0)
    .map((c) => formatMoney(totals[c]!, c));
  return parts.length ? parts.join(" + ") : formatMoney(0, "INR");
}

/** Best-effort currency guess for a browser. India's time zone decides first:
 *  most phones in India run in English (US) or (UK), so going by language alone
 *  showed them dollars. A locale with the India region (en-IN, hi-IN) also means
 *  rupees, wherever the device is. No IP lookup; every surface lets the visitor
 *  switch. */
export function inferCurrency(locale: string | undefined | null, timeZone?: string | null): Currency {
  if (timeZone === "Asia/Kolkata" || timeZone === "Asia/Calcutta") return "INR";
  if (!locale) return "INR";
  return /[-_]in\b/i.test(locale) ? "INR" : "USD";
}

/** inferCurrency for this browser. Client-side only: call it from an effect or
 *  an event handler, so server and client markup agree. */
export function browserCurrency(): Currency {
  if (typeof navigator === "undefined") return "INR";
  let timeZone: string | null = null;
  try { timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone; } catch { /* very old browser */ }
  return inferCurrency(navigator.language, timeZone);
}
