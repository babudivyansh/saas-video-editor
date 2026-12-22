// Opening a gift-calendar door, server side. The UserEvent row's unique
// dedupeKey is what makes a door open once: it is written in the same
// transaction as the minutes, so a double click, a retry or two tabs can
// never pay twice, and a failed grant leaves the door closed.

import { Prisma } from "@prisma/client";
import { DOORS, GIFT_MINUTES_DAYS, doorKey, isDoorUnlocked } from "@/lib/holiday-calendar";
import { grantMinutes, refreshMinuteCache } from "@/lib/minutes";
import { prisma } from "@/lib/prisma";
import { currentClient } from "@/lib/request-client";

export const GIFT_REASON = "grant:holiday-gift";

export type OpenResult = { ok: true; already: boolean; minutes: number } | { ok: false; why: "unknown" | "locked" };

export async function openedDoors(userId: string): Promise<string[]> {
  const keys = DOORS.map((d) => doorKey(userId, d.date));
  const rows = await prisma.userEvent.findMany({ where: { dedupeKey: { in: keys } }, select: { dedupeKey: true } });
  const held = new Set(rows.map((r) => r.dedupeKey));
  return DOORS.filter((d) => held.has(doorKey(userId, d.date))).map((d) => d.date);
}

export async function openDoor(userId: string, date: string, now: number = Date.now()): Promise<OpenResult> {
  const index = DOORS.findIndex((d) => d.date === date);
  if (index < 0) return { ok: false, why: "unknown" };
  if (!isDoorUnlocked(index, now)) return { ok: false, why: "locked" };
  const minutes = DOORS[index].minutes ?? 0;

  try {
    const total = await prisma.$transaction(async (tx) => {
      await tx.userEvent.create({
        data: { userId, type: "holiday_gift", meta: { door: date, minutes }, dedupeKey: doorKey(userId, date), client: currentClient() },
      });
      if (minutes <= 0) return null;
      // Never shorten bonus minutes someone already holds.
      const held = await tx.user.findUnique({ where: { id: userId }, select: { bonusMinutesExpireAt: true } });
      const ours = new Date(now + GIFT_MINUTES_DAYS * 86_400_000);
      const expiresAt = held?.bonusMinutesExpireAt && held.bonusMinutesExpireAt > ours ? held.bonusMinutesExpireAt : ours;
      const balances = await grantMinutes({
        userId, bucket: "bonus", amount: minutes, reason: GIFT_REASON, refId: `giftcal:${date}`, bonusExpiresAt: expiresAt, tx,
      });
      return balances.total;
    });
    if (total !== null) await refreshMinuteCache(userId, total);
    return { ok: true, already: false, minutes };
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") return { ok: true, already: true, minutes };
    throw err;
  }
}
