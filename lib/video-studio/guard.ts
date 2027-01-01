import { alertStaff } from "@/lib/admin/staff-alerts";
import { logger } from "@/lib/logger";
import { getVideoStudioConfig, setVideoStudioConfig } from "@/lib/video-studio/rollout";

// Two money guards: tell staff as the day's provider budget runs out, and stop
// taking orders for an hour when the provider says our balance is empty.

const HREF = { href: "/admin/models", hrefLabel: "Open AI Models" };
const today = () => new Date().toISOString().slice(0, 10);

export async function watchBudget(spentUsd: number, capUsd: number, refused: boolean): Promise<void> {
  if (capUsd <= 0) return;
  const share = spentUsd / capUsd;
  const level = refused || share >= 1 ? 100 : share >= 0.8 ? 80 : 0;
  if (!level) return;
  await alertStaff(`video-studio-budget:${today()}:${level}`, {
    title: level === 100 ? "Video Studio reached its daily limit" : "Video Studio used 80% of its daily limit",
    summary: level === 100 ? "New clips are refused until midnight UTC, or until you raise the limit." : "New clips stop when the limit is reached.",
    tone: "warning",
    rows: [{ label: "Provider cost today", value: `$${spentUsd.toFixed(2)}` }, { label: "Daily limit", value: `$${capUsd.toFixed(2)}` }],
    ...HREF,
  });
}

/** fal answers 403 "User is locked. Reason: Exhausted balance." when the account is out of money. */
export const isBalanceOut = (e: unknown) => /exhausted balance|user is locked|insufficient (balance|funds)/i.test(e instanceof Error ? e.message : String(e));

export const BALANCE_PAUSE_MS = 60 * 60_000;

export async function pauseForBalance(): Promise<void> {
  try {
    const { pausedUntil } = await getVideoStudioConfig();
    if (pausedUntil && Date.parse(pausedUntil) > Date.now()) return;
    await setVideoStudioConfig({ pausedUntil: new Date(Date.now() + BALANCE_PAUSE_MS).toISOString() });
  } catch (e) {
    logger.error("video-studio", "couldn't pause after the provider ran out of balance", e);
  }
  await alertStaff(`video-studio-balance:${new Date().toISOString().slice(0, 13)}`, {
    title: "fal balance has run out",
    summary: "Video Studio has paused for an hour and refunded the clips it couldn't start. Top up fal, then resume it on AI Models. Other fal tools fail too until then.",
    tone: "danger", rows: [], ...HREF,
  });
}
