"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { ProjectView } from "@/lib/video-studio/projects";
import type { Scene } from "@/lib/video-studio/project";

// One open long video. The server owns what has been made for each scene; the
// page owns the list being edited and saves it shortly after each change.

const POLL_MS = 4000;
const SAVE_MS = 700;

export type StudioApi = (path: string, init?: RequestInit) => Promise<{ ok: boolean; status: number; data: Record<string, unknown> }>;

export const isBusy = (p: ProjectView | null) => p?.stage === "making" || p?.stage === "joining";
const editable = (s: Scene): Scene => ({ id: s.id, seconds: s.seconds, prompt: s.prompt, assetId: s.assetId });

export function useLongVideo({ api, onChange, onError }: { api: StudioApi; onChange: (before: ProjectView, after: ProjectView) => void; onError: (text: string) => void }) {
  const [project, setProject] = useState<ProjectView | null>(null);
  const [scenes, setScenes] = useState<Scene[]>([]);
  const latest = useRef<{ project: ProjectView | null; scenes: Scene[] }>({ project: null, scenes: [] });
  const unsaved = useRef(false);
  /** Goes up with every edit, so a read that began before one can't undo it. */
  const edits = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const handlers = useRef({ onChange, onError });
  useEffect(() => { handlers.current = { onChange, onError }; }, [onChange, onError]);

  const accept = useCallback((next: ProjectView) => {
    const before = latest.current.project;
    latest.current.project = next;
    setProject(next);
    if (!unsaved.current) {
      latest.current.scenes = next.scenes.map(editable);
      setScenes(latest.current.scenes);
    }
    if (before && before.id === next.id) handlers.current.onChange(before, next);
  }, []);

  /** Save the edited list now. False when the server refused it. */
  const flush = useCallback(async (): Promise<boolean> => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    const { project: p, scenes: list } = latest.current;
    if (!p || !unsaved.current) return true;
    unsaved.current = false;
    const r = await api(`/projects/${p.id}`, { method: "PATCH", body: JSON.stringify({ scenes: list }) }).catch(() => null);
    if (r?.ok) {
      // Typed more while it was saving: keep those words, they save next.
      if (latest.current.project?.id === p.id) accept(r.data.project as ProjectView);
      return true;
    }
    unsaved.current = true;
    handlers.current.onError((r?.data.error as string) || "Your changes weren't saved. Check your connection.");
    return false;
  }, [api, accept]);

  const edit = useCallback((change: (s: Scene[]) => Scene[]) => {
    latest.current.scenes = change(latest.current.scenes);
    unsaved.current = true;
    edits.current++;
    setScenes(latest.current.scenes);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void flush(), SAVE_MS);
  }, [flush]);

  const open = useCallback((p: ProjectView) => {
    unsaved.current = false;
    latest.current = { project: null, scenes: [] };
    accept(p);
  }, [accept]);

  const close = useCallback(() => {
    void flush();
    latest.current.project = null;
    setProject(null);
  }, [flush]);

  const reload = useCallback(async () => {
    const id = latest.current.project?.id;
    if (!id) return;
    const from = edits.current;
    const r = await api(`/projects/${id}`);
    if (r.ok && edits.current === from && latest.current.project?.id === id) accept(r.data.project as ProjectView);
  }, [api, accept]);

  const busyId = isBusy(project) ? project!.id : null;
  useEffect(() => {
    if (!busyId) return;
    let live = true;
    let t: ReturnType<typeof setTimeout>;
    const tick = async () => {
      await reload().catch(() => { /* a dropped connection: the next tick tries again */ });
      if (live) t = setTimeout(tick, document.hidden ? POLL_MS * 4 : POLL_MS);
    };
    t = setTimeout(tick, POLL_MS);
    return () => { live = false; clearTimeout(t); };
  }, [busyId, reload]);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  return { project, scenes, edit, flush, open, close, accept, reload };
}
