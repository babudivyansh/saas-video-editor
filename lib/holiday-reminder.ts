// One reminder for people who opened checkout during the Christmas or New Year
// sale and didn't finish paying. Runs inside the hourly onboarding cron
// (app/api/cron/onboarding), so there is no extra job to schedule.
//
// Who gets it: checkout opened at least 3 hours ago during the running sale,
// nothing bought or started since, marketing emails still on, and the offer in
// the email is one THIS account would really get at checkout. At most one per
// account per sale: the UserEvent dedupeKey is written before the send.

import { Prisma } from "@prisma/client";
import { BF26_PLAN_BONUS_REASON, CHRISTMAS, hasRunningPaidPlan, liveMinutesSale } from "@/lib/campaigns/black-friday";
import { NEW_YEAR, isNewYearOfferLive } from "@/lib/campaigns/new-year";
import { greetingName } from "@/lib/display-name";
import { sendHolidayCheckoutReminderEmail } from "@/lib/email";
import type { HolidayCheckoutOffer } from "@/lib/email/templates/lifecycle";
import { logger } from "@/lib/logger";
import { shouldSendCategory } from "@/lib/notifications";
import { prisma } from "@/lib/prisma";
import type { CheckoutEventMeta } from "@/lib/user-events";

const WAIT_MS = 3 * 3_600_000;
/** No point writing when there is no time left to act on it. */
const MIN_LEFT_MS = 3_600_000;

interface PlanRow { name: string; kind: string; minutes: number; monthlyMinutes: number | null; intervalMonths: number | null }

export function liveHolidaySale(now: number): { id: "xmas" | "ny"; startsAt: number; endsAt: number } | null {
  if (liveMinutesSale(now)?.code === CHRISTMAS.code) return { id: "xmas", startsAt: CHRISTMAS.startsAt, endsAt: CHRISTMAS.endsAt };
  if (isNewYearOfferLive(now)) return { id: "ny", startsAt: NEW_YEAR.startsAt, endsAt: NEW_YEAR.endsAt };
  return null;
}

/** What the sale gives on the thing they tried to buy, or null for nothing. */
export function offerFor(
  sale: "xmas" | "ny",
  meta: Pick<CheckoutEventMeta, "trial" | "currency">,
  plan: PlanRow,
  account: { paying: boolean; hadPlanBonus: boolean },
): HolidayCheckoutOffer | null {
  if (sale === "xmas") {
    if (plan.kind === "minute_pack") return plan.minutes > 0 ? { sale, what: "pack", name: plan.name, minutes: plan.minutes } : null;
    if (plan.kind !== "subscription" || account.paying || account.hadPlanBonus || !plan.monthlyMinutes) return null;
    return { sale, what: "plan", name: plan.name, minutes: plan.monthlyMinutes };
  }
  // New Year: yearly plans, INR, not a trial (lib/campaigns/new-year.ts).
  if (plan.kind !== "subscription" || account.paying || meta.trial || meta.currency !== "INR") return null;
  return { sale, yearly: plan.intervalMonths === 12 };
}

export async function sendHolidayCheckoutReminders(now: Date = new Date()): Promise<number> {
  const sale = liveHolidaySale(now.getTime());
  if (!sale || sale.endsAt - now.getTime() < MIN_LEFT_MS) return 0;

  const events = await prisma.userEvent.findMany({
    where: { type: "checkout", createdAt: { gte: new Date(sale.startsAt) } },
    orderBy: { createdAt: "desc" },
    select: { userId: true, meta: true, createdAt: true },
  });
  // Each account's newest checkout. Still trying (or tried again) within the
  // last 3 hours means leave them alone for now.
  const latest = new Map<string, { meta: CheckoutEventMeta; createdAt: Date }>();
  const newest = new Map<string, Date>();
  for (const e of events) {
    if (!newest.has(e.userId)) newest.set(e.userId, e.createdAt);
    const meta = e.meta as unknown as CheckoutEventMeta | null;
    if (meta?.stage === "started" && !latest.has(e.userId)) latest.set(e.userId, { meta, createdAt: e.createdAt });
  }
  const due = [...latest].filter(([id]) => now.getTime() - newest.get(id)!.getTime() >= WAIT_MS);
  if (!due.length) return 0;

  const key = (userId: string) => `checkout_reminder:${userId}:${sale.id}`;
  const already = new Set(
    (await prisma.userEvent.findMany({ where: { dedupeKey: { in: due.map(([id]) => key(id)) } }, select: { userId: true } })).map((e) => e.userId),
  );
  const plans = new Map(
    (await prisma.plan.findMany({
      where: { slug: { in: [...new Set(due.map(([, d]) => d.meta.plan))] } },
      select: { slug: true, name: true, kind: true, minutes: true, monthlyMinutes: true, intervalMonths: true },
    })).map((p) => [p.slug, p]),
  );

  let sent = 0;
  for (const [userId, checkout] of due) {
    const plan = plans.get(checkout.meta.plan);
    if (already.has(userId) || !plan) continue;
    try {
      const user = await prisma.user.findFirst({
        where: { id: userId, role: "USER", purgedAt: null, deactivatedAt: null },
        select: { email: true, name: true, subscriptionEndsAt: true, trialEndsAt: true, trialUsedAt: true },
      });
      if (!user) continue;
      const since = new Date(sale.startsAt);
      const [bought, bonus] = await Promise.all([
        prisma.purchase.findFirst({ where: { userId, status: "captured", createdAt: { gte: since } }, select: { id: true } }),
        prisma.minuteTransaction.findFirst({ where: { userId, reason: BF26_PLAN_BONUS_REASON }, select: { id: true } }),
      ]);
      // Paid, or started the trial they had opened: they finished.
      if (bought || (user.trialUsedAt && user.trialUsedAt >= since)) continue;
      const offer = offerFor(sale.id, checkout.meta, plan, {
        paying: hasRunningPaidPlan(user, now.getTime()),
        hadPlanBonus: !!bonus,
      });
      if (!offer || !(await shouldSendCategory(userId, "marketingEmails"))) continue;

      const dedupeKey = key(userId);
      try {
        await prisma.userEvent.create({ data: { userId, type: "holiday_reminder", meta: { sale: sale.id, plan: checkout.meta.plan }, dedupeKey } });
      } catch (e) {
        if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") continue;
        throw e;
      }
      const status = await sendHolidayCheckoutReminderEmail(user.email, userId, greetingName(user.name), offer, dedupeKey);
      if (status === "failed") await prisma.userEvent.deleteMany({ where: { dedupeKey } }); // the next hourly run tries again
      else sent++;
    } catch (e) {
      logger.error("holiday-reminder", `failed for ${userId}`, e);
    }
  }
  return sent;
}
