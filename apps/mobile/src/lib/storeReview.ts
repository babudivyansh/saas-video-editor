import * as SecureStore from "expo-secure-store";
import * as StoreReview from "expo-store-review";

// Play in-app review (ANL-T3): asked after the 3rd clip someone saves, and at
// most once every 90 days. Play decides whether the sheet actually shows (it
// has its own quota) and never tells us, so this only limits how often we ask.

const KEY = "clipiro.review";
const AFTER_SAVES = 3;
const EVERY_MS = 90 * 24 * 60 * 60 * 1000;

type State = { saves: number; askedAt: number | null };

async function read(): Promise<State> {
  try {
    const raw = await SecureStore.getItemAsync(KEY);
    const s = raw ? (JSON.parse(raw) as Partial<State>) : {};
    return { saves: Number(s.saves) || 0, askedAt: typeof s.askedAt === "number" ? s.askedAt : null };
  } catch {
    return { saves: 0, askedAt: null };
  }
}

/** Call after clips were saved to the gallery. Never throws. */
export async function noteClipsSaved(count = 1, now = Date.now()): Promise<boolean> {
  try {
    const s = await read();
    s.saves += count;
    const due = s.saves >= AFTER_SAVES && (s.askedAt == null || now - s.askedAt >= EVERY_MS);
    let asked = false;
    if (due && (await StoreReview.isAvailableAsync()) && (await StoreReview.hasAction())) {
      await StoreReview.requestReview();
      s.askedAt = now;
      asked = true;
    }
    await SecureStore.setItemAsync(KEY, JSON.stringify(s));
    return asked;
  } catch {
    return false;
  }
}
