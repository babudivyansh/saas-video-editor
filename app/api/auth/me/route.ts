import { NextRequest, NextResponse } from "next/server";
import { getAuthUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getPlanPriceMinor } from "@/lib/currency";
import { effectivePlan } from "@/lib/plans/effective-plan";
import { parseCurrency } from "@/lib/currency-shared";
import { resignOwnedMediaUrl } from "@/lib/source-url";
import { assistantOpenTo } from "@/lib/assistant/switches";
import { logger } from "@/lib/logger";

export async function GET(req: NextRequest) {
  const auth = await getAuthUser(req);
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const user = await prisma.user.findUnique({
    where: { id: auth.userId },
    select: {
      id: true,
      email: true,
      credits: true, // denormalized total of the three buckets below
      subscriptionCredits: true,
      purchasedCredits: true,
      bonusCredits: true,
      bonusCreditsExpireAt: true,
      // Clip Minutes (2026-09-26): AutoClip's meter, alongside the credits above.
      minutes: true,
      subscriptionMinutes: true,
      purchasedMinutes: true,
      bonusMinutes: true,
      bonusMinutesExpireAt: true,
      monthlyMinutes: true,
      createdAt: true,
      role: true,
      name: true,
      avatarUrl: true,
      gender: true,
      intendedUse: true,
      onboardingCompletedAt: true,
      primaryGoal: true,
      experienceLevel: true,
      teamOrIndividual: true,
      tourStep: true,
      tourCompletedAt: true,
      dismissedHints: true,
      subscriptionEndsAt: true,
      subscriptionCancelledAt: true,
      // Distinguishes a true recurring mandate from a legacy prepaid term. The
      // billing UI promised a "next charge" for both; only the former has one.
      razorpaySubscriptionId: true,
      subscriptionCurrency: true,
      nextRefillAt: true,
      monthlyCredits: true,
      // Lets the client hide the "start free trial" CTA for accounts that have
      // already used theirs, instead of offering a button the checkout route
      // will reject.
      trialUsedAt: true,
      trialEndsAt: true,
      // The trial is a first-purchase offer (lib/billing/trial.ts): any past
      // Purchase — plan, renewal or credit pack — rules it out.
      _count: { select: { purchases: true } },
      // Dunning state, so the billing page can tell the user their card failed
      // instead of continuing to show "Renews in N days".
      paymentFailedAt: true,
      paymentFailureCount: true,
      // Security/account-dashboard surface (Settings hub) — closes the audit
      // finding that lastLoginAt was tracked but never actually sent to the client.
      emailVerifiedAt: true,
      // Whether sensitive actions confirm with the password or an emailed code
      // (Google-created accounts have no password their owner knows).
      hasPassword: true,
      twoFactorEnabled: true,
      passwordChangedAt: true,
      lastLoginAt: true,
      preferredLanguage: true,
      plan: { select: { id: true, slug: true, name: true, credits: true, priceInPaise: true, tier: true } },
    },
  });
  if (!user) return NextResponse.json({ error: "User not found" }, { status: 404 });
  const { _count, ...userFields } = user;

  // The currency "next charge" lines must quote. Stored since 2026-09; older
  // subscribers fall back to their latest plan purchase's currency. Null
  // means unknown — the client then uses the viewer's currency as before.
  let subscriptionCurrency = parseCurrency(user.subscriptionCurrency);
  if (!subscriptionCurrency && user.subscriptionEndsAt) {
    const last = await prisma.purchase.findFirst({
      where: { userId: auth.userId, plan: { kind: "subscription" } },
      orderBy: { createdAt: "desc" },
      select: { currency: true },
    });
    subscriptionCurrency = parseCurrency(last?.currency);
  }

  // Effective plan tier, resolved with the same rule as getUserTier() so the
  // client can gate tier-locked models and tools exactly as the server will. "free" for no/expired subscription.
  // Previously an inline copy of getUserTier. Two definitions of "effective
  // tier" is one too many — this is the shared one.
  const { tier } = effectivePlan(user);

  // Same USD figure /api/plans serves, computed server-side so the billing panel
  // never does its own FX — it just picks the field for the selected currency.
  const plan = user.plan
    ? { ...user.plan, usdPriceInCents: await getPlanPriceMinor(user.plan.slug, user.plan.priceInPaise, "USD") }
    : null;

  // Whether to show Clipiro AI's button, page link and search row. The chat's
  // own routes decide for real; a failed read just hides the way in.
  const assistant = await assistantOpenTo({ userId: user.id, isAdmin: user.role === "ADMIN" }, "web").catch((e: unknown) => {
    logger.warn("assistant", "switches unreadable", { reason: String(e).slice(0, 200) });
    return false;
  });

  return NextResponse.json({
    user: {
      ...userFields,
      assistant,
      // Private bucket: an uploaded avatar needs a signed URL to load.
      avatarUrl: await resignOwnedMediaUrl(userFields.avatarUrl, auth.userId),
      subscriptionCurrency,
      hasPurchased: _count.purchases > 0,
      plan,
      tier,
      creditBalances: {
        bonus: user.bonusCredits,
        subscription: user.subscriptionCredits,
        purchased: user.purchasedCredits,
        total: user.credits,
      },
      minuteBalances: {
        bonus: user.bonusMinutes,
        subscription: user.subscriptionMinutes,
        purchased: user.purchasedMinutes,
        total: user.minutes,
      },
    },
  });
}
