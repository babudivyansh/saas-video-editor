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
  await page.route("**/api/events/funnel", (r) => r.fulfill(json({ ok: true })));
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

// ── Long videos ──
const project = (o: Record<string, unknown> = {}) => ({
  id: "p1", type: "long", title: "A day at a small bakery", targetSeconds: 30, stage: "draft", outdated: false, result: null, message: null, createdAt: new Date().toISOString(), news: null,
  settings: { idea: "A day at a small bakery", way: "joined", modelId: "grok-imagine-1.5-lite", quality: "720p", aspect: "9:16", sound: true, chain: false },
  scenes: ["Dough at dawn", "Bread in the oven"].map((prompt, i) => ({ id: `scene-${i}`, seconds: 15, prompt, assetId: null, clip: null, active: null, problem: null, asset: null })), ...o,
});

test("a long video: write, edit, make, join", async ({ page, baseURL }) => {
  await open(page, baseURL);
  const started = (p: ReturnType<typeof project>) => ({ ...p, stage: "making", scenes: p.scenes.map((s, i) => ({ ...s, active: clip(`j${i}`, { stage: i ? "waiting" : "creating", seconds: 15 }) })) });
  const made = (p: ReturnType<typeof project>) => ({ ...p, scenes: p.scenes.map((s, i) => ({ ...s, active: null, clip: clip(`j${i}`, { stage: "done", seconds: 15, url: "/fake.mp4", assetId: `a${i}` }) })) });
  let now: Record<string, unknown> = project();
  const posts: Record<string, unknown>[] = [];
  await page.route("**/api/tools/video-studio/projects", (r) => r.fulfill(json(r.request().method() === "GET" ? { projects: [] } : { project: now }, 200)));
  await page.route("**/api/tools/video-studio/projects/p1", (r) => {
    if (r.request().method() === "PATCH") now = project({ scenes: (r.request().postDataJSON().scenes as object[]).map((s) => ({ clip: null, active: null, problem: null, asset: null, ...s })) });
    else if (now.stage === "making") now = { ...made(now as never), stage: "ready" };
    return r.fulfill(json({ project: now }));
  });
  await page.route("**/api/tools/video-studio/projects/p1/make", (r) => { posts.push(r.request().postDataJSON()); now = started(now as never); return r.fulfill(json({ project: now }, 202)); });
  await page.route("**/api/tools/video-studio/projects/p1/join", (r) => { now = { ...now, stage: "done", result: { url: "/fake.mp4", assetId: "v1" } }; return r.fulfill(json({ project: now }, 202)); });

  await page.getByText("Long video", { exact: true }).click();
  await page.getByLabel("Your idea").fill("A day at a small bakery");
  await page.getByRole("button", { name: "Write the scenes" }).click();
  const scenes = page.getByRole("list", { name: "Scenes" }).getByRole("listitem");
  await expect(scenes).toHaveCount(2);
  await page.getByRole("button", { name: "Move scene 2 up" }).click();
  await page.getByLabel("What happens in scene 1").fill("Golden bread in the oven");
  await page.getByRole("button", { name: /^Make 2 scenes · \d+ credits$/ }).click();
  await expect(page.getByText(/2 scenes being made/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Back to your long videos" })).toBeEnabled();
  expect(posts).toHaveLength(1);
  await page.getByRole("button", { name: "Join the scenes · Free" }).click({ timeout: 15_000 });
  await expect(page.getByRole("region", { name: "Finished video" })).toBeVisible();
});

test("long video on a phone: nothing overflows", async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await open(page, baseURL);
  await page.route("**/api/tools/video-studio/projects", (r) => r.fulfill(json(r.request().method() === "GET" ? { projects: [] } : { project: project() })));
  await page.getByText("Long video", { exact: true }).click();
  await page.getByLabel("Your idea").fill("A bakery");
  await page.getByRole("button", { name: "Write the scenes" }).click();
  await expect(page.getByRole("list", { name: "Scenes" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  await expect(page.getByRole("button", { name: /^Make 2 scenes/ })).toBeInViewport();
});

// ── News ──
const newsText = { language: "hi", facts: "पुणे में नया पुल खुला।", source: "City press note", headline: "पुणे में नया पुल खुला", script: "पुणे में आज नया पुल खुल गया।", voice: "", sensitive: false, approved: false, voiceReady: false };
const newsProject = (o: Record<string, unknown> = {}) => project({
  id: "n1", type: "news", title: newsText.headline, news: newsText,
  settings: { idea: newsText.headline, way: "joined", modelId: "grok-imagine-1.5-lite", quality: "720p", aspect: "9:16", sound: false, chain: false },
  scenes: Array.from({ length: 6 }, (_, i) => ({ id: `shot-${i}`, seconds: 5, prompt: `A bridge over a river, part ${i + 1}`, assetId: null, clip: null, active: null, problem: null, asset: null })), ...o,
});

for (const width of [1280, 375]) {
  test(`a news video needs an approved script (${width}px)`, async ({ page, baseURL }) => {
    await page.setViewportSize({ width, height: 812 });
    await open(page, baseURL);
    let now = newsProject();
    const posts: Record<string, unknown>[] = [];
    await page.route("**/api/tools/video-studio/projects", (r) => r.fulfill(json(r.request().method() === "GET" ? { projects: [] } : { project: now })));
    await page.route("**/api/tools/video-studio/projects/n1", (r) => {
      if (r.request().method() === "PATCH") now = { ...now, news: { ...newsText, ...r.request().postDataJSON().news } };
      return r.fulfill(json({ project: now }));
    });
    await page.route("**/api/tools/video-studio/projects/n1/make", (r) => { posts.push(r.request().postDataJSON()); now = newsProject({ stage: "making", scenes: now.scenes.map((s) => ({ ...s, active: clip("j", { stage: "creating" }) })) }); return r.fulfill(json({ project: now }, 202)); });

    await page.getByText("News", { exact: true }).click();
    await page.getByText("Hindi", { exact: true }).click();
    await page.getByLabel("The facts").fill(newsText.facts);
    await page.getByRole("button", { name: "Write the script" }).click();
    await expect(page.getByText("Name the source. It appears on screen.")).toBeVisible();
    await page.getByLabel("Source").fill(newsText.source);
    await page.getByRole("button", { name: "Write the script" }).click();
    await expect(page.getByRole("list", { name: "Shots" }).getByRole("listitem")).toHaveCount(6);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

    const make = page.getByRole("button", { name: /^Make the voice/ });
    await page.getByLabel("Voice", { exact: true }).selectOption({ index: 1 });
    await expect(make).toBeDisabled();
    await page.getByRole("checkbox", { name: /I checked this script/ }).click();
    await expect(make).toBeEnabled();
    await make.click();
    await expect(page.getByText(/6 shots being made/)).toBeVisible();
    expect(posts[0]).toMatchObject({ approved: true });
  });
}

// ── Before the public launch ──
for (const allowed of [true, false]) {
  test(`AI Tools ${allowed ? "shows" : "hides"} Video Studio for someone who ${allowed ? "can" : "can't"} use it`, async ({ page, baseURL }) => {
    await open(page, baseURL);
    await page.route("**/api/tools/video-studio/access", (r) => r.fulfill(json({ open: allowed })));
    const asked = page.waitForResponse("**/api/tools/video-studio/access");
    await page.goto("/dashboard/tools");
    await asked;
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.locator('a[href="/dashboard/tools/video-studio"]')).toHaveCount(allowed ? 1 : 0);
  });
}
