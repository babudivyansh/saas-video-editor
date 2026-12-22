// The holiday gift calendar: 14 doors, one a day from 23 December 2026 to
// 5 January 2027 (IST). A door opens on its day and stays openable until the
// calendar closes; each account can open each door once. Pure data and date
// maths, shared by the API (which hands out the minutes) and the calendar UI.
//
// THE CLIP MINUTES GIVEN AWAY ARE SET HERE and nowhere else. At the amounts
// below an account that opens every door gets 30 minutes in all.

export type HolidaySeason = "xmas" | "ny";
export type GiftKind = "captions" | "tip" | "minutes" | "stickers";

export interface Door {
  /** The IST day it opens, YYYY-MM-DD. */
  date: string;
  season: HolidaySeason;
  kind: GiftKind;
  title: string;
  text: string;
  /** Free Clip Minutes in this door (kind "minutes" only). */
  minutes?: number;
  /** The caption style this door points at (kind "captions" only). */
  captionId?: string;
}

/** Gift minutes go to the bonus balance and last this long, like quest rewards. */
export const GIFT_MINUTES_DAYS = 30;

export const DOORS: readonly Door[] = [
  { date: "2026-12-23", season: "xmas", kind: "captions", title: "Snowfall captions", text: "A frosted caption style for your next clip. In the caption library until 5 January.", captionId: "xmas-snowfall" },
  { date: "2026-12-24", season: "xmas", kind: "tip", title: "Hook in 2 seconds", text: "Start your clip on the most surprising sentence, not on hello." },
  { date: "2026-12-25", season: "xmas", kind: "minutes", title: "+5 Clip Minutes", text: "Merry Christmas. They’re in your balance now, good for 30 days.", minutes: 5 },
  { date: "2026-12-26", season: "xmas", kind: "stickers", title: "Holiday stickers", text: "Gift, tree and snowflake, in the editor under Stickers." },
  { date: "2026-12-27", season: "ny", kind: "captions", title: "Confetti captions", text: "Every word lands with a pop of party colour. In the caption library until 5 January.", captionId: "ny-confetti" },
  { date: "2026-12-28", season: "ny", kind: "tip", title: "One video, ten posts", text: "Post one clip a day from a single long video. That’s your week done." },
  { date: "2026-12-29", season: "ny", kind: "minutes", title: "+5 Clip Minutes", text: "Enough for one more short video this year. Good for 30 days.", minutes: 5 },
  { date: "2026-12-30", season: "ny", kind: "captions", title: "Gold 2027 captions", text: "Gold words for your year-end post. In the caption library until 5 January.", captionId: "ny-gold-2027" },
  { date: "2026-12-31", season: "ny", kind: "stickers", title: "Countdown stickers", text: "Clinking glasses and a glowing 2027 for tonight’s story, in the editor under Stickers." },
  { date: "2027-01-01", season: "ny", kind: "minutes", title: "+10 Clip Minutes", text: "Happy New Year. Make your first clip of 2027. Good for 30 days.", minutes: 10 },
  { date: "2027-01-02", season: "ny", kind: "tip", title: "Reply with a clip", text: "Answer a comment with a new clip. It gives you the next idea for free." },
  { date: "2027-01-03", season: "ny", kind: "stickers", title: "Party stickers", text: "Poppers and friends, in the editor under Stickers." },
  { date: "2027-01-04", season: "ny", kind: "tip", title: "Batch on Sunday", text: "Cut the whole week in one sitting, then schedule it." },
  { date: "2027-01-05", season: "ny", kind: "minutes", title: "+10 Clip Minutes", text: "The last door. Thanks for opening them. Good for 30 days.", minutes: 10 },
];

const opensAt = (d: Door) => Date.parse(`${d.date}T00:00:00+05:30`);
export const CALENDAR_OPENS_AT = opensAt(DOORS[0]);
/** The end of the last door's day. */
export const CALENDAR_CLOSES_AT = opensAt(DOORS[DOORS.length - 1]) + 86_400_000 - 1;

export function isCalendarOpen(now: number = Date.now()): boolean {
  return now >= CALENDAR_OPENS_AT && now <= CALENDAR_CLOSES_AT;
}

/** Index of today's door, or -1 before the first / after the last day. */
export function todaysDoor(now: number = Date.now()): number {
  if (!isCalendarOpen(now)) return -1;
  return Math.floor((now - CALENDAR_OPENS_AT) / 86_400_000);
}

export function isDoorUnlocked(index: number, now: number = Date.now()): boolean {
  return Number.isInteger(index) && index >= 0 && index < DOORS.length && isCalendarOpen(now) && now >= opensAt(DOORS[index]);
}

/** UserEvent.dedupeKey: the database's guarantee that a door opens once. */
export const doorKey = (userId: string, date: string) => `giftcal:${userId}:${date}`;
