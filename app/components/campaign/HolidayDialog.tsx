"use client";

// The popup shell the holiday extras share: dims the page, closes on Escape or
// a click outside, keeps Tab inside and gives focus back afterwards.

import { useEffect, useRef } from "react";
import s from "./holiday.module.css";

export function HolidayDialog({ label, onClose, className = "", children }: {
  label: string;
  onClose: () => void;
  className?: string;
  children: React.ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  useEffect(() => { close.current = onClose; }, [onClose]);
  useEffect(() => {
    const back = document.activeElement as HTMLElement | null;
    box.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { close.current(); return; }
      if (e.key !== "Tab" || !box.current) return;
      const items = [...box.current.querySelectorAll<HTMLElement>("a[href], button:not([disabled]), input:not([disabled])")];
      if (!items.length) return;
      const first = items[0], last = items[items.length - 1], at = document.activeElement;
      if (e.shiftKey && (at === first || at === box.current)) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && at === last) { e.preventDefault(); first.focus(); }
    };
    window.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
      back?.focus?.();
    };
  }, []);
  return (
    <div className="fixed inset-0 z-[96] flex items-center justify-center bg-black/75 p-3 sm:p-5" onClick={onClose}>
      <div
        ref={box}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
        className={`relative max-h-[94vh] w-full overflow-y-auto rounded-[26px] font-sans outline-none ${s.pop} ${className}`}
      >
        <button type="button" onClick={onClose} aria-label="Close" className="absolute right-3 top-3 z-[4] flex h-10 w-10 items-center justify-center rounded-full bg-white/10 text-xl text-fg hover:bg-white/20">×</button>
        {children}
      </div>
    </div>
  );
}

/** The season's filled and quiet buttons, so every popup matches. */
export const ctaClass = (xmas: boolean) =>
  `inline-flex h-12 items-center justify-center rounded-xl px-6 font-extrabold no-underline disabled:opacity-60 ${xmas ? "bg-[#ffd23f] text-[#1a1200]" : "bg-[#c8ff55] text-[#071006]"}`;
export const quietClass = "inline-flex h-12 items-center justify-center rounded-xl px-5 font-bold text-fg ring-1 ring-line-strong hover:bg-white/5 disabled:opacity-60";
