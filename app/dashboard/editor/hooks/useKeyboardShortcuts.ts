"use client";

// Global editor shortcuts. Skipped while any input/textarea is focused so
// typing in the text panel or title field never triggers timeline actions.
// space = play/pause · S = split · Delete = remove · Ctrl+Z / Ctrl+Y = undo/redo
// Ctrl+C = copy · Ctrl+D = duplicate · Ctrl+V = paste at playhead
// ←/→ = nudge playhead one frame (1/30s), with shift = 1s · Home/End = start/end
// Ctrl+K = command bar (works while typing too) · ? = shortcuts sheet

import { useTimelineUi } from "../store/layoutPrefs";
import { ZOOM_FIT_EVENT } from "../components/timeline/geometry";
import { useEffect } from "react";
import { useEditorStore } from "../store/editorStore";
import { docDuration } from "@/lib/editor/doc-utils";

const FRAME = 1 / 30;

export function useKeyboardShortcuts() {
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      const s = useEditorStore.getState();

      // Ctrl/Cmd+K works everywhere, including while typing — it's how you
      // get to the command bar from the title or a text field.
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "k") {
        e.preventDefault();
        s.setPaletteOpen(!s.paletteOpen);
        return;
      }

      const target = e.target as HTMLElement;
      if (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable) return;
      // While the command bar or a dialog is open its own keys win.
      if (s.paletteOpen || s.shortcutsOpen || s.exportOpen || s.silenceOpen || s.historyOpen) return;

      if (e.key === "?") {
        e.preventDefault();
        s.setShortcutsOpen(true);
        return;
      }

      // Holding a key down auto-repeats; only the playhead nudges should.
      if (e.repeat && e.key !== "ArrowLeft" && e.key !== "ArrowRight") {
        if (e.code === "Space") e.preventDefault(); // still no page scroll
        return;
      }

      if (e.code === "Space") {
        e.preventDefault();
        s.setPlaying(!s.playing);
      } else if (!e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey && (e.key === "b" || e.key === "B")) {
        // Blade tool: a click on a clip cuts it there (V returns to select).
        e.preventDefault();
        const ui = useTimelineUi.getState();
        ui.setTool(ui.tool === "blade" ? "select" : "blade");
      } else if (!e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey && (e.key === "v" || e.key === "V")) {
        e.preventDefault();
        useTimelineUi.getState().setTool("select");
      } else if (e.shiftKey && !e.ctrlKey && !e.metaKey && (e.key === "z" || e.key === "Z")) {
        // Fit the whole edit in the timeline view.
        e.preventDefault();
        window.dispatchEvent(new Event(ZOOM_FIT_EVENT));
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "g") {
        e.preventDefault();
        if (e.shiftKey) s.ungroupSelected();
        else s.groupSelected();
      } else if ((e.ctrlKey || e.metaKey) && (e.key === "s" || e.key === "S")) {
        // Ctrl+S used to fall through to Split. The project autosaves; just
        // keep the browser's "Save page" dialog from opening.
        e.preventDefault();
      } else if (!e.altKey && (e.key === "s" || e.key === "S")) {
        e.preventDefault();
        s.splitAtPlayhead();
      } else if (!e.ctrlKey && !e.metaKey && !e.altKey && (e.key === "q" || e.key === "Q")) {
        e.preventDefault();
        s.trimSelectedAtPlayhead("left");
      } else if (!e.ctrlKey && !e.metaKey && !e.altKey && (e.key === "w" || e.key === "W")) {
        e.preventDefault();
        s.trimSelectedAtPlayhead("right");
      } else if (!e.ctrlKey && !e.metaKey && !e.altKey && (e.key === "m" || e.key === "M")) {
        e.preventDefault();
        s.toggleMarker();
      } else if (e.altKey && !e.ctrlKey && !e.metaKey && e.code === "KeyX") {
        e.preventDefault();
        s.clearRange();
      } else if (!e.ctrlKey && !e.metaKey && !e.altKey && (e.key === "i" || e.key === "I")) {
        e.preventDefault();
        s.markRange("in");
      } else if (!e.ctrlKey && !e.metaKey && !e.altKey && (e.key === "o" || e.key === "O")) {
        e.preventDefault();
        s.markRange("out");
      } else if (!e.ctrlKey && !e.metaKey && !e.altKey && (e.key === "n" || e.key === "N")) {
        e.preventDefault();
        s.toggleSnap();
      } else if (!e.ctrlKey && !e.metaKey && !e.altKey && (e.key === "k" || e.key === "K")) {
        e.preventDefault();
        s.setPlaying(false);
      } else if (!e.ctrlKey && !e.metaKey && !e.altKey && (e.key === "l" || e.key === "L")) {
        e.preventDefault();
        s.setPlaying(true);
      } else if (!e.ctrlKey && !e.metaKey && !e.altKey && (e.key === "j" || e.key === "J")) {
        // No reverse playback in the browser preview: J steps back a second.
        e.preventDefault();
        s.setCurrentTime(s.currentTime - 1);
      } else if ((e.key === "Delete" || e.key === "Backspace") && e.shiftKey) {
        e.preventDefault();
        s.rippleDeleteSelected();
      } else if (e.key === "Delete" || e.key === "Backspace") {
        e.preventDefault();
        s.deleteSelected();
      } else if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === "z") {
        e.preventDefault();
        s.undoAction();
      } else if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === "y" || (e.shiftKey && e.key.toLowerCase() === "z"))) {
        e.preventDefault();
        s.redoAction();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "c") {
        e.preventDefault();
        s.copySelected();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "d") {
        e.preventDefault();
        s.duplicateSelected();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "v") {
        e.preventDefault();
        s.pasteAtPlayhead();
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        s.setCurrentTime(s.currentTime - (e.shiftKey ? 1 : FRAME));
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        s.setCurrentTime(s.currentTime + (e.shiftKey ? 1 : FRAME));
      } else if (e.key === "Home") {
        e.preventDefault();
        s.setCurrentTime(0);
      } else if (e.key === "End") {
        e.preventDefault();
        s.setCurrentTime(docDuration(s.doc));
      }
    }

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);
}
