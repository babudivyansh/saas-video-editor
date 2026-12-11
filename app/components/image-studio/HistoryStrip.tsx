"use client";

// Recent generations from the server (GET /api/tools/image-generator/history),
// so they follow the user to any device. Each set can be opened or remixed:
// Remix loads its settings back into the panel for another run.

export interface HistorySettings {
  mode: "image" | "thumbnail";
  prompt: string;
  model: string | null;
  ratio: string | null;
  stylePreset: string | null;
  styleId: string | null;
  brandKitId: string | null;
  useBrandLogo: boolean;
  clipId: string | null;
  frameAssetId: string | null;
  faceAssetId: string | null;
  referenceAssetIds: string[];
  thumbnailTitle: string | null;
  thumbnailPreset: string | null;
  negativePrompt: string | null;
}

export interface HistoryItem {
  id: string;
  createdAt: string;
  images: { url: string; assetId: string | null }[];
  settings: HistorySettings;
}

export function historyLabel(s: HistorySettings): string {
  const text = s.mode === "thumbnail" ? (s.thumbnailTitle || s.prompt || "Thumbnail") : s.prompt || "Image";
  return text.length > 80 ? `${text.slice(0, 77)}…` : text;
}

export function HistoryStrip({ items, onOpen, onRemix, onMore, loadingMore }: {
  items: HistoryItem[];
  onOpen: (item: HistoryItem) => void;
  onRemix: (item: HistoryItem) => void;
  onMore?: () => void;
  loadingMore?: boolean;
}) {
  if (!items.length) return null;
  return (
    <section aria-labelledby="image-history-heading" className="flex flex-col gap-2">
      <h2 id="image-history-heading" className="text-[11px] font-semibold uppercase tracking-wide text-fg-subtle">Your recent images</h2>
      <ul className="flex gap-3 overflow-x-auto pb-1">
        {items.map((item) => {
          const label = historyLabel(item.settings);
          return (
            <li key={item.id} className="flex w-28 flex-shrink-0 flex-col gap-1.5">
              <button
                type="button"
                onClick={() => onOpen(item)}
                aria-label={`Open: ${label}${item.images.length > 1 ? ` (${item.images.length} images)` : ""}`}
                className="relative h-28 w-28 overflow-hidden rounded-lg border border-line transition-colors hover:border-line-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={item.images[0].url} alt="" className="h-full w-full object-cover" />
                {item.images.length > 1 && (
                  <span aria-hidden="true" className="absolute bottom-1 right-1 rounded bg-black/70 px-1.5 py-0.5 text-[10px] font-semibold text-white">{item.images.length}</span>
                )}
                {item.settings.mode === "thumbnail" && (
                  <span aria-hidden="true" className="absolute left-1 top-1 rounded bg-black/70 px-1.5 py-0.5 text-[10px] font-semibold text-white">Thumb</span>
                )}
              </button>
              <button
                type="button"
                onClick={() => onRemix(item)}
                aria-label={`Remix: ${label}`}
                className="rounded-md border border-line px-2 py-1 text-[11.5px] font-semibold text-fg-muted transition-colors hover:bg-surface-3 hover:text-fg"
              >
                Remix
              </button>
            </li>
          );
        })}
        {onMore && (
          <li className="flex flex-shrink-0 items-start">
            <button type="button" onClick={onMore} disabled={loadingMore}
                    className="flex h-28 w-24 items-center justify-center rounded-lg border border-dashed border-line-strong text-[12px] font-semibold text-fg-muted hover:text-fg disabled:opacity-50">
              {loadingMore ? "Loading…" : "Show more"}
            </button>
          </li>
        )}
      </ul>
    </section>
  );
}
