"use client";

// Top-level editor workspace (UI overhaul U4): a 44px top bar, then rounded
// regions floating on the window colour, 4px apart — library | player |
// inspector on top, the timeline across the full width below, every split
// drag-resizable and remembered (store/layoutPrefs.ts). All panes read from
// the shared Zustand store; this component owns none of the document state.

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import dynamic from "next/dynamic";
import { ChevronLeft, Coins, Keyboard, User as UserIcon, LogOut, Undo2, Redo2, Search } from "lucide-react";
import { useAuth } from "@/app/components/AuthContext";
import { LAYOUT_LIMITS, TIMELINE_MAX_SHARE, useLayoutPrefs } from "./store/layoutPrefs";
import { useIsPhoneEditor } from "./hooks/useIsPhoneEditor";
import ResizeHandle from "./components/ui/ResizeHandle";
import { useModKey } from "./hooks/useModKey";
import { useEditorStore } from "./store/editorStore";
import { useAutosave } from "./hooks/useAutosave";
import { useProjectChanged } from "./hooks/useProjectChanged";
import { useKeyboardShortcuts } from "./hooks/useKeyboardShortcuts";
import SidebarTabs from "./components/SidebarTabs";
import PreviewStage from "./components/PreviewStage";
import EmptyProjectStart from "./components/EmptyProjectStart";
import PropertiesPanel from "./components/PropertiesPanel";
import Timeline, { timelineNaturalHeight } from "./components/timeline/Timeline";
// Conditionally rendered ({exportOpen && ...} below), but a static import
// still bundles it into the initial editor chunk regardless — React just
// doesn't mount it early. Dynamic import defers the actual code fetch too.
const ExportModal = dynamic(() => import("./components/ExportModal"), { ssr: false });
const CommandPalette = dynamic(() => import("./components/CommandPalette"), { ssr: false });
const ShortcutsSheet = dynamic(() => import("./components/ShortcutsSheet"), { ssr: false });
const SilenceDialog = dynamic(() => import("./components/SilenceDialog"), { ssr: false });
const VersionHistory = dynamic(() => import("./components/VersionHistory"), { ssr: false });
import { ExportSplitButton, TitleMenu } from "./components/header/HeaderMenus";
import SaveConflictBanner from "./components/SaveConflictBanner";
import { clientAuthToken } from "@/lib/client-session";
import { SaleAvatarFrame } from "@/app/components/sale/SaleAvatarFrame";
import { useSaleSeason } from "@/app/components/sale/useSaleSeason";
import { AskAiEditor } from "./components/AskAiEditor";

const SAVE_LABEL: Record<string, { text: string; dot: string }> = {
  saved: { text: "Saved", dot: "bg-emerald-500" },
  dirty: { text: "Unsaved changes", dot: "bg-amber-400" },
  saving: { text: "Saving…", dot: "bg-amber-400 animate-pulse" },
  error: { text: "Save failed", dot: "bg-red-500" },
  conflict: { text: "Not saved — pick a version", dot: "bg-red-500" },
};

/** Default timeline height before the person drags it. */
const TIMELINE_DEFAULT = LAYOUT_LIMITS.timeline.def;

export default function EditorShell() {
  const docIsEmpty = useEditorStore((s) => Object.values(s.doc.tracks).every((t) => t.length === 0));
  const isPhone = useIsPhoneEditor();
  const timelineHeight = useLayoutPrefs((s) => s.timelineHeight);
  const showEmptyTracks = useLayoutPrefs((s) => s.showEmptyTracks);
  const tracks = useEditorStore((s) => s.doc.tracks);
  // R4: never taller than its lanes need, so spare height goes to the player.
  const naturalHeight = Math.max(LAYOUT_LIMITS.timeline.min, timelineNaturalHeight(tracks, showEmptyTracks));
  const dockHeight = Math.min(timelineHeight ?? TIMELINE_DEFAULT, naturalHeight);
  const setTimelineHeight = useLayoutPrefs((s) => s.setTimelineHeight);
  // Region sizes live in localStorage; read them once mounted.
  useEffect(() => {
    void useLayoutPrefs.persist.rehydrate();
  }, []);
  const timelineRef = useRef<HTMLElement>(null);
  const saveState = useEditorStore((s) => s.saveState);
  const exportOpen = useEditorStore((s) => s.exportOpen);
  const undoAction = useEditorStore((s) => s.undoAction);
  const redoAction = useEditorStore((s) => s.redoAction);
  // Greyed out when there is nothing to undo / redo (they always looked live).
  const canUndo = useEditorStore((s) => s.history.past.length > 0);
  const canRedo = useEditorStore((s) => s.history.future.length > 0);
  const setPaletteOpen = useEditorStore((s) => s.setPaletteOpen);
  const setShortcutsOpen = useEditorStore((s) => s.setShortcutsOpen);
  const { user } = useAuth();
  const modKey = useModKey();

  useAutosave();
  useProjectChanged();
  useKeyboardShortcuts();
  useBalanceRefresh();

  const save = SAVE_LABEL[saveState];

  return (
    <div className="clipiro-editor flex h-[100dvh] flex-col overflow-hidden bg-editor-window font-sans text-editor-text">
      {/* Top bar: back + project title on the left, undo/redo and the
          command search in the middle, credits, Export and the account on
          the right. The canvas shape lives in the player's title bar. */}
      {/* Top bar, CapCut-style: home and history on the left, the project
          title truly centred (with its menu and save state), tools, credits,
          Export and the account on the right. */}
      <header className="relative z-40 grid h-12 flex-shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-2 px-2 md:px-3">
        <div className="flex min-w-0 items-center gap-1">
          <Link
            href="/dashboard"
            aria-label="Back to dashboard"
            title="Back to dashboard"
            className="editor-focus flex h-8 items-center gap-1.5 rounded-editor-sm pl-1 pr-2 text-editor-text-muted transition-colors hover:bg-white/5 hover:text-editor-text"
          >
            <ChevronLeft className="h-4 w-4" />
            <span className="flex h-7 w-7 items-center justify-center rounded-[7px] bg-[var(--primary)] text-[13px] font-extrabold text-editor-bg">C</span>
            <span className="hidden text-[13px] font-semibold text-editor-text lg:inline">Clipiro</span>
          </Link>
          <span aria-hidden="true" className="mx-1 hidden h-5 w-px bg-editor-border md:block" />
          <button type="button" onClick={undoAction} disabled={!canUndo} aria-label="Undo" title="Undo (Ctrl+Z)" className="editor-focus flex h-8 w-8 items-center justify-center rounded-editor-sm text-editor-text-muted transition-colors hover:bg-white/5 hover:text-editor-text disabled:pointer-events-none disabled:opacity-35"><Undo2 className="h-4 w-4" /></button>
          <button type="button" onClick={redoAction} disabled={!canRedo} aria-label="Redo" title="Redo (Ctrl+Y)" className="editor-focus max-md:hidden flex h-8 w-8 items-center justify-center rounded-editor-sm text-editor-text-muted transition-colors hover:bg-white/5 hover:text-editor-text disabled:pointer-events-none disabled:opacity-35"><Redo2 className="h-4 w-4" /></button>
        </div>

        <div className="flex min-w-0 items-center justify-center gap-2">
          <ProjectTitle />
          <span
            className="hidden items-center gap-1.5 whitespace-nowrap text-[11.5px] text-editor-text-faint sm:flex"
            aria-live="polite"
            title={save.text}
          >
            <span className={`h-1.5 w-1.5 rounded-full ${save.dot}`} />
            <span className="max-xl:sr-only">{save.text}</span>
          </span>
        </div>

        <div className="flex min-w-0 items-center justify-end gap-1.5">
          <button
            type="button"
            onClick={() => setPaletteOpen(true)}
            aria-label="Search or run a command"
            title={`Search or run a command (${modKey} K)`}
            className="editor-focus flex h-8 items-center gap-2 rounded-editor-sm px-2 text-[12.5px] text-editor-text-muted transition-colors hover:bg-white/5 hover:text-editor-text"
          >
            <Search className="h-4 w-4" />
            <kbd className="hidden rounded-[4px] border border-editor-border-strong px-1.5 py-px font-sans text-[11px] text-editor-text-faint xl:inline">{modKey} K</kbd>
          </button>
          <button
            type="button"
            onClick={() => setShortcutsOpen(true)}
            aria-label="Keyboard shortcuts"
            title="Keyboard shortcuts (?)"
            className="editor-focus hidden h-8 w-8 items-center justify-center rounded-editor-sm text-editor-text-muted transition-colors hover:bg-white/5 hover:text-editor-text md:flex"
          >
            <Keyboard className="h-4 w-4" />
          </button>
          {user && (
            <span className="ml-1 hidden items-center gap-1.5 whitespace-nowrap rounded-full bg-white/[0.05] px-2.5 py-1 text-[12px] text-editor-text-muted xl:inline-flex" title="Clip Minutes and AI credits left">
              <Coins className="h-3.5 w-3.5 text-editor-accent" aria-hidden="true" />
              <b className="font-semibold text-editor-text">{(user.minutes ?? 0).toLocaleString()}</b> min
              <span className="text-editor-text-faint">·</span>
              <b className="font-semibold text-editor-text">{(user.credits ?? 0).toLocaleString()}</b> credits
            </span>
          )}
          <AskAiEditor />
          <span aria-hidden="true" className="mx-1 hidden h-5 w-px bg-editor-border md:block" />
          <ExportSplitButton title="captions" />
          <ProfileChip />
        </div>
      </header>

      <SaveConflictBanner />

      {/* Workspace. Desktop: [library | player | inspector] over the
          timeline, each a rounded region with a 4px gutter that resizes the
          split. Phone: the player, the timeline and a bottom tool bar. */}
      <div className="flex min-h-0 flex-1 flex-col px-1 pb-1 max-md:p-0">
        {/* On a phone this row dissolves (contents) so the bottom tool bar
            (order-last) lands under the timeline. */}
        <div className="flex min-h-0 flex-1 max-md:contents">
          <SidebarTabs />
          <main aria-label="Player" className="editor-region flex min-h-0 min-w-0 flex-1 flex-col max-md:rounded-none max-md:border-0">
            {docIsEmpty ? (
              <div className="editor-scroll flex min-h-0 flex-1 flex-col items-center overflow-y-auto bg-editor-stage p-3 md:p-5">
                <EmptyProjectStart />
              </div>
            ) : (
              <PreviewStage />
            )}
          </main>
          <PropertiesPanel />
        </div>
        {!isPhone && (
          <ResizeHandle
            direction="y"
            invert
            label="Resize timeline"
            getSize={() => timelineRef.current?.getBoundingClientRect().height ?? TIMELINE_DEFAULT}
            onResize={(h) => setTimelineHeight(Math.min(h, window.innerHeight * TIMELINE_MAX_SHARE))}
            onReset={() => setTimelineHeight(null)}
            className="w-full"
          />
        )}
        <section
          ref={timelineRef}
          aria-label="Timeline"
          className="editor-region flex-shrink-0 max-md:h-44 max-md:rounded-none max-md:border-x-0"
          style={
            isPhone
              ? undefined
              : { height: `min(${dockHeight}px, ${TIMELINE_MAX_SHARE * 100}dvh, calc(100dvh - 48px - 260px))` }
          }
        >
          <Timeline />
        </section>
      </div>

      {exportOpen && <ExportModal />}
      <CommandPalette />
      <ShortcutsSheet />
      <SilenceDialog />
      <VersionHistory />
    </div>
  );
}

/** Calls that can spend credits or Clip Minutes (job status polls are left out). */
const PAID_CALL = /\/api\/editor\/(ai(?!\/jobs\/)[^?]*|ai-text|ai-ideas|render|stock\/import)(\?|$)/;

/**
 * Keeps the header's minutes and credits current. They were read once at
 * load, so an AI action or an export left the old balance on screen. Watches
 * finished requests to the paying endpoints and refetches the account,
 * debounced, without touching every caller.
 */
function useBalanceRefresh() {
  const { refreshUser } = useAuth();
  const refresh = useRef(refreshUser);
  useEffect(() => {
    refresh.current = refreshUser;
  }, [refreshUser]);
  useEffect(() => {
    if (typeof PerformanceObserver === "undefined") return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const obs = new PerformanceObserver((list) => {
      const hit = list.getEntries().some((e) => {
        try {
          return PAID_CALL.test(new URL(e.name).pathname);
        } catch {
          return false;
        }
      });
      if (!hit) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => void refresh.current(), 1500);
    });
    try {
      obs.observe({ type: "resource", buffered: false });
    } catch {
      return;
    }
    return () => {
      obs.disconnect();
      if (timer) clearTimeout(timer);
    };
  }, []);
}

function ProjectTitle() {
  const projectId = useEditorStore((s) => s.projectId);
  const [title, setTitle] = React.useState("Untitled project");
  const [loaded, setLoaded] = React.useState(false);
  // The last title the server has; Escape goes back to it and an unchanged
  // blur sends nothing.
  const saved = React.useRef("Untitled project");

  React.useEffect(() => {
    if (!projectId || loaded) return;
    const token = clientAuthToken();
    fetch(`/api/projects/${projectId}`, { headers: { Authorization: `Bearer ${token}` } })
      .then((r) => r.json())
      .then((d) => {
        if (d.project?.title) {
          setTitle(d.project.title);
          saved.current = d.project.title;
        }
        setLoaded(true);
      })
      .catch(() => setLoaded(true));
  }, [projectId, loaded]);

  const commit = () => {
    if (!projectId) return;
    const next = title.trim() || "Untitled project";
    if (next !== title) setTitle(next);
    if (next === saved.current) return;
    saved.current = next;
    const token = clientAuthToken();
    fetch(`/api/projects/${projectId}`, {
      method: "PATCH",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ title: next }),
    }).catch(() => {});
  };

  return (
    <span className="flex min-w-0 items-center">
    <input
      id="editor-project-title"
      value={title}
      onChange={(e) => setTitle(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") (e.target as HTMLInputElement).blur();
        else if (e.key === "Escape") {
          // Cancel: restore the saved title before the blur commits.
          e.preventDefault();
          const el = e.target as HTMLInputElement;
          el.value = saved.current;
          setTitle(saved.current);
          el.blur();
        }
      }}
      className="w-32 truncate rounded-editor-sm border border-transparent bg-transparent px-2 py-1 text-center text-[13.5px] font-semibold tracking-tight text-editor-text outline-none transition-colors hover:border-editor-border focus:border-editor-accent md:w-56"
      aria-label="Project title"
    />
    <TitleMenu titleInputId="editor-project-title" title={title} />
    </span>
  );
}

/** Account avatar + dropdown — mirrors the pattern already used by the
 *  dashboard's own SidebarAccount.tsx (avatar button, click-outside-to-close
 *  ref, always-mounted panel that fades/scales), retheme'd with editor
 *  tokens rather than inventing a new dropdown mechanism. */
function ProfileChip() {
  const saleSeason = useSaleSeason();
  const { user, signOut } = useAuth();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function onDown(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key !== "Escape") return;
      setOpen(false);
      ref.current?.querySelector<HTMLButtonElement>("button")?.focus();
    }
    if (open) {
      document.addEventListener("mousedown", onDown);
      document.addEventListener("keydown", onKey);
    }
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  if (!user) return null;
  const initial = (user.name?.[0] ?? user.email?.[0] ?? "?").toUpperCase();

  const avatarButton = (
    <button
      type="button"
      onClick={() => setOpen((p) => !p)}
      title="Account"
      aria-label="Account menu"
      aria-haspopup="menu"
      aria-expanded={open}
      className={`relative flex ${saleSeason ? "h-full w-full focus-visible:-outline-offset-2" : "h-8 w-8"} flex-shrink-0 items-center justify-center overflow-hidden rounded-full text-xs font-bold text-white select-none transition-opacity hover:opacity-90 cursor-pointer`}
      style={{ backgroundImage: "linear-gradient(135deg, var(--editor-accent), var(--editor-accent-hover))" }}
    >
      {user.avatarUrl ? <Image src={user.avatarUrl} alt="" fill sizes="32px" className="object-cover" /> : initial}
    </button>
  );

  return (
    // `flex` stops the inline-block frame adding a text line's height; the
    // padding keeps the ornament's string clear of the window's top edge.
    <div ref={ref} className={`relative max-md:hidden ${saleSeason ? "flex" : ""} ${saleSeason === "christmas" ? "pt-1" : ""}`}>
      {saleSeason ? (
        <SaleAvatarFrame season={saleSeason} size={32} initials={user.avatarUrl ? undefined : initial} initialsColor="#fff">
          {avatarButton}
        </SaleAvatarFrame>
      ) : avatarButton}

      <div
        className={`absolute top-full right-0 z-30 mt-2 w-56 origin-top-right overflow-hidden rounded-editor-lg border border-editor-border bg-editor-elevated shadow-editor-lg transition-all duration-150 ease-out ${
          open ? "visible translate-y-0 scale-100 opacity-100" : "invisible pointer-events-none -translate-y-1 scale-95 opacity-0"
        }`}
      >
        <div className="border-b border-editor-border px-3.5 py-3">
          <p className="truncate text-sm font-semibold text-editor-text">{user.name || "User"}</p>
          <p className="truncate text-xs text-editor-text-muted">{user.email}</p>
        </div>
        <div className="py-1">
          <Link
            href="/dashboard/settings/profile"
            onClick={() => setOpen(false)}
            className="flex items-center gap-2.5 px-3.5 py-2 text-xs text-editor-text-muted transition-colors hover:bg-editor-card hover:text-editor-text"
          >
            <UserIcon className="h-3.5 w-3.5" /> My Account
          </Link>
        </div>
        <div className="border-t border-editor-border py-1">
          <button
            onClick={() => {
              setOpen(false);
              signOut();
            }}
            className="flex w-full items-center gap-2.5 px-3.5 py-2 text-xs text-red-400 transition-colors hover:bg-red-500/10 cursor-pointer"
          >
            <LogOut className="h-3.5 w-3.5" /> Sign out
          </button>
        </div>
      </div>
    </div>
  );
}
