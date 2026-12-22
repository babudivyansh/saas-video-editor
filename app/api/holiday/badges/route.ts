import { NextResponse } from "next/server";
import { withApi } from "@/lib/api-handler";
import { HOLIDAY_BADGES, badgeKey } from "@/lib/holiday-badges";
import { prisma } from "@/lib/prisma";
import { recordUserEvent } from "@/lib/user-events";

// Which holiday badges this account holds (profile settings and Home).
export const GET = withApi(async (_req, { auth }) => {
  const keys = HOLIDAY_BADGES.map((b) => badgeKey(auth.userId, b.id));
  const held = await prisma.userEvent.findMany({ where: { dedupeKey: { in: keys } }, select: { dedupeKey: true } });
  const earned = new Set(held.map((h) => h.dedupeKey));

  const now = Date.now();
  await Promise.all(HOLIDAY_BADGES.map(async (b) => {
    const key = badgeKey(auth.userId, b.id);
    if (earned.has(key) || now < b.startsAt) return;
    const clip = await prisma.clip.findFirst({
      where: {
        status: "ready",
        createdAt: { gte: new Date(b.startsAt), lte: new Date(b.endsAt) },
        project: { userId: auth.userId, demoSlug: null, productType: "auto-clip" },
      },
      select: { id: true },
    });
    if (!clip) return;
    await recordUserEvent(auth.userId, "holiday_badge", { badge: b.id }, key);
    earned.add(key);
  }));

  return NextResponse.json({ earned: HOLIDAY_BADGES.filter((b) => earned.has(badgeKey(auth.userId, b.id))).map((b) => b.id) });
});
