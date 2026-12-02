"use client";

// The editor's select (UI overhaul U0): replaces every native <select>, whose
// OS-drawn popup ignored the dark emerald theme. A portal-positioned listbox
// that opens below its trigger, or above when there is no room, with arrow /
// Enter / Escape keys and type-to-jump.

import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown } from "lucide-react";

export type DropdownOption<T extends string | number> = { value: T; label: string; hint?: string; disabled?: boolean };

export default function Dropdown<T extends string | number>({
  value,
  options,
  onChange,
  ariaLabel,
  icon,
  size = "sm",
  minWidth = 0,
  className = "",
  title,
}: {
  value: T;
  options: DropdownOption<T>[];
  onChange: (v: T) => void;
  ariaLabel: string;
  icon?: React.ReactNode;
  size?: "xs" | "sm";
  minWidth?: number;
  className?: string;
  title?: string;
}) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [pos, setPos] = useState<{ left: number; top: number; width: number } | null>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const current = options.find((o) => o.value === value);

  useLayoutEffect(() => {
    if (!open || !btnRef.current) return;
    const r = btnRef.current.getBoundingClientRect();
    const h = Math.min(320, options.length * 30 + 10);
    const width = Math.max(r.width, minWidth, 140);
    const below = r.bottom + 4 + h <= window.innerHeight - 8;
    setPos({
      left: Math.max(8, Math.min(r.left, window.innerWidth - width - 8)),
      top: below ? r.bottom + 4 : Math.max(8, r.top - 4 - h),
      width,
    });
  }, [open, options.length, minWidth]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!btnRef.current?.contains(t) && !listRef.current?.contains(t)) setOpen(false);
    };
    const onScroll = (e: Event) => {
      if (!listRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", onScroll);
    return () => {
      document.removeEventListener("mousedown", onDown);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", onScroll);
    };
  }, [open]);

  const openList = () => {
    setActive(Math.max(0, options.findIndex((o) => o.value === value)));
    setOpen(true);
  };

  const pick = (o: DropdownOption<T> | undefined) => {
    if (!o || o.disabled) return;
    onChange(o.value);
    setOpen(false);
    btnRef.current?.focus();
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!open) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        openList();
      }
      return;
    }
    if (e.key === "Escape") {
      e.preventDefault();
      setOpen(false);
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((i) => Math.min(options.length - 1, i + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((i) => Math.max(0, i - 1));
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      pick(options[active]);
    } else if (e.key === "Tab") {
      setOpen(false);
    } else if (e.key.length === 1) {
      const i = options.findIndex((o) => o.label.toLowerCase().startsWith(e.key.toLowerCase()));
      if (i >= 0) setActive(i);
    }
  };

  const h = size === "xs" ? "h-7 text-[11px]" : "h-8 text-xs";

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel}
        title={title ?? ariaLabel}
        onClick={() => (open ? setOpen(false) : openList())}
        onKeyDown={onKeyDown}
        className={`editor-focus inline-flex ${h} items-center gap-1.5 rounded-editor-sm border border-editor-border bg-editor-card px-2 font-medium text-editor-text transition-colors cursor-pointer hover:border-editor-border-strong ${
          open ? "border-editor-accent/60" : ""
        } ${className}`}
      >
        {icon && <span className="flex-shrink-0 text-editor-text-muted">{icon}</span>}
        <span className="truncate">{current?.label ?? String(value)}</span>
        <ChevronDown className={`h-3 w-3 flex-shrink-0 text-editor-text-faint transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open &&
        pos &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            ref={listRef}
            role="listbox"
            aria-label={ariaLabel}
            className="clipiro-editor editor-menu fixed z-[160] max-h-80 overflow-y-auto"
            style={{ left: pos.left, top: pos.top, width: pos.width }}
          >
            {options.map((o, i) => (
              <button
                key={String(o.value)}
                type="button"
                role="option"
                aria-selected={o.value === value}
                disabled={o.disabled}
                onMouseEnter={() => setActive(i)}
                onClick={() => pick(o)}
                className={`editor-menu-item ${i === active ? "bg-white/[0.06] text-editor-text" : ""}`}
              >
                <span className="flex w-3.5 flex-shrink-0 justify-center">{o.value === value && <Check className="h-3.5 w-3.5 text-editor-accent" />}</span>
                <span className="flex-1 truncate">{o.label}</span>
                {o.hint && <span className="text-[10.5px] text-editor-text-faint">{o.hint}</span>}
              </button>
            ))}
          </div>,
          document.body,
        )}
    </>
  );
}
