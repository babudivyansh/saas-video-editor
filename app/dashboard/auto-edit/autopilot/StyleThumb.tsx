import type { CSSProperties, ReactNode } from "react";
import type { StyleLook } from "../styleLooks";
import { Icon } from "./icons";
import "./stylePreview.css";

/**
 * A small 9:16 frame of one style: the user's own video (first frame, when
 * there is one) under the style's real caption font and colours.
 *
 * `play` puts the style in motion: the real edited sample when one has been
 * rendered for it (lib/auto-edit/previews.ts), else an animated sketch of
 * the recipe — its hook landing, its transition, its punch-in — over the
 * user's own frame (stylePreview.css).
 */
export function StyleThumb({ look, previewUrl, className = "w-[84px]", play = false }: {
  look: StyleLook;
  previewUrl?: string | null;
  className?: string;
  play?: boolean;
}) {
  const real = play && look.preview;
  const sketch = play && !real && look.id !== "auto";
  const media = (): ReactNode =>
    previewUrl ? (
      <video src={previewUrl} muted playsInline preload="metadata" aria-hidden className="absolute inset-0 h-full w-full object-cover" style={{ filter: look.grade }} />
    ) : (
      <span aria-hidden className="absolute inset-0 bg-gradient-to-b from-surface-2 to-canvas" />
    );
  return (
    <span
      className={`relative block aspect-[9/16] shrink-0 overflow-hidden rounded-xl border border-line-strong bg-surface-3 ${sketch ? `ap-play ap-hook-${look.hook} ap-tx-${look.transition}` : ""} ${className}`}
      style={sketch ? ({ "--ap-zoom": String(look.zoom) } as CSSProperties) : undefined}
    >
      {real ? (
        <video src={look.preview!.src} poster={look.preview!.poster} autoPlay muted loop playsInline aria-hidden className="absolute inset-0 h-full w-full object-cover" />
      ) : (
        <>
          <span className="ap-cam absolute inset-0"><span className="ap-cam-hook absolute inset-0">{media()}</span></span>
          {sketch && (
            <>
              {look.hook === "letterboxTitle" && (<><span aria-hidden className="ap-bar ap-bar-top" /><span aria-hidden className="ap-bar ap-bar-bottom" /></>)}
              {look.hook === "toggle" && <span aria-hidden className="ap-toggle"><span /></span>}
              <span aria-hidden className="ap-hook" style={{ fontFamily: look.title.font, color: look.hookColor, background: look.hookBg ?? undefined }}>{look.hookText}</span>
              {look.hook === "behindHead" && previewUrl && <span aria-hidden className="ap-person">{media()}</span>}
            </>
          )}
          {look.id === "auto" ? (
            <span className="absolute inset-0 flex items-center justify-center text-emerald-bright"><Icon name="spark" className="h-1/3 w-1/3" /></span>
          ) : (
            <span className="absolute inset-x-1.5 bottom-[18%] z-[3] flex justify-center">
              <span
                className="rounded px-1 text-center text-[11px] font-extrabold leading-tight drop-shadow"
                style={{ fontFamily: look.caption.font, color: look.caption.color, background: look.caption.bg, textTransform: look.caption.upper ? "uppercase" : "none" }}
              >
                {look.caption.text}
              </span>
            </span>
          )}
          {sketch && <span aria-hidden className="ap-fx" />}
        </>
      )}
    </span>
  );
}
