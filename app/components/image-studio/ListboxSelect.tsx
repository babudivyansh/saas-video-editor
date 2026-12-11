"use client";

// An accessible single-choice picker for the Image Studio panel (model, shape,
// brand kit). The previous hand-made dropdowns were plain buttons: no
// listbox semantics, no arrow keys, Escape did nothing, and a locked model
// explained itself only in a mouse-hover title. This follows the WAI-ARIA
// "select-only combobox" pattern in its simplest form:
//   - the trigger is a button with aria-haspopup="listbox" + aria-expanded,
//     named by the visible label (labelId);
//   - the popup is role="listbox", options are role="option" with
//     aria-selected; focus moves into the list on open;
//   - ArrowUp/Down, Home/End, a typed letter, Enter/Space to choose, Escape or
//     Tab to close, and focus returns to the trigger.
// A disabled-but-visible option (a locked model) stays focusable and says why
// in visible text, so keyboard and screen-reader users get the reason too.

import { useEffect, useId, useRef, useState } from "react";

export interface ListboxOption<T extends string> {
  value: T;
  label: string;
  /** Visible secondary text (plan tag, price, "can't use references"). */
  meta?: React.ReactNode;
  /** Plain-text description read by screen readers after the label. */
  description?: string;
  /** Chosen anyway, but the parent handles it differently (e.g. opens plans). */
  locked?: boolean;
}

function Chevron({ open }: { open: boolean }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"
         className={`h-3.5 w-3.5 flex-shrink-0 transition-transform ${open ? "rotate-180" : ""}`}>
      <path d="M6 9l6 6 6-6" />
    </svg>
  );
}

export function ListboxSelect<T extends string>({
  labelId, value, options, onChange, renderValue, className = "", minWidth, searchable = false, disabled = false,
}: {
  /** id of the visible label element that names this control. */
  labelId: string;
  value: T;
  options: readonly ListboxOption<T>[];
  onChange: (v: T) => void;
  renderValue?: (o: ListboxOption<T> | undefined) => React.ReactNode;
  className?: string;
  minWidth?: string;
  /** Adds a filter box above the options (the model list). */
  searchable?: boolean;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [query, setQuery] = useState("");
  const wrapRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const listId = useId();
  const typed = useRef({ text: "", at: 0 });

  const shown = searchable && query.trim()
    ? options.filter((o) => `${o.label} ${o.description ?? ""}`.toLowerCase().includes(query.trim().toLowerCase()))
    : options;
  const selected = options.find((o) => o.value === value);

  function openList() {
    if (disabled) return;
    const i = Math.max(0, options.findIndex((o) => o.value === value));
    setActive(i);
    setQuery("");
    setOpen(true);
  }
  function close(focusTrigger = true) {
    setOpen(false);
    setQuery("");
    if (focusTrigger) buttonRef.current?.focus();
  }
  function choose(o: ListboxOption<T>) {
    onChange(o.value);
    close();
  }

  useEffect(() => {
    if (!open) return;
    const t = requestAnimationFrame(() => (searchable ? searchRef.current : listRef.current)?.focus());
    function onDown(e: MouseEvent) {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) close(false);
    }
    document.addEventListener("mousedown", onDown);
    return () => { cancelAnimationFrame(t); document.removeEventListener("mousedown", onDown); };
  }, [open, searchable]);

  // Keep the active option in view while arrowing through a long list.
  useEffect(() => {
    if (!open) return;
    listRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active, open]);

  function onListKey(e: React.KeyboardEvent) {
    if (!shown.length) {
      if (e.key === "Escape") { e.preventDefault(); close(); }
      return;
    }
    switch (e.key) {
      case "ArrowDown": e.preventDefault(); setActive((a) => Math.min(shown.length - 1, a + 1)); break;
      case "ArrowUp": e.preventDefault(); setActive((a) => Math.max(0, a - 1)); break;
      case "Home": e.preventDefault(); setActive(0); break;
      case "End": e.preventDefault(); setActive(shown.length - 1); break;
      case "Enter":
        e.preventDefault();
        if (shown[active]) choose(shown[active]);
        break;
      case " ":
        if (e.target === searchRef.current) return;
        e.preventDefault();
        if (shown[active]) choose(shown[active]);
        break;
      case "Escape": e.preventDefault(); close(); break;
      case "Tab": close(false); break;
      default:
        // Type-ahead: jump to the next option starting with what was typed.
        if (!searchable && e.key.length === 1 && /\S/.test(e.key)) {
          const now = Date.now();
          typed.current = { text: (now - typed.current.at < 600 ? typed.current.text : "") + e.key.toLowerCase(), at: now };
          const i = shown.findIndex((o) => o.label.toLowerCase().startsWith(typed.current.text));
          if (i >= 0) setActive(i);
        }
    }
  }

  return (
    <div ref={wrapRef} className={`relative ${className}`}>
      <button
        ref={buttonRef}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-labelledby={`${labelId} ${listId}-value`}
        disabled={disabled}
        onClick={() => (open ? close() : openList())}
        onKeyDown={(e) => { if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); openList(); } }}
        className="flex w-full cursor-pointer items-center gap-2 rounded-xl border border-line bg-panel px-3.5 py-2.5 text-left text-[13.5px] font-medium text-fg transition-colors hover:border-line-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 disabled:cursor-not-allowed disabled:opacity-50"
      >
        <span id={`${listId}-value`} className="flex min-w-0 flex-1 items-center gap-2">
          {renderValue ? renderValue(selected) : <span className="truncate">{selected?.label ?? "Choose"}</span>}
        </span>
        <Chevron open={open} />
      </button>
      {open && (
        <div className="absolute left-0 top-full z-30 mt-1 w-full overflow-hidden rounded-xl border border-line bg-panel shadow-xl" style={minWidth ? { minWidth } : undefined}>
          {searchable && (
            <div className="border-b border-line p-2">
              <input
                ref={searchRef}
                value={query}
                onChange={(e) => { setQuery(e.target.value); setActive(0); }}
                onKeyDown={onListKey}
                placeholder="Search…"
                aria-label="Filter options"
                aria-controls={listId}
                aria-activedescendant={shown[active] ? `${listId}-${shown[active].value}` : undefined}
                className="w-full rounded-lg border border-line bg-surface-1 px-2.5 py-1.5 text-[12.5px] text-fg outline-none focus:border-primary/60"
              />
            </div>
          )}
          <ul
            ref={listRef}
            id={listId}
            role="listbox"
            tabIndex={-1}
            aria-labelledby={labelId}
            aria-activedescendant={shown[active] ? `${listId}-${shown[active].value}` : undefined}
            onKeyDown={onListKey}
            className="max-h-72 overflow-y-auto py-1 outline-none"
          >
            {shown.map((o, i) => (
              <li
                key={o.value}
                id={`${listId}-${o.value}`}
                data-index={i}
                role="option"
                aria-selected={o.value === value}
                onMouseEnter={() => setActive(i)}
                onClick={() => choose(o)}
                className={`flex cursor-pointer items-center gap-2 px-3.5 py-2.5 text-[13.5px] ${i === active ? "bg-surface-2" : ""}`}
              >
                <span aria-hidden="true" className={`w-3.5 flex-shrink-0 text-brand ${o.value === value ? "" : "invisible"}`}>
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5"><path d="M20 6L9 17l-5-5" /></svg>
                </span>
                <span className={`min-w-0 flex-1 truncate font-medium ${o.locked ? "text-fg-muted" : "text-fg"}`}>
                  {o.label}
                  {o.description && <span className="sr-only">. {o.description}</span>}
                </span>
                {o.meta}
              </li>
            ))}
            {shown.length === 0 && <li className="px-3.5 py-3 text-center text-[12.5px] text-fg-subtle">Nothing matches</li>}
          </ul>
        </div>
      )}
    </div>
  );
}
