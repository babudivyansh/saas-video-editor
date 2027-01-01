import { test, expect, type Page } from "@playwright/test";
import { signToken, SESSION_COOKIE_NAME } from "@/lib/auth";

// Video Studio in a real browser, every API mocked: nothing here reaches the
// database, the provider or anyone's credits.

const USER = {
  id: "e2e-video-user", email: "e2e-video@example.com", credits: 40, createdAt: new Date().toISOString(), role: "USER",
  name: "E2E User", avatarUrl: null, gender: null, intendedUse: null, subscriptionEndsAt: null, nextRefillAt: null, monthlyCredits: 0, plan: null,
  onboardingCompletedAt: new Date().toISOString(), tourCompletedAt: new Date().toISOString(), dismissedHints: [], primaryGoal: null,
};
const json = (body: unknown, status = 200) => ({ status, contentType: "application/json", body: JSON.stringify(body) });
const clip = (id: string, o: object = {}) => ({
  id, batchId: "b", stage: "creating", kind: "text", seconds: 5, credits: 6, createdAt: new Date().toISOString(), url: null, thumbnailUrl: null, assetId: null, storageFull: false, message: null, draft: null, hasLastFrame: false,
  settings: { modelId: "grok-imagine-1.5-lite", prompt: "A cup of chai being poured at a street stall", seconds: 5, quality: "720p", aspect: "9:16", sound: true, startAssetId: null, endAssetId: null }, ...o,
});

async function open(page: Page, baseURL: string | undefined, history: object[] = []) {
  const sent: Record<string, unknown>[] = [];
  let polls = 0;
  await page.route("**/api/auth/me", (r) => r.fulfill(json({ user: USER })));
  await page.route("**/api/quests", (r) => r.fulfill(json({ quests: [], earnedXp: 0, totalXp: 0, remaining: 0, level: "Beginner", allComplete: true, newRankRewards: [] })));
  await page.route("**/api/notifications/unread-count", (r) => r.fulfill(json({ count: 0 })));
  await page.route("**/api/reviews/prompt-check", (r) => r.fulfill(json({ show: false })));
  await page.route("**/api/tools/video-studio", (r) => {
    if (r.request().method() === "GET") return r.fulfill(json({ tier: "creator", runningLimit: 2, unavailable: [], headlineCredits: {} }));
    sent.push(r.request().postDataJSON());
    return r.fulfill(json({ clips: [clip("new")] }, 202));
  });
  await page.route("**/api/tools/video-studio/history*", (r) => r.fulfill(json({ clips: history, nextCursor: null })));
  await page.route("**/api/tools/video-studio/jobs?*", (r) => {
    polls++;
    return r.fulfill(json({ clips: [clip("new", { stage: "failed", message: "This clip didn't work. Your credits are back. Try again." })] }));
  });
  await page.addInitScript(() => localStorage.setItem("token", "e2e-fake-token"));
  await page.context().addCookies([{ name: SESSION_COOKIE_NAME, value: signToken({ userId: USER.id, email: USER.email, sessionId: "e2e-video-session" }), url: baseURL! }]);
  await page.goto("/dashboard/tools/video-studio");
  await expect(page.getByRole("button", { name: /^Generate/ })).toBeEnabled({ timeout: 30_000 });
  return { sent, polls: () => polls };
}

test("describe, generate, and see a failed clip refunded", async ({ page, baseURL }) => {
  const studio = await open(page, baseURL);
  await page.getByLabel("Describe your video").fill("A cup of chai being poured at a street stall");
  await page.getByRole("button", { name: "Slow push in" }).click();
  await page.getByRole("button", { name: "10 s", exact: true }).click();
  await page.getByRole("button", { name: "Generate · 12 credits" }).click();
  await expect(page.getByText("Creating your clip")).toBeVisible();
  expect(studio.sent[0]).toMatchObject({ seconds: 10, count: 1, expectedCredits: 12, aspect: "9:16" });
  await expect(page.getByText("This clip didn't work. Your credits are back. Try again.")).toBeVisible({ timeout: 10_000 });
  await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
});

test("choosing a model with the keyboard keeps the settings that still fit", async ({ page, baseURL }) => {
  await open(page, baseURL);
  const model = page.getByRole("button", { name: /^Model/ });
  await model.focus();
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(model).toBeFocused();
  await page.keyboard.press("Enter");
  await dialog.getByRole("button", { name: /MiniMax/ }).first().click();
  await expect(model).toContainText("MiniMax");
});

test("on a phone nothing overflows and Generate stays in reach", async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await open(page, baseURL, [clip("a", { stage: "waiting" }), clip("b", { stage: "failed", message: "The video model refused this request. Your credits are back." })]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  await expect(page.getByRole("button", { name: /^Generate/ })).toBeInViewport();
  await page.getByLabel("Describe your video").fill("A cat surfing");
  await page.getByRole("button", { name: /^Generate/ }).click();
  await expect(page.getByText("Creating your clip")).toBeInViewport();
});

test("a finished clip: captions, a 1080p finish with its own price, and a report", async ({ page, baseURL }) => {
  const done = { stage: "done", url: "/fake-clip.mp4", assetId: "a1", hasLastFrame: true };
  await open(page, baseURL, [
    clip("c1", done),
    clip("c2", { ...done, hasLastFrame: false, draft: { expiresAt: new Date(Date.now() + 5 * 86_400_000).toISOString() }, credits: 13, settings: { ...clip("x").settings, modelId: "kling-4.5-preview", quality: "480p" } }),
  ]);
  const cards = page.getByRole("list", { name: "Your clips" }).getByRole("listitem");
  await expect(cards).toHaveCount(2);
  await expect(cards.first().getByRole("button", { name: "Add captions" })).toBeVisible();

  await page.getByRole("button", { name: /^Finish in 1080p · \d+ credits$/ }).click();
  await expect(page.getByRole("dialog")).toContainText(/costs \d+ credits/);
  await page.keyboard.press("Escape");

  let report: unknown;
  await page.route("**/api/tools/video-studio/jobs/*/report", (r) => { report = r.request().postDataJSON(); return r.fulfill(json({ ok: true })); });
  await cards.first().getByRole("button", { name: "Report" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("button", { name: "Send report" })).toBeDisabled();
  await dialog.getByRole("radio").first().check();
  await dialog.getByRole("button", { name: "Send report" }).click();
  await expect(dialog).toBeHidden();
  expect(report).toHaveProperty("reason");
});
