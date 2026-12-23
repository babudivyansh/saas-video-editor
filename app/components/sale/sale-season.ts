import { CHRISTMAS } from "@/lib/campaigns/black-friday";
import { NEW_YEAR } from "@/lib/campaigns/new-year";

export type SaleSeason = "christmas" | "newyear" | null;

// The dates live with the sales themselves (lib/campaigns). Each `endsAt` is
// the sale's last whole second, 11:59:59 PM IST, so the season runs through it.
const throughLastSecond = (endsAt: number) => endsAt + 1000;

export function getSaleSeason(now: number = Date.now()): SaleSeason {
  if (now < throughLastSecond(CHRISTMAS.endsAt)) return "christmas";
  if (now < throughLastSecond(NEW_YEAR.endsAt)) return "newyear";
  return null;
}
