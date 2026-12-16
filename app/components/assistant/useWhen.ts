"use client";

import { useLocale } from "next-intl";

/** A time as the person reads it, on their own clock: "Fri 18 Dec, 6:00 pm". */
export function useWhen() {
  const locale = useLocale();
  return (iso: string) => new Date(iso).toLocaleString(locale, { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
}
