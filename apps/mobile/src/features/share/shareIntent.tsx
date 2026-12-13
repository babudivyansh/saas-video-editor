// Share-to-Clipiro (AUTO-T3, UI/UX plan §4.6). Android's share sheet lists
// Clipiro for one video or for text with a link (our own native module,
// modules/share-intake, which copies the video off the main thread). Whatever was shared waits here until someone is signed in,
// then opens AutoClip, which checks it with the same rules as picking it there
// (file type and plan limits, or the app's link hosts, D3: no YouTube).
// A cold start is asked for on mount; a warm one announces itself.

import { router, useRootNavigationState } from "expo-router";
import { useEffect, useEffectEvent } from "react";
import { create } from "zustand";
import { useToast } from "@/components";
import ShareIntake, { type Shared } from "../../../modules/share-intake";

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
/** Bigger than any plan takes: refused by AutoClip's own check, without copying it first. */
const MAX_COPY_BYTES = 5 * 1024 ** 3;

/** What a share means for AutoClip. */
export function fromShared(s: Shared): SharedInput {
  if (s.type === "error") {
    return {
      kind: "unsupported",
      message: s.reason === "space" ? "Your phone is low on space. Free some up, then share the video again." : "We couldn’t open that file. Save it to your phone, then share it from there.",
    };
  }
  if (s.type === "file") {
    if (!s.mimeType.startsWith("video/")) return { kind: "unsupported", message: "Share a video, or a link to one." };
    return {
      kind: "file",
      uri: s.uri,
      name: s.name || "video.mp4",
      sizeBytes: s.sizeBytes,
      mimeType: s.mimeType,
      durationSec: s.durationMs ? s.durationMs / 1000 : null,
      width: s.width || undefined,
      height: s.height || undefined,
    };
  }
  const url = URL_RE.exec(s.text ?? "")?.[0];
  if (url) return { kind: "link", url: url.replace(/[)\].,]+$/, ""), title: s.title };
  return { kind: "unsupported", message: "That text has no link in it. Share a video, or a link to one." };
}

/** Mounted once in the root layout. */
export function ShareIntentHandler({ signedIn }: { signedIn: boolean }) {
  const toast = useToast();
  const navReady = !!useRootNavigationState()?.key;
  const pending = useSharedInput((s) => s.pending);

  // Keep what was shared, signed in or not.
  const receive = useEffectEvent(async () => {
    if (!ShareIntake) return;
    // Copying a long video takes a few seconds: say so rather than look stuck.
    const slow = setTimeout(() => toast("Getting your video…"), 700);
    try {
      const shared = await ShareIntake.take(MAX_COPY_BYTES);
      if (shared) useSharedInput.getState().set(fromShared(shared));
    } catch {
      useSharedInput.getState().set(fromShared({ type: "error", reason: "unreadable" }));
    } finally {
      clearTimeout(slow);
    }
  });
  useEffect(() => {
    void receive();
    const sub = ShareIntake?.addListener("onShared", () => void receive());
    return () => sub?.remove();
  }, []);

  // Signed out: the sign-in screens show first; this runs once signed in.
  useEffect(() => {
    if (pending && signedIn && navReady) router.navigate("/create/autoclip");
  }, [pending, signedIn, navReady]);

  return null;
}
