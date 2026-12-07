import type { StyleLook } from "../styleLooks";
import { Icon } from "./icons";

/**
 * A small 9:16 frame of one style: the user's own video (first frame, when
 * there is one) under the style's real caption font and colours.
 */
export function StyleThumb({ look, previewUrl, className = "w-[84px]" }: { look: StyleLook; previewUrl?: string | null; className?: string }) {
  return (
    <span className={`relative block aspect-[9/16] shrink-0 overflow-hidden rounded-xl border border-line-strong bg-surface-3 ${className}`}>
      {previewUrl ? (
        <video src={previewUrl} muted playsInline preload="metadata" aria-hidden className="absolute inset-0 h-full w-full object-cover" style={{ filter: look.grade }} />
      ) : (
        <span aria-hidden className="absolute inset-0 bg-gradient-to-b from-surface-2 to-canvas" />
      )}
      {look.id === "auto" ? (
        <span className="absolute inset-0 flex items-center justify-center text-emerald-bright"><Icon name="spark" className="h-1/3 w-1/3" /></span>
      ) : (
        <span className="absolute inset-x-1.5 bottom-[18%] flex justify-center">
          <span
            className="rounded px-1 text-center text-[11px] font-extrabold leading-tight drop-shadow"
            style={{ fontFamily: look.caption.font, color: look.caption.color, background: look.caption.bg, textTransform: look.caption.upper ? "uppercase" : "none" }}
          >
            {look.caption.text}
          </span>
        </span>
      )}
    </span>
  );
}
