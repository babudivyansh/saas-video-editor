"use client";
import Link from "next/link";
import { Dropdown, DropdownItem } from "@/app/components/ui/Dropdown";

// The images one generation returned, each with what to do next. Edit,
// Upscale and Remove background open Photo Edit on that image (it already
// does all three, priced there); the rest are handled by the page.

export interface ResultImage {
  url: string;
  assetId: string | null;
}

export interface ResultActions {
  onOpen: (index: number) => void;
  onDownload: (index: number) => void;
  onUseAsReference: (index: number) => void;
  onSendToEditor: (index: number) => void;
  onSetThumbnail: (index: number) => void;
  /** Label for the thumbnail action: "Set as cover of Clip 3" or "Use as a clip thumbnail". */
  thumbnailLabel: string;
  sendingIndex: number | null;
}

function Ic({ d }: { d: string }) {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5" aria-hidden="true"><path d={d} /></svg>;
}
const ICONS = {
  download: "M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4M7 10l5 5 5-5M12 15V3",
  edit: "M12 20h9M16.5 3.5a2.1 2.1 0 013 3L7 19l-4 1 1-4z",
  more: "M5 12h.01M12 12h.01M19 12h.01",
};

const editHref = (assetId: string, action?: string) =>
  `/dashboard/tools/photo-edit?asset=${encodeURIComponent(assetId)}${action ? `&action=${action}` : ""}`;

export function ResultGrid({ images, altFor, actions, ratio }: {
  images: ResultImage[];
  altFor: (index: number) => string;
  actions: ResultActions;
  ratio?: string;
}) {
  const [rw, rh] = (ratio ?? "1:1").split(":").map(Number);
  const aspect = rw && rh ? `${rw} / ${rh}` : "1 / 1";
  const cols = images.length === 1 ? "grid-cols-1" : "grid-cols-2";
  const btn = "inline-flex items-center gap-1.5 rounded-lg border border-line bg-panel px-2.5 py-1.5 text-[12px] font-semibold text-fg-muted transition-colors hover:bg-surface-3 hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50";

  return (
    <ul className={`grid flex-1 gap-3 ${cols}`} aria-label="Generated images">
      {images.map((im, i) => (
        <li key={im.url} className="flex min-w-0 flex-col gap-2">
          <button
            type="button"
            onClick={() => actions.onOpen(i)}
            aria-label={`View larger: ${altFor(i)}`}
            className="group relative flex w-full items-center justify-center overflow-hidden rounded-xl border border-line bg-surface-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
            style={{ aspectRatio: aspect, maxHeight: images.length === 1 ? 640 : undefined }}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={im.url} alt={altFor(i)} className="h-full w-full object-contain" />
          </button>
          <div className="flex flex-wrap items-center gap-1.5">
            <button type="button" className={btn} onClick={() => actions.onDownload(i)}>
              <Ic d={ICONS.download} /> Download
            </button>
            {im.assetId && (
              <>
                <Link className={btn} href={editHref(im.assetId)}>
                  <Ic d={ICONS.edit} /> Edit
                </Link>
                <Dropdown
                  align="right"
                  className="min-w-[15rem]"
                  trigger={({ open, toggle }) => (
                    <button type="button" className={btn} onClick={toggle} aria-haspopup="menu" aria-expanded={open} aria-label={`More actions for image ${i + 1}`}>
                      <Ic d={ICONS.more} /> More
                    </button>
                  )}
                >
                  {({ close }) => (
                    <div className="py-1">
                      <Link role="menuitem" href={editHref(im.assetId!, "upscale")} className="flex w-full items-center px-3.5 py-2.5 text-sm text-fg hover:bg-surface-2 focus-visible:bg-surface-2 focus-visible:outline-none">Upscale (sharper, bigger)</Link>
                      <Link role="menuitem" href={editHref(im.assetId!, "remove-bg")} className="flex w-full items-center px-3.5 py-2.5 text-sm text-fg hover:bg-surface-2 focus-visible:bg-surface-2 focus-visible:outline-none">Remove background</Link>
                      <Link role="menuitem" href={editHref(im.assetId!, "expand")} className="flex w-full items-center px-3.5 py-2.5 text-sm text-fg hover:bg-surface-2 focus-visible:bg-surface-2 focus-visible:outline-none">Expand to another shape</Link>
                      <DropdownItem onClick={() => { close(); actions.onUseAsReference(i); }}>Use as a reference</DropdownItem>
                      <DropdownItem onClick={() => { close(); actions.onSendToEditor(i); }}>
                        {actions.sendingIndex === i ? "Opening the editor…" : "Send to video editor"}
                      </DropdownItem>
                      <DropdownItem onClick={() => { close(); actions.onSetThumbnail(i); }}>{actions.thumbnailLabel}</DropdownItem>
                    </div>
                  )}
                </Dropdown>
              </>
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}
