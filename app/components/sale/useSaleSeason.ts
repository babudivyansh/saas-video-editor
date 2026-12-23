"use client";

import { useSyncExternalStore } from "react";
import { getSaleSeason, type SaleSeason } from "./sale-season";

const PREVIEW: Record<string, SaleSeason> = { christmas: "christmas", newyear: "newyear", off: null };

function currentSeason(): SaleSeason {
  // Preview outside production only: ?sale=christmas, ?sale=newyear, ?sale=off.
  if (process.env.NODE_ENV !== "production") {
    const preview = new URLSearchParams(window.location.search).get("sale");
    if (preview !== null && Object.hasOwn(PREVIEW, preview)) return PREVIEW[preview];
  }
  return getSaleSeason();
}

// A tab left open past a changeover switches within 30 seconds, or as soon as
// it regains focus.
function subscribe(onChange: () => void): () => void {
  const timer = setInterval(onChange, 30_000);
  window.addEventListener("focus", onChange);
  document.addEventListener("visibilitychange", onChange);
  return () => {
    clearInterval(timer);
    window.removeEventListener("focus", onChange);
    document.removeEventListener("visibilitychange", onChange);
  };
}

/** The sale season for the logo and avatar. The server and the first client
 *  render both see `null` (the normal logo), so a cached page can never
 *  disagree with the browser; the real season follows straight after. */
export function useSaleSeason(): SaleSeason {
  return useSyncExternalStore(subscribe, currentSeason, () => null);
}
