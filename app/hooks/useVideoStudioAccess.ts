"use client";
import { useEffect, useState } from "react";
import { clientAuthToken } from "@/lib/client-session";
import { VIDEO_STUDIO_LIVE } from "@/lib/video-studio/launch";

/** Whether to add Video Studio for this user before its public launch. After it, the tool is in every list already. */
export function useVideoStudioAccess(signedIn: boolean): boolean {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (VIDEO_STUDIO_LIVE || !signedIn) return;
    let stale = false;
    const token = clientAuthToken();
    fetch("/api/tools/video-studio/access", { credentials: "include", headers: token ? { Authorization: `Bearer ${token}` } : {} })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { open?: boolean } | null) => { if (!stale) setOpen(!!d?.open); })
      .catch(() => {});
    return () => { stale = true; };
  }, [signedIn]);
  return open && signedIn;
}
