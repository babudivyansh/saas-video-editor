"use client";

// The video attached to the next message: uploaded through the Assets
// library's own uploader, so it lands in Assets and follows the plan's limits.
// Held by AssistantProvider, so closing the overlay doesn't stop the upload.

import { useCallback, useState } from "react";
import { useUploadQueue } from "@/app/dashboard/assets/hooks/useUploadQueue";
import { useAuth } from "@/app/components/AuthContext";
import { overPlanLimit, readVideoDuration, sourceDurationError, sourceFileError, sourceRefusal } from "@/lib/autoclip-source";
import { trackRefusal } from "@/app/components/billing/trackFunnel";

export interface Attachment {
  name: string;
  state: "checking" | "uploading" | "processing" | "ready" | "failed" | "refused";
  progress: number;
  error: string | null;
  /** Refused by the plan's size or length limit: a bigger plan would take it. */
  overPlan: boolean;
  assetId: string | null;
}
export interface AttachmentApi {
  view: Attachment | null;
  pick: (file: File) => Promise<void>;
  retry: () => void;
  /** Takes it off the message. An upload still going is stopped; a finished one stays in Assets. */
  clear: () => void;
}

type Picked = { name: string; itemId?: string; error?: string; overPlan?: boolean };

export function useAttachment(): AttachmentApi {
  const { items, addFiles, cancel, dismiss, retry: again } = useUploadQueue();
  const tier = useAuth().user?.tier;
  const [picked, setPicked] = useState<Picked | null>(null);

  const drop = useCallback(
    (p: Picked | null) => {
      const item = items.find((i) => i.id === p?.itemId);
      if (!item) return;
      if (item.status === "uploading" || item.status === "paused") cancel(item.id);
      dismiss(item.id);
    },
    [items, cancel, dismiss],
  );

  const pick = useCallback(
    async (file: File) => {
      drop(picked);
      const fileError = sourceFileError(file, tier);
      if (fileError) {
        trackRefusal("assistant", sourceRefusal(file, null, tier));
        return setPicked({ name: file.name, error: fileError, overPlan: overPlanLimit(file, null, tier) });
      }
      setPicked({ name: file.name });
      // Before a byte goes up: an hour's upload that AutoClip then refuses is the worst way to find out.
      const sec = await readVideoDuration(file);
      const durationError = sourceDurationError(sec, tier);
      if (durationError) {
        trackRefusal("assistant", sourceRefusal(null, sec, tier), sec);
        return setPicked({ name: file.name, error: durationError, overPlan: overPlanLimit(null, sec, tier) });
      }
      const [itemId] = await addFiles([file]);
      setPicked({ name: file.name, itemId });
    },
    [drop, picked, tier, addFiles],
  );

  const clear = useCallback(() => {
    drop(picked);
    setPicked(null);
  }, [drop, picked]);
  const retry = useCallback(() => {
    if (picked?.itemId) again(picked.itemId);
  }, [picked, again]);

  let view: Attachment | null = null;
  if (picked) {
    const base = { name: picked.name, progress: 0, error: null, overPlan: false, assetId: null };
    const item = items.find((i) => i.id === picked.itemId);
    if (picked.error) view = { ...base, state: "refused", error: picked.error, overPlan: picked.overPlan ?? false };
    else if (!item) view = { ...base, state: "checking" };
    else if (item.status === "uploading" || item.status === "paused") view = { ...base, state: "uploading", progress: item.progress };
    else if (item.status === "processing") view = { ...base, state: "processing", progress: 100 };
    else if ((item.status === "done" || item.status === "duplicate") && item.asset) view = { ...base, state: "ready", progress: 100, assetId: item.asset.id };
    else view = { ...base, state: "failed", error: item.error ?? null, overPlan: item.planLimit ?? false };
  }
  return { view, pick, retry, clear };
}
