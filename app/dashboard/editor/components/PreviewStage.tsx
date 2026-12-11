"use client";

// Center preview: an aspect-ratio stage compositing <video> layers (one per
// unique asset, object-fit: cover — the same math the export's scale+crop
// uses) with absolutely-positioned text overlays. Text is drag-positionable;
// normalized x/y write straight back into the doc, keeping preview and export
// placement identical.

import { capturePointer } from "../hooks/capturePointer";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { motion } from "framer-motion";
import { useEditorStore } from "../store/editorStore";
import { usePlayback, type MediaRegistry } from "../hooks/usePlayback";
import { recordSourceDuration } from "../store/sourceDurations";
import { docDuration, fadeOpacityAt, placementPatch, placeStateAt, trackHidden, videoClipAt } from "@/lib/editor/doc-utils";
import { adjustCss } from "@/lib/editor/video-look";
import { docDimensions, type ImageClip, type OverlayClip } from "@/lib/editor/types";
import { useAssets } from "./panels/shared/assetData";
import { buildTextCss } from "./text/textStyle";
import { setKeyframe, textAt } from "@/lib/editor/keyframes";
import { renderRichTextToReact } from "./text/renderRichText";
import { getTextMotion } from "./text/textAnimations";
import { renderCaptionWords } from "./captions/renderCaptionWords";
import CaptionTemplateRender, { type PreviewWord } from "@/app/components/captions/CaptionTemplateRender";
import { templateCaptionGroups } from "@clipiro/shared/captions";
import { planEmoji } from "@clipiro/shared/caption-emoji";
import { effectiveCaptionTemplate } from "@clipiro/shared/caption-style";
import PreviewControls, { PlayerTitleBar } from "./PreviewControls";
import { X } from "lucide-react";
import SelectionHandles from "./SelectionHandles";
import SafeZoneOverlay from "./SafeZoneOverlay";
import ScopesPanel from "./ScopesPanel";
import { canDrawWithGl, GlCompositor } from "../engine/GlCompositor";
import { showPanelToast } from "./ui";

/** Within this fraction of the frame, a dragged item snaps to the centre line. */
const CENTER_SNAP = 0.015;

export default function PreviewStage() {
  const doc = useEditorStore((s) => s.doc);
  const currentTime = useEditorStore((s) => s.currentTime);
  const select = useEditorStore((s) => s.select);
  const selection = useEditorStore((s) => s.selection);
  const updateClip = useEditorStore((s) => s.updateClip);
  const commitDrag = useEditorStore((s) => s.commitDrag);
  const requestTextFocus = useEditorStore((s) => s.requestTextFocus);

  const { assets: videoAssets } = useAssets("video");
  const { assets: audioAssets } = useAssets("audio");
  const { assets: imageAssets } = useAssets("image");

  const stageRef = useRef<HTMLDivElement>(null);
  const [guides, setGuides] = useState({ v: false, h: false });
  const previewZoom = useEditorStore((s) => s.previewZoom);
  const safeZone = useEditorStore((s) => s.safeZone);
  const gpuPreview = useEditorStore((s) => s.gpuPreview);
  const scopesOpen = useEditorStore((s) => s.scopesOpen);
  const setGpuPreview = useEditorStore((s) => s.setGpuPreview);
  // GPU preview canvas: build the compositor when it mounts, drop it after.
  const attachGl = (el: HTMLCanvasElement | null) => {
    const reg = registry.current;
    if (!el) {
      reg.gl?.dispose();
      reg.gl = null;
      reg.glCanvas = null;
      return;
    }
    if (reg.glCanvas === el) return;
    try {
      reg.gl = new GlCompositor(el);
      reg.glCanvas = el;
    } catch {
      reg.gl = null;
      setGpuPreview(false);
      showPanelToast("GPU preview isn't available in this browser.");
    }
  };
  const registry = useRef<MediaRegistry>({ videos: new Map(), audios: new Map(), overlays: new Map() });
  usePlayback(registry);

  const [stageH, setStageH] = useState(360);
  const dims = docDimensions(doc);
  const aspectRatio = dims.w / dims.h;
  const stageW = stageH * aspectRatio;

  // Track rendered stage height so text font sizes (pct of canvas height) scale.
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setStageH(el.clientHeight));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Unique video assets referenced by the timeline (one element per asset).
  const usedVideoAssetIds = [...new Set(doc.tracks.video.map((c) => c.assetId))];
  const usedAudioAssetIds = [...new Set(doc.tracks.audio.map((c) => c.assetId))];
  const assetUrl = (id: string) =>
    videoAssets.find((a) => a.id === id)?.url ??
    audioAssets.find((a) => a.id === id)?.url ??
    imageAssets.find((a) => a.id === id)?.url ??
    "";

  // Text/image/caption drag-positioning (shared — all three are normalized x/y overlays)
  const dragState = useRef<{ clipId: string; track: "text" | "image" | "caption" | "overlay"; before: ReturnType<typeof structuredClone<typeof doc>>; startDoc: typeof doc } | null>(null);
  // The click that follows a press on an overlay bubbles to the stage, whose
  // onClick clears the selection; this swallows that one click.
  const overlayPressed = useRef(false);

  const onOverlayPointerDown = (e: React.PointerEvent, clipId: string, track: "text" | "image" | "caption" | "overlay") => {
    e.stopPropagation();
    overlayPressed.current = true;
    select({ clipId, track });
    // A locked clip, or any clip on a locked track, can be selected but not moved.
    const st = useEditorStore.getState();
    const clip = (st.doc.tracks[track] as { id: string; locked?: boolean }[]).find((c) => c.id === clipId);
    if (clip?.locked || st.doc.trackState?.[track]?.locked) return;
    dragState.current = { clipId, track, before: structuredClone(st.doc), startDoc: st.doc };
    capturePointer(e.target as HTMLElement, e.pointerId);
  };

  const onOverlayPointerMove = (e: React.PointerEvent) => {
    const drag = dragState.current;
    const stage = stageRef.current;
    if (!drag || !stage) return;
    const rect = stage.getBoundingClientRect();
    let x = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    let y = Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height));
    // Centre guides: snap and show the line while dragging.
    const snapX = Math.abs(x - 0.5) < CENTER_SNAP;
    const snapY = Math.abs(y - 0.5) < CENTER_SNAP;
    if (snapX) x = 0.5;
    if (snapY) y = 0.5;
    if (snapX !== guides.v || snapY !== guides.h) setGuides({ v: snapX, h: snapY });
    // Keyframed text: dragging sets the keyframe at the playhead instead of
    // the (overridden) static position.
    if (drag.track === "text") {
      const s = useEditorStore.getState();
      const clip = s.doc.tracks.text.find((c) => c.id === drag.clipId);
      if (clip?.keyframes?.length) {
        updateClip("text", drag.clipId, { keyframes: setKeyframe(clip, s.currentTime - clip.timelineStart, { x, y }) }, false);
        return;
      }
    }
    if (drag.track === "image" || drag.track === "overlay") {
      const s = useEditorStore.getState();
      const clip = (s.doc.tracks[drag.track] as (ImageClip | OverlayClip)[]).find((c) => c.id === drag.clipId);
      if (clip) {
        updateClip(drag.track, drag.clipId, placementPatch(clip, s.currentTime - clip.timelineStart, { x, y }), false);
        return;
      }
    }
    updateClip(drag.track, drag.clipId, { x, y }, false);
  };

  const onOverlayPointerUp = () => {
    setGuides({ v: false, h: false });
    if (dragState.current) {
      // A press without a move changed nothing: no undo step, no save.
      if (useEditorStore.getState().doc !== dragState.current.startDoc) commitDrag(dragState.current.before);
      dragState.current = null;
    }
  };

  const activeTexts = doc.tracks.text.filter(
    (t) => !t.hidden && !trackHidden(doc, "text") && currentTime >= t.timelineStart && currentTime < t.timelineStart + t.duration,
  );
  const activeImages = doc.tracks.image.filter(
    (im) => !im.hidden && !trackHidden(doc, "image") && currentTime >= im.timelineStart && currentTime < im.timelineStart + im.duration,
  );
  // Cues with a caption template are drawn by the template renderer below;
  // only plain cues use the per-cue overlay.
  const activeCaptions = doc.tracks.caption.filter(
    (c) => !c.hidden && !trackHidden(doc, "caption") && !c.templateId && currentTime >= c.timelineStart && currentTime < c.timelineStart + c.duration,
  );
  const templateLayers = useMemo(
    () =>
      templateCaptionGroups(trackHidden(doc, "caption") ? [] : doc.tracks.caption).map((g) => {
        const { template, positionY, positionX } = effectiveCaptionTemplate(g.templateId, doc.captionStyle, dims);
        const emoji = planEmoji(g.words, template.emoji !== "none");
        const speakers = new Map<string, number>();
        const words: PreviewWord[] = g.words.map((w, i) => {
          if (w.speaker && !speakers.has(w.speaker)) speakers.set(w.speaker, speakers.size);
          return { text: w.word, start: w.start, end: w.end, emoji: emoji[i] ?? null, speaker: w.speaker ? speakers.get(w.speaker) : 0, style: w.style };
        });
        return { key: `${g.templateId}|${g.accent ?? ""}`, template, positionY, positionX, accent: g.accent ?? null, words };
      }),
    [doc.tracks.caption, doc.captionStyle, dims],
  );

  const isEmpty =
    doc.tracks.video.length === 0 &&
    doc.tracks.text.length === 0 &&
    doc.tracks.image.length === 0 &&
    doc.tracks.caption.length === 0;

  return (
    <div className="flex h-full min-h-0 w-full flex-col">
      <PlayerTitleBar />
      {/* The stage: the darkest surface, the canvas centred on it. */}
      {/* A size container, so the fitted canvas can be sized with cq units:
          contain-fit by width AND height. The old height:100% + max-width
          kept the full height when width was the limit, which squashed a
          16:9 canvas (and put the selection handles off the element). */}
      <div
        className={`editor-scroll flex min-h-0 w-full flex-1 bg-editor-stage p-3 md:p-4 ${previewZoom === "fit" ? "items-center justify-center" : "overflow-auto"}`}
        style={{ containerType: "size" }}
      >
        <div
          ref={stageRef}
          data-testid="preview-stage"
          className={`relative flex-shrink-0 overflow-hidden rounded-[4px] shadow-[0_0_0_1px_rgba(255,255,255,0.08),0_12px_40px_rgba(0,0,0,0.6)] ${previewZoom === "fit" ? "" : "m-auto"}`}
          style={{
            aspectRatio: `${aspectRatio}`,
            ...(previewZoom === "fit"
              ? { width: `min(100cqw, calc(100cqh * ${aspectRatio}))` }
              : { height: `${previewZoom * 100}%` }),
            // The canvas colour; exported behind gaps and shrunk clips too.
            background: doc.background ?? "#000000",
          }}
          onClick={() => {
            if (overlayPressed.current) {
              overlayPressed.current = false;
              return;
            }
            select(null);
          }}
        >
          {/* Video layers — skip mounting until the asset library cache has
              resolved a URL for it (e.g. right after MediaPanel.tsx's
              useAssets() cache fetch is still in flight, or a freshly-created
              asset hasn't been registered into it yet). Rendering <video
              src=""> in that gap is exactly what triggers React's own "pass
              null instead of an empty string" warning, and briefly points
              the element at nothing. */}
          {/* Blurred fill behind a "fit" clip; usePlayback paints it. A small
              canvas is enough — it is blurred, and CSS scales it up. */}
          <canvas
            ref={(el) => {
              registry.current.backdrop = el;
            }}
            width={64}
            height={Math.max(2, Math.round((64 * dims.h) / dims.w))}
            aria-hidden="true"
            className="absolute inset-0 h-full w-full scale-110"
            style={{ opacity: 0 }}
          />
          {usedVideoAssetIds.filter((id) => assetUrl(id)).map((assetId) => (
            <video
              // Keyed by the CORS mode: an element already loaded without CORS
              // stays tainted when crossOrigin is added later, so turning the
              // GPU preview on left WebGL (and the scopes) unable to read it.
              key={`${assetId}:${gpuPreview ? "cors" : "plain"}`}
              ref={(el) => {
                if (el) registry.current.videos.set(assetId, el);
                else if (!registry.current.videos.get(assetId)?.isConnected) registry.current.videos.delete(assetId);
              }}
              src={assetUrl(assetId)}
              // WebGL can only read frames fetched with CORS; asked for only
              // while the GPU preview is on, so the normal preview is unchanged.
              crossOrigin={gpuPreview ? "anonymous" : undefined}
              onLoadedMetadata={(e) => recordSourceDuration(assetId, e.currentTarget.duration)}
              preload="auto"
              playsInline
              className="absolute inset-0 h-full w-full object-cover"
              style={{ opacity: 0 }}
            />
          ))}

          {/* GPU preview (beta): draws the main lane; usePlayback shows it only
              when it is drawing a clip, otherwise the elements above show. */}
          {gpuPreview && (
            <canvas ref={attachGl} aria-hidden="true" data-testid="gpu-preview" className="pointer-events-none absolute inset-0 h-full w-full" style={{ visibility: "hidden" }} />
          )}

          {/* Vignette on the DOM path (the GPU path draws its own). */}
          {(() => {
            const active = videoClipAt(doc, currentTime);
            const v = active?.adjust?.vignette;
            if (!active || !v || (gpuPreview && canDrawWithGl(active))) return null;
            return (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0"
                style={{ background: `radial-gradient(ellipse at center, transparent ${Math.round(70 - v * 45)}%, rgba(0,0,0,${(0.35 + v * 0.55).toFixed(2)}) 100%)` }}
              />
            );
          })()}

          {/* Overlay (picture-in-picture) videos: one element per clip, placed
              like an image; usePlayback shows, seeks and plays them. */}
          {doc.tracks.overlay.filter((o) => assetUrl(o.assetId)).map((o) => {
            const ps = placeStateAt(o, currentTime - o.timelineStart);
            return (
            <video
              key={o.id}
              ref={(el) => {
                if (el) registry.current.overlays?.set(o.id, el);
                else registry.current.overlays?.delete(o.id);
              }}
              src={assetUrl(o.assetId)}
              onLoadedMetadata={(e) => recordSourceDuration(o.assetId, e.currentTarget.duration)}
              onPointerDown={(e) => onOverlayPointerDown(e, o.id, "overlay")}
              onPointerMove={onOverlayPointerMove}
              onPointerUp={onOverlayPointerUp}
              preload="auto"
              playsInline
              data-sel-id={o.id}
              className="absolute cursor-move select-none"
              style={{
                left: `${ps.x * 100}%`,
                top: `${ps.y * 100}%`,
                // A cropped overlay: the element is drawn larger, clipped to the crop, and
                // shifted so the crop's centre sits where the clip is placed (as the export does).
                width: `${(o.scalePct * ps.scale * 100) / (o.crop?.w ?? 1)}%`,
                transform: o.crop
                  ? `translate(${-50 + (0.5 - (o.crop.x + o.crop.w / 2)) * 100}%, ${-50 + (0.5 - (o.crop.y + o.crop.h / 2)) * 100}%) rotate(${ps.rotation}deg) scale(${o.flipH ? -1 : 1}, ${o.flipV ? -1 : 1})`
                  : `translate(-50%, -50%) rotate(${ps.rotation}deg) scale(${o.flipH ? -1 : 1}, ${o.flipV ? -1 : 1})`,
                clipPath: o.crop ? `inset(${o.crop.y * 100}% ${(1 - o.crop.x - o.crop.w) * 100}% ${(1 - o.crop.y - o.crop.h) * 100}% ${o.crop.x * 100}%)` : undefined,
                zIndex: 1 + o.lane,
                opacity: 0,
                filter: adjustCss(o.adjust) || undefined,
              }}
            />
            );
          })}

          {/* Audio layers (hidden) — same not-yet-resolved guard as above. */}
          {usedAudioAssetIds.filter((id) => assetUrl(id)).map((assetId) => (
            <audio
              key={assetId}
              ref={(el) => {
                if (el) registry.current.audios.set(assetId, el);
                else registry.current.audios.delete(assetId);
              }}
              src={assetUrl(assetId)}
              onLoadedMetadata={(e) => recordSourceDuration(assetId, e.currentTarget.duration)}
              preload="auto"
            />
          ))}

          {/* Image/sticker overlays — same not-yet-resolved guard as the video/audio layers above. */}
          {activeImages.filter((im) => assetUrl(im.assetId)).map((im) => (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              key={im.id}
              src={assetUrl(im.assetId)}
              alt=""
              data-sel-id={im.id}
              onPointerDown={(e) => onOverlayPointerDown(e, im.id, "image")}
              onPointerMove={onOverlayPointerMove}
              onPointerUp={onOverlayPointerUp}
              className="absolute -translate-x-1/2 -translate-y-1/2 cursor-move select-none"
              style={{
                // Keyframed placement at the playhead (same curve the export draws).
                left: `${placeStateAt(im, currentTime - im.timelineStart).x * 100}%`,
                top: `${placeStateAt(im, currentTime - im.timelineStart).y * 100}%`,
                width: `${im.scalePct * placeStateAt(im, currentTime - im.timelineStart).scale * 100}%`,
                // Fades: the same ramp the export's alpha `fade` filters draw.
                opacity: placeStateAt(im, currentTime - im.timelineStart).opacity * fadeOpacityAt(currentTime - im.timelineStart, im.duration, im.fadeIn, im.fadeOut),
                transform: `rotate(${placeStateAt(im, currentTime - im.timelineStart).rotation}deg) scale(${im.flipH ? -1 : 1}, ${im.flipV ? -1 : 1})`,
              }}
            />
          ))}

          {/* Text overlays */}
          {activeTexts.map((clip) => {
            // Keyframed text: position, size and opacity at the playhead.
            const t = textAt(clip, currentTime);
            const baseStyle = buildTextCss(t, stageH, stageW);
            const motion_ = getTextMotion(t, currentTime);
            const finalOpacity = (t.opacity ?? 1) * motion_.opacityMultiplier;
            const finalTransform = `${baseStyle.transform ?? ""} ${motion_.transformExtra}`.trim();
            const showTypewriter = t.entrance?.type === "typewriter" && motion_.typewriterProgress !== undefined;

            return (
              <motion.div
                key={t.id}
                animate={motion_.loopAnimate}
                transition={motion_.loopTransition}
                onPointerDown={(e) => {
                  if (!t.locked) onOverlayPointerDown(e, t.id, "text");
                }}
                onPointerMove={t.locked ? undefined : onOverlayPointerMove}
                onPointerUp={t.locked ? undefined : onOverlayPointerUp}
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  select({ clipId: t.id, track: "text" });
                  requestTextFocus(t.id);
                }}
                className={`absolute select-none whitespace-pre-wrap px-2 py-0.5 ${t.locked ? "cursor-default" : "cursor-move"} ${
                  selection?.clipId === t.id ? "ring-2 ring-editor-accent" : ""
                }`}
                style={{
                  left: `${t.x * 100}%`,
                  top: `${t.y * 100}%`,
                  ...baseStyle,
                  ...motion_.style,
                  opacity: finalOpacity,
                  transform: finalTransform,
                  // A `behind` text sits under the overlay lanes (a speaker cut-out stands in front).
                  ...(t.behind ? { zIndex: 0 } : {}),
                }}
              >
                {showTypewriter
                  ? t.text.slice(0, Math.round((motion_.typewriterProgress ?? 0) * t.text.length))
                  : renderRichTextToReact(t.richText, t.text)}
              </motion.div>
            );
          })}

          {/* Caption overlays — same overlay machinery as text (drag, entrance/
              loop/exit via getTextMotion, base typography via buildTextCss),
              rendered on top of Text-panel overlays and images, with
              word/phrase/karaoke highlighting via renderCaptionWords instead
              of renderRichTextToReact. */}
          {activeCaptions.map((c) => {
            const baseStyle = buildTextCss(c, stageH, stageW);
            const motion_ = getTextMotion(c, currentTime);
            const finalOpacity = (c.opacity ?? 1) * motion_.opacityMultiplier;
            const finalTransform = `${baseStyle.transform ?? ""} ${motion_.transformExtra}`.trim();

            return (
              <motion.div
                key={c.id}
                animate={motion_.loopAnimate}
                transition={motion_.loopTransition}
                onPointerDown={(e) => {
                  if (!c.locked) onOverlayPointerDown(e, c.id, "caption");
                }}
                onPointerMove={c.locked ? undefined : onOverlayPointerMove}
                onPointerUp={c.locked ? undefined : onOverlayPointerUp}
                className={`absolute select-none whitespace-pre-wrap px-2 py-0.5 ${c.locked ? "cursor-default" : "cursor-move"} ${
                  selection?.clipId === c.id ? "ring-2 ring-editor-accent" : ""
                }`}
                style={{
                  left: `${c.x * 100}%`,
                  top: `${c.y * 100}%`,
                  ...baseStyle,
                  ...motion_.style,
                  opacity: finalOpacity,
                  transform: finalTransform,
                }}
              >
                {renderCaptionWords(c, currentTime)}
              </motion.div>
            );
          })}

          {/* Template-styled captions: the same renderer as the template
              pickers, on the playhead clock, matching the exported burn-in. */}
          {templateLayers.map((l) => (
            <div key={l.key} className="pointer-events-none absolute inset-0">
              <CaptionTemplateRender template={l.template} words={l.words} timeMs={currentTime * 1000} accent={l.accent} positionY={l.positionY} positionX={l.positionX} scene={false} fill />
            </div>
          ))}

          {/* Centre guides while dragging something on the canvas. */}
          {guides.v && <div aria-hidden="true" className="pointer-events-none absolute inset-y-0 left-1/2 z-40 w-px bg-pink-400 shadow-[0_0_3px_rgba(244,114,182,0.8)]" />}
          {guides.h && <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-1/2 z-40 h-px bg-pink-400 shadow-[0_0_3px_rgba(244,114,182,0.8)]" />}
          <SelectionHandles stageW={stageW} stageH={stageH} />
          {safeZone !== "none" && <SafeZoneOverlay zone={safeZone} />}

          {isEmpty && (
            <div className="absolute inset-0 flex items-center justify-center">
              <p className="px-6 text-center text-sm text-white/50">
                Add a video from the Media panel to start editing
              </p>
            </div>
          )}
        </div>
      </div>

      {scopesOpen && gpuPreview && (
        <div className="relative flex-shrink-0 border-t border-editor-border bg-editor-panel px-3 py-2">
          <ScopesPanel source={() => registry.current.glCanvas} />
          <button
            type="button"
            onClick={() => useEditorStore.getState().setScopesOpen(false)}
            aria-label="Close scopes"
            title="Close scopes"
            className="editor-focus absolute right-2 top-2 flex h-6 w-6 items-center justify-center rounded-editor-sm text-editor-text-muted hover:bg-white/5 hover:text-editor-text cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
      <PreviewControls totalDuration={docDuration(doc)} />
    </div>
  );
}
