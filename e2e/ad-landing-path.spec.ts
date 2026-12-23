import { test, expect, type Page } from "@playwright/test";
import { signToken, SESSION_COOKIE_NAME } from "@/lib/auth";

// The path a Meta ad visitor takes: /pricing on a phone in India → pick a pack →
// sign up → that pack. On 23 Dec 2026 a walk down it found dollar prices for
// phones set to English (US), the packs six screens down, the holiday offers
// over the sign-up form, and the chosen pack forgotten after Google sign-up.

const PLANS = [
  { id: "p1", slug: "sub_creator_1mo", name: "Creator (Monthly)", priceInPaise: 99900, usdPriceInCents: 1500, currency: "INR",
    credits: 60, features: [], kind: "subscription", intervalMonths: 1, monthlyCredits: 60, monthlyMinutes: 150, tier: "creator" },
  { id: "p2", slug: "sub_pro_1mo", name: "Pro (Monthly)", priceInPaise: 219900, usdPriceInCents: 2900, currency: "INR",
    credits: 160, features: [], kind: "subscription", intervalMonths: 1, monthlyCredits: 160, monthlyMinutes: 300, tier: "pro" },
  { id: "m1", slug: "e2e_minutes_120", name: "120 Clip Minutes", priceInPaise: 79900, usdPriceInCents: 1199, currency: "INR",
    credits: 0, minutes: 120, features: [], kind: "minute_pack", intervalMonths: null, monthlyCredits: 0, tier: null },
];

test.use({ locale: "en-US", timezoneId: "Asia/Kolkata", viewport: { width: 375, height: 812 } });

async function duringChristmasSale(page: Page) {
  await page.clock.setSystemTime(new Date("2026-12-24T12:00:00+05:30"));
  await page.route("**/api/plans", (r) => r.fulfill({ json: { plans: PLANS } }));
}

test("an English (US) phone in India sees rupee packs above the plans, and keeps its pack through sign-up", async ({ page }) => {
  await duringChristmasSale(page);
  await page.goto("/pricing");

  const buy = page.locator("#packs").getByRole("button", { name: /^Buy for/ }).first();
  await expect(buy).toHaveText(/₹/);
  const packsTop = (await page.locator("#packs").boundingBox())!.y;
  const plansTop = (await page.locator("#plans").boundingBox())!.y;
  expect(packsTop).toBeLessThan(plansTop);

  await buy.click();
  const googleStart = page.waitForRequest("**/api/auth/google?**");
  await page.route("**/api/auth/google?**", (r) => r.fulfill({ status: 200, body: "stubbed" }));
  await page.getByRole("dialog", { name: "Create your account" }).getByRole("button", { name: "Sign up with Google" }).click();
  const next = new URL((await googleStart).url()).searchParams.get("next")!;
  const dest = new URL(next, "http://x");
  expect(dest.pathname).toBe("/dashboard");
  expect(dest.searchParams.get("intent")).toBe("pack");
  expect(dest.searchParams.get("pack")).toBeTruthy();
  expect(dest.searchParams.get("currency")).toBe("INR");
});

test("no holiday offer covers the sign-up form", async ({ page }) => {
  await duringChristmasSale(page);
  await page.goto("/register");
  await expect(page.getByRole("button", { name: "Sign up with Google" })).toBeVisible();
  // The phone bar comes in after 1.5s and the slide-in after 2.5s.
  await page.waitForTimeout(3500);
  await expect(page.getByRole("region", { name: /Christmas/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Dismiss" })).toHaveCount(0);
});

test.describe("after sign-up", () => {
  const USER = {
    id: "e2e-ad-user", email: "ad@example.com", credits: 0, createdAt: new Date().toISOString(), role: "USER", name: "Ad Visitor",
    avatarUrl: null, gender: null, intendedUse: null, subscriptionEndsAt: null, subscriptionCancelledAt: null, nextRefillAt: null,
    monthlyCredits: 0, trialUsedAt: null, trialEndsAt: null, paymentFailedAt: null, paymentFailureCount: 0, plan: null,
    creditBalances: { bonus: 0, subscription: 0, purchased: 0, total: 0 },
  };

  test.beforeEach(async ({ page, baseURL }) => {
    await duringChristmasSale(page);
    await page.route("**/api/auth/me", (r) => r.fulfill({ json: { user: USER } }));
    await page.route("**/api/quests", (r) => r.fulfill({ json: { quests: [], earnedXp: 0, remaining: 0, level: "Beginner", allComplete: false } }));
    await page.route("**/api/dashboard/summary", (r) => r.fulfill({ json: { projects: [], stats: {} } }));
    // The cookie marker tells the client it has a session (lib/client-session.ts).
    await page.context().addCookies([
      { name: SESSION_COOKIE_NAME, value: signToken({ userId: USER.id, email: USER.email, sessionId: "e2e-ad-session" }), url: baseURL! },
      { name: "signed_in", value: "1", url: baseURL! },
    ]);
  });

  test("the chosen pack goes straight to its checkout, in the currency shown", async ({ page }) => {
    // The account answers after the plans do, as it can on a slow phone.
    await page.route("**/api/auth/me", async (r) => { await new Promise((ok) => setTimeout(ok, 1500)); await r.fulfill({ json: { user: USER } }); });
    await page.route("https://checkout.razorpay.com/**", (r) => r.fulfill({ contentType: "text/javascript", body: "" }));
    const checkout = page.waitForRequest("**/api/billing/checkout");
    await page.route("**/api/billing/checkout", (r) => r.fulfill({ status: 503, json: { error: "stubbed" } }));
    await page.goto("/dashboard?billing=1&view=plans&intent=pack&pack=e2e_minutes_120&currency=USD&src=pricing_page");
    expect((await checkout).postDataJSON()).toMatchObject({ planId: "e2e_minutes_120", currency: "USD" });
  });

  test("the chosen plan opens its confirm step", async ({ page }) => {
    await page.goto("/dashboard?billing=1&view=plans&intent=plan&pack=sub_creator_1mo&currency=INR&src=pricing_page");
    await expect(page.getByRole("dialog", { name: /confirm|plan details|creator/i }).last()).toContainText("₹999");
  });
});
