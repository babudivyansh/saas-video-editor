"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/app/components/AuthContext";
import { useOpenPlans } from "@/app/components/billing/BillingOverlayContext";
import { trackFunnel } from "@/app/components/billing/trackFunnel";
import { blockedDetail } from "@/lib/video-studio/events";
import { useStepHistory } from "@/app/hooks/useStepHistory";
import type { ProjectView } from "@/lib/video-studio/projects";
import { isBusy, useLongVideo, type StudioApi } from "./useLongVideo";

// Everything a 30 or 45-second video can be told to do, shared by Long video
// and News: list, open, write, make scenes, join, open elsewhere.

export interface ProjectItem { id: string; type: string; title: string; targetSeconds: number; status: string; createdAt: string }

export function useProjectActions({ api, type, param }: {
  api: StudioApi;
  /** Which videos to list. */
  type: string;
  /** The address parameter a notification opens this kind of video with. */
  param: string;
}) {
  const { user, token, refreshUser } = useAuth();
  const openPlans = useOpenPlans();
  const router = useRouter();
  const [list, setList] = useState<ProjectItem[] | null>(null);
  const [listFailed, setListFailed] = useState(false);
  const [working, setWorking] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [announce, setAnnounce] = useState("");
  const attempt = useRef<{ key: string; of: string } | null>(null);
  const balance = user?.credits ?? 0;

  const onChange = useCallback((before: ProjectView, after: ProjectView) => {
    if (before.stage === after.stage) return;
    if (before.stage === "making" && !isBusy(after)) {
      const problems = after.scenes.filter((s) => s.problem).length;
      setAnnounce(problems ? `${problems} ${problems === 1 ? "scene" : "scenes"} didn't work; the credits are back.` : "Your scenes are ready.");
      void refreshUser();
    }
    if (before.stage === "joining") setAnnounce(after.stage === "done" ? "Your video is ready." : "The scenes weren't joined.");
  }, [refreshUser]);
  const long = useLongVideo({ api, onChange, onError: setError });
  const { project, scenes, open, accept, flush, reload } = long;
  const busy = isBusy(project);

  const loadList = useCallback(async () => {
    setListFailed(false);
    const r = await api("/projects").catch(() => null);
    if (r?.ok) setList((r.data.projects as ProjectItem[]).filter((p) => p.type === type));
    else setListFailed(true);
  }, [api, type]);
  const openById = useCallback(async (id: string) => {
    setWorking("open");
    setError(null);
    const r = await api(`/projects/${id}`).catch(() => null);
    setWorking(null);
    if (r?.ok) open(r.data.project as ProjectView);
    else setError((r?.data.error as string) || "That video didn't open. Try again.");
  }, [api, open]);
  const signedIn = !!user;
  useEffect(() => {
    if (!signedIn) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loads the list from the server
    void loadList();
    // From a notification: open that video straight away, once.
    const url = new URL(window.location.href);
    const id = url.searchParams.get(param);
    if (!id) return;
    url.searchParams.delete(param);
    window.history.replaceState(window.history.state, "", url);
    void openById(id);
  }, [signedIn, loadList, openById, param]);

  const close = () => { long.close(); setError(null); void loadList(); };
  useStepHistory(project ? 2 : 1, (target) => {
    if (target !== 1 || working) return false; // scenes being made carry on without the page
    close();
  });

  const mode = type === "news" ? "news" as const : "long" as const;
  function refused(data: Record<string, unknown>, fallback: string) {
    if (data.code && data.code !== "price_changed") trackFunnel({ type: "video_studio", action: "blocked", mode, detail: blockedDetail(data.code) });
    if (data.code === "plan_required") openPlans();
    if (data.code === "insufficient_credits") void refreshUser();
    setError((data.error as string) || fallback);
  }
  /** Runs one request with its button busy, and says so when the connection drops. */
  async function run(name: string, dropped: string, job: () => Promise<void>) {
    if (working) return;
    setWorking(name);
    setError(null);
    try { await job(); } catch { setError(dropped); } finally { setWorking(null); }
  }

  const write = (body: object, done: string) => run("write", "The connection dropped. Try again.", async () => {
    const r = await api("/projects", { method: "POST", body: JSON.stringify(body) });
    if (!r.ok) { refused(r.data, "It wasn't written. Try again."); return; }
    open(r.data.project as ProjectView);
    setAnnounce(done);
    window.scrollTo({ top: 0 });
  });

  function make(credits: number, sceneId?: string, extra?: object) {
    if (!project) return Promise.resolve();
    if (balance < credits) { setError(`You need ${credits} credits and have ${balance}.`); return Promise.resolve(); }
    return run("make", "The connection dropped. Try again; you won't be charged twice.", async () => {
      if (!(await flush())) return;
      // Same request, same key: pressing again after a dropped connection can't charge twice.
      const of = JSON.stringify([project.id, sceneId, credits, scenes, extra]);
      if (attempt.current?.of !== of) attempt.current = { key: crypto.randomUUID(), of };
      const r = await api(`/projects/${project.id}/make`, { method: "POST", body: JSON.stringify({ ...extra, sceneId, idempotencyKey: attempt.current.key, expectedCredits: credits }) });
      if (r.status < 500) attempt.current = null;
      if (!r.ok) { refused(r.data, "The scenes weren't started. Try again."); await reload(); return; }
      accept(r.data.project as ProjectView);
      setAnnounce(sceneId ? "Making a new take." : "Making your scenes.");
      void refreshUser();
    });
  }

  const join = () => run("join", "The connection dropped. Try again.", async () => {
    if (!project || !(await flush())) return;
    const r = await api(`/projects/${project.id}/join`, { method: "POST" });
    if (r.ok) accept(r.data.project as ProjectView);
    else refused(r.data, "The scenes weren't joined. Try again.");
  });

  const cancel = (jobId: string) => run("cancel", "The scene wasn't cancelled. Check your connection.", async () => {
    const r = await api(`/jobs/${jobId}`, { method: "DELETE" });
    if (!r.ok) setError((r.data.error as string) || "The scene wasn't cancelled.");
    await reload();
    void refreshUser();
  });

  const finish = (jobId: string, credits: number) => {
    if (balance < credits) { setError(`You need ${credits} credits and have ${balance}.`); return Promise.resolve(); }
    return run("make", "The connection dropped. Reload the page to see whether it started.", async () => {
      const r = await api(`/jobs/${jobId}/finish`, { method: "POST", body: JSON.stringify({ expectedCredits: credits }) });
      if (!r.ok) refused(r.data, "The 1080p version wasn't started.");
      await reload();
      void refreshUser();
    });
  };

  const openIn = (where: "captions" | "editor") => run(where, "It didn't open. Try again.", async () => {
    if (!project) return;
    if (where === "editor") {
      const r = await api(`/projects/${project.id}/to-editor`, { method: "POST" });
      if (!r.ok) { refused(r.data, "It didn't open. Try again."); return; }
      trackFunnel({ type: "video_studio", action: "used", mode, detail: "editor" });
      router.push(`/dashboard/editor?projectId=${r.data.editorProjectId as string}`);
      return;
    }
    const res = await fetch("/api/captions/projects", { method: "POST", credentials: "include", headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify({ assetId: project.result!.assetId, aspect: "original", durationSec: project.targetSeconds }) });
    const data = await res.json().catch(() => ({})) as { projectId?: string; error?: string };
    if (!res.ok || !data.projectId) { setError(data.error || "It didn't open. Try again."); return; }
    trackFunnel({ type: "video_studio", action: "used", mode, detail: "captions" });
    router.push(`/dashboard/captions/${data.projectId}?step=edit`);
  });

  async function remove(id: string) {
    const r = await api(`/projects/${id}`, { method: "DELETE" }).catch(() => null);
    if (r?.ok) setList((l) => l?.filter((x) => x.id !== id) ?? null);
    else setError((r?.data.error as string) || "The video wasn't removed. Try again.");
  }

  return { ...long, user, balance, openPlans, busy, list, listFailed, loadList, openById, close, working, error, setError, announce, write, make, join, cancel, finish, openIn, remove };
}
