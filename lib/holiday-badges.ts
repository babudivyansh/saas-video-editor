// The two holiday badges: made with AutoClip during the sale windows. Earned
// from the user's own finished clips, then written down as a UserEvent the
// first time we see it, so deleting the project later doesn't take it away.

import { CHRISTMAS } from "@/lib/campaigns/black-friday";
import type { HolidaySeason } from "@/lib/holiday-calendar";

export interface HolidayBadge {
  id: "holiday-clipper-2026" | "first-clip-2027";
  season: HolidaySeason;
  name: string;
  how: string;
  startsAt: number;
  endsAt: number;
}

export const HOLIDAY_BADGES: readonly HolidayBadge[] = [
  {
    id: "holiday-clipper-2026", season: "xmas", name: "Holiday Clipper 2026",
    how: "Make a clip with AutoClip from 23 to 26 December",
    startsAt: CHRISTMAS.startsAt, endsAt: CHRISTMAS.endsAt,
  },
  {
    id: "first-clip-2027", season: "ny", name: "First Clip of 2027",
    how: "Make a clip with AutoClip from 1 to 5 January",
    startsAt: Date.parse("2027-01-01T00:00:00+05:30"), endsAt: Date.parse("2027-01-05T23:59:59+05:30"),
  },
];

export const badgeKey = (userId: string, badgeId: string) => `badge:${userId}:${badgeId}`;
