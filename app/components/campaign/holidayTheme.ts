// Which sale theme the page is wearing, as `data-holiday` on <html>. Set by
// HolidayExtras (root layout) while a sale is live and the route isn't the
// editor or admin; absent otherwise. CSS uses it directly (globals.css, the
// "Holiday sale" block); components that only need a cheap yes/no read it with
// useHolidayTheme() instead of each running their own sale clock.

import { useEffect, useSyncExternalStore } from "react";
import type { HolidaySeason } from "./HolidayDecor";

const EVENT = "clipiro:holiday-theme";

export function useApplyHolidayTheme(season: HolidaySeason | null) {
  useEffect(() => {
    if (!season) return;
    const html = document.documentElement;
    html.dataset.holiday = season;
    window.dispatchEvent(new Event(EVENT));
    return () => {
      delete html.dataset.holiday;
      window.dispatchEvent(new Event(EVENT));
    };
  }, [season]);
}

function subscribe(cb: () => void) {
  window.addEventListener(EVENT, cb);
  return () => window.removeEventListener(EVENT, cb);
}
function read(): HolidaySeason | null {
  const v = document.documentElement.dataset.holiday;
  return v === "xmas" || v === "ny" ? v : null;
}

/** Null on the server and until the sale's clock has been read. */
export function useHolidayTheme(): HolidaySeason | null {
  return useSyncExternalStore(subscribe, read, () => null);
}
