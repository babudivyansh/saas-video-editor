"use client";

// Cursor-anchored right-click menu for the main dashboard design system.
// Pair with useContextMenu() for the open/position state; renders via
// DropdownItem so context-menu and dropdown-menu rows look identical.

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";
import { DropdownItem } from "./Dropdown";
import { useMenuNav } from "./useMenuNav";

export { DropdownItem as ContextMenuItem };

interface ContextMenuState {
  x: number;
  y: number;
  data: unknown;
}

export function useContextMenu<T = unknown>() {
  const [state, setState] = useState<ContextMenuState | null>(null);

  const show = useCallback((e: React.MouseEvent, data?: T) => {
    e.preventDefault();
    e.stopPropagation();
    setState({ x: e.clientX, y: e.clientY, data });
  }, []);

  const close = useCallback(() => setState(null), []);

  return { open: !!state, x: state?.x ?? 0, y: state?.y ?? 0, data: state?.data as T | undefined, show, close };
}

interface ContextMenuProps {
  open: boolean;
  x: number;
  y: number;
  onClose: () => void;
  children: React.ReactNode;
  /** "editor": the video editor's own menu surface (its dark tokens, 30px rows). */
  surface?: "app" | "editor";
}

export function ContextMenu({ open, x, y, onClose, children, surface = "app" }: ContextMenuProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  useMenuNav(panelRef, open);

  useEffect(() => {
    if (!open) return;
    function onDown() { onClose(); }
    function onKey(e: KeyboardEvent) { if (e.key === "Escape") onClose(); }
    // Deferred so the click that opened the menu doesn't immediately close it.
    const t = setTimeout(() => {
      document.addEventListener("mousedown", onDown);
      document.addEventListener("contextmenu", onDown);
    }, 0);
    document.addEventListener("keydown", onKey);
    return () => {
      clearTimeout(t);
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("contextmenu", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, onClose]);

  // Keep the whole menu on screen, measured once it renders: the old fixed
  // 200×220 guess let taller menus (the editor's clip menu has nine rows)
  // run off the bottom when opened low on the screen, e.g. on the timeline.
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  useLayoutEffect(() => {
    // Measured again on every open (before paint), so a stale position from
    // the last open never shows.
    if (!open) return;
    const el = panelRef.current;
    const w = el?.offsetWidth ?? 200;
    const h = el?.offsetHeight ?? 220;
    const pad = 8;
    // Measuring the rendered menu is the only way to know its size.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setPos({
      left: Math.max(pad, Math.min(x, window.innerWidth - w - pad)),
      // Open upward from the cursor when there isn't room below.
      top: y + h + pad > window.innerHeight ? Math.max(pad, Math.min(y - h, window.innerHeight - h - pad)) : y,
    });
  }, [open, x, y]);

  if (typeof document === "undefined") return null;

  const style: React.CSSProperties = pos ?? {
    left: Math.min(x, window.innerWidth - 200),
    top: Math.min(y, window.innerHeight - 220),
    visibility: "hidden",
  };

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          ref={panelRef}
          role="menu"
          initial={{ opacity: 0, scale: 0.96 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, scale: 0.96 }}
          transition={{ duration: 0.1 }}
          style={style}
          className={
            surface === "editor"
              ? "clipiro-editor editor-menu editor-ctx fixed z-[150] max-h-[calc(100dvh-16px)] min-w-[12rem] overflow-y-auto"
              : "fixed z-[150] max-h-[calc(100dvh-16px)] overflow-y-auto min-w-[11rem] rounded-2xl border border-card-border bg-panel shadow-xl py-1"
          }
          // The menu is portaled to <body>, but React still bubbles its events
          // up the component tree to whatever rendered it. On the timeline
          // that's a clip whose onPointerDown starts a drag and captures the
          // pointer, so the click landed on the clip and no row ever fired.
          // Keydown is left alone: useMenuNav listens for it on document.
          onMouseDown={(e) => e.stopPropagation()}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
          onContextMenu={(e) => {
            e.preventDefault();
            e.stopPropagation();
          }}
        >
          {children}
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
