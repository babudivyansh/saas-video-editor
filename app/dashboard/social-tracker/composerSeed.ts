// What Clipiro AI hands the composer: a caption it wrote, or a time it
// suggested. Through sessionStorage, not the address, so a caption doesn't end
// up in the browser's history or our logs.

export interface ComposerSeed {
  caption?: string;
  hashtags?: string[];
  /** ISO time. */
  at?: string;
}

const KEY = "clipiro:composerSeed";

export function saveComposerSeed(seed: ComposerSeed): void {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(seed));
  } catch { /* blocked storage: the composer just opens empty */ }
}

/** Reads it without removing it: React may run a state initialiser twice. */
export function readComposerSeed(): ComposerSeed | null {
  if (typeof window === "undefined") return null;
  try {
    const seed = JSON.parse(sessionStorage.getItem(KEY) ?? "null") as ComposerSeed | null;
    if (!seed || typeof seed !== "object") return null;
    // A time that has passed since it was suggested is no use to anyone.
    if (seed.at && !(new Date(seed.at).getTime() > Date.now())) delete seed.at;
    return seed;
  } catch {
    return null;
  }
}

export function clearComposerSeed(): void {
  try {
    sessionStorage.removeItem(KEY);
  } catch { /* nothing to clear */ }
}
