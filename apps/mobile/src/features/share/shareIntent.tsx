// Share-to-Clipiro (AUTO-T3, UI/UX plan §4.6). Android's share sheet lists
// Clipiro for one video or for text with a link (expo-share-intent, the
// SDK 57 line). Whatever was shared waits here until someone is signed in,
// then opens AutoClip, which checks it with the same rules as picking it there
// (file type and plan limits, or the app's link hosts, D3: no YouTube).
// Cold start and warm start both arrive through the same hook.

import { router, useRootNavigationState } from "expo-router";
import { useShareIntent, type ShareIntent } from "expo-share-intent";
import { useEffect } from "react";
import { create } from "zustand";

export type SharedInput =
  | { kind: "file"; uri: string; name: string; sizeBytes: number; mimeType: string; durationSec: number | null; width?: number; height?: number }
  | { kind: "link"; url: string; title: string | null }
  | { kind: "unsupported"; message: string };

export const useSharedInput = create<{ pending: SharedInput | null; set: (s: SharedInput | null) => void; take: () => SharedInput | null }>((set, get) => ({
  pending: null,
  set: (pending) => set({ pending }),
  take: () => {
    const p = get().pending;
    set({ pending: null });
    return p;
  },
}));

const URL_RE = /https?:\/\/\S+/i;

/** What a share intent means for AutoClip. */
export function fromShareIntent(s: ShareIntent): SharedInput | null {
  const file = s.files?.[0];
  if (file) {
    if (!file.mimeType?.startsWith("video/")) return { kind: "unsupported", message: "Share a video, or a link to one." };
    return {
      kind: "file",
      uri: file.path,
      name: file.fileName || "video.mp4",
      sizeBytes: file.size ?? 0,
      mimeType: file.mimeType,
      durationSec: file.duration ? file.duration / 1000 : null,
      width: file.width || undefined,
      height: file.height || undefined,
    };
  }
  const url = s.webUrl ?? URL_RE.exec(s.text ?? "")?.[0] ?? null;
  if (url) return { kind: "link", url: url.replace(/[)\].,]+$/, ""), title: s.meta?.title ?? null };
  if (s.text) return { kind: "unsupported", message: "That text has no link in it. Share a video, or a link to one." };
  return null;
}

/** Mounted once in the root layout. */
export function ShareIntentHandler({ signedIn }: { signedIn: boolean }) {
  const { hasShareIntent, shareIntent, resetShareIntent } = useShareIntent({ resetOnBackground: true });
  const navReady = !!useRootNavigationState()?.key;
  const pending = useSharedInput((s) => s.pending);

  // Keep what was shared (the intent itself is cleared), signed in or not.
  useEffect(() => {
    if (!hasShareIntent) return;
    const input = fromShareIntent(shareIntent);
    if (input) useSharedInput.getState().set(input);
    resetShareIntent();
  }, [hasShareIntent, shareIntent, resetShareIntent]);

  // Signed out: the sign-in screens show first; this runs once signed in.
  useEffect(() => {
    if (pending && signedIn && navReady) router.navigate("/create/autoclip");
  }, [pending, signedIn, navReady]);

  return null;
}
