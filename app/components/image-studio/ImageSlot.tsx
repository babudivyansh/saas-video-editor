"use client";

// A picked image shown as a small thumbnail with a remove button, or an empty
// "add" tile. Used for reference images, the face, and the video frame. Every
// tile is a real button with a name that says what it does.

export interface SlotImage {
  id: string;
  url: string;
  name: string;
}

function IcPlus() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>;
}

export function ImageSlot({ image, onAdd, onRemove, addLabel, removeLabel, size = "md", disabled }: {
  image: SlotImage | null;
  onAdd: () => void;
  onRemove: () => void;
  /** Accessible name of the empty tile, e.g. "Add your face". */
  addLabel: string;
  /** Accessible name of the remove button, e.g. "Remove face". */
  removeLabel: string;
  size?: "sm" | "md";
  disabled?: boolean;
}) {
  const box = size === "sm" ? "h-12 w-12" : "h-16 w-16";
  if (!image) {
    return (
      <button
        type="button"
        onClick={onAdd}
        disabled={disabled}
        aria-label={addLabel}
        title={addLabel}
        className={`${box} flex flex-shrink-0 items-center justify-center rounded-xl border-2 border-dashed border-line-strong text-fg-subtle transition-colors hover:border-primary/60 hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 disabled:cursor-not-allowed disabled:opacity-40`}
      >
        <IcPlus />
      </button>
    );
  }
  return (
    <div className={`relative ${box} flex-shrink-0`}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={image.url} alt={image.name} className="h-full w-full rounded-xl border border-line object-cover" />
      <button
        type="button"
        onClick={onRemove}
        aria-label={removeLabel}
        className="absolute -right-1.5 -top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-black/80 text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" className="h-3 w-3" aria-hidden="true"><path d="M18 6L6 18M6 6l12 12" /></svg>
      </button>
    </div>
  );
}
