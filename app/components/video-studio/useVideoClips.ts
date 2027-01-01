"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { ClipView } from "@/lib/video-studio/view";

// The user's clips: history from the server plus live progress for any still
// being made. Progress lives in the database, so a reload, another tab or
// another device picks up the same clips.

const POLL_MS = 4000;
const ACTIVE = ["waiting", "creating", "saving"];
export const isActive = (c: ClipView) => ACTIVE.includes(c.stage);

export function mergeClips(current: ClipView[], incoming: ClipView[]): ClipView[] {
  const fresh = new Map(incoming.map((c) => [c.id, c]));
  const known = new Set(current.map((c) => c.id));
  const added = incoming.filter((c) => !known.has(c.id));
  // Signed links change on every read; keep a finished clip's link so its
  // <video> isn't reloaded while it plays.
  const kept = current.map((c) => { const n = fresh.get(c.id); return n ? (c.url && n.url ? { ...n, url: c.url } : n) : c; });
  return [...kept, ...added].sort((a, b) => b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id));
}

export function useVideoClips({ token, signedIn, onSettled }: { token: string | null; signedIn: boolean; onSettled: (clips: ClipView[]) => void }) {
  const [clips, setClips] = useState<ClipView[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const clipsRef = useRef(clips);
  useEffect(() => { clipsRef.current = clips; }, [clips]);
  const settledRef = useRef(onSettled);
  useEffect(() => { settledRef.current = onSettled; }, [onSettled]);

  const api = useCallback(async (path: string, init?: RequestInit) => {
    const res = await fetch(`/api/tools/video-studio${path}`, { ...init, credentials: "include", headers: { ...(init?.body ? { "Content-Type": "application/json" } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) } });
    return { ok: res.ok, status: res.status, data: await res.json().catch(() => ({})) as Record<string, unknown> };
  }, [token]);

  const load = useCallback(async (after?: string) => {
    setLoading(true);
    setLoadError(false);
    try {
      const r = await api(`/history${after ? `?cursor=${encodeURIComponent(after)}` : ""}`);
      if (!r.ok) throw new Error();
      setClips((c) => mergeClips(c, r.data.clips as ClipView[]));
      setCursor((r.data.nextCursor as string | null) ?? null);
    } catch {
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => { if (signedIn) void load(); else setLoading(false); }, [signedIn, load]);

  const activeKey = clips.filter(isActive).map((c) => c.id).join(",");
  useEffect(() => {
    if (!activeKey) return;
    let live = true;
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      try {
        const r = await api(`/jobs?ids=${activeKey.split(",").slice(0, 24).join(",")}`);
        if (live && r.ok) {
          const incoming = r.data.clips as ClipView[];
          const settled = incoming.filter((c) => !isActive(c) && clipsRef.current.some((x) => x.id === c.id && isActive(x)));
          setClips((c) => mergeClips(c, incoming));
          if (settled.length) settledRef.current(settled);
        }
      } catch { /* a dropped connection: try again on the next tick */ }
      if (live) timer = setTimeout(tick, document.hidden ? POLL_MS * 4 : POLL_MS);
    };
    timer = setTimeout(tick, POLL_MS);
    return () => { live = false; clearTimeout(timer); };
  }, [activeKey, api]);

  return {
    clips, loading, loadError, api,
    hasMore: !!cursor,
    loadMore: () => { if (cursor) void load(cursor); },
    reload: () => void load(),
    add: (c: ClipView[]) => setClips((x) => mergeClips(x, c)),
    remove: (id: string) => setClips((x) => x.filter((c) => c.id !== id)),
  };
}
