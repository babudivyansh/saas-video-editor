"use client";

// Inspector region (UI overhaul U4/U5): a sticky header naming the selected
// clip (thumbnail, editable name, type and length, a ⋯ menu), then that clip
// type's tabbed properties. With nothing selected it shows the project's own
// settings instead of an empty message. Docked and drag-resizable at xl
// (260–440px, remembered); an overlay sheet below xl; full screen on a phone.

import { useSoundsMuted } from "../hooks/useUiSound";
import React, { useEffect } from "react";
import { X, SlidersHorizontal, MoreHorizontal, Video, Type, Image as ImageIcon, Music2, Captions, PictureInPicture2, ClipboardCopy, ClipboardPaste, Copy, Trash2, Rows3, Settings2 } from "lucide-react";
import type { AnyClip, Aspect, FrameRate, TrackKind } from "@/lib/editor/types";
import { useEditorStore } from "../store/editorStore";
import { LAYOUT_LIMITS, useLayoutPrefs } from "../store/layoutPrefs";
import { useIsCompactEditor } from "../hooks/useIsCompactEditor";
import { useIsPhoneEditor } from "../hooks/useIsPhoneEditor";
import { useVideoThumbnails } from "../hooks/useVideoThumbnails";
import { useAssets } from "./panels/shared/assetData";
import { ColorField, FieldRow, PropertyCard, Segmented, Switch } from "./ui";
import ResizeHandle from "./ui/ResizeHandle";
import { ContextMenu, ContextMenuItem, useContextMenu } from "@/app/components/ui/ContextMenu";
import { AudioProperties, CaptionProperties, ImageProperties, OverlayProperties, TextProperties, VideoProperties } from "./properties/PropertiesPanelShell";

const KIND_META: Record<TrackKind, { label: string; icon: React.ReactNode; color: string }> = {
  video: { label: "Video clip", icon: <Video className="h-4 w-4" />, color: "text-editor-track-video" },
  overlay: { label: "Overlay", icon: <PictureInPicture2 className="h-4 w-4" />, color: "text-editor-track-overlay" },
  image: { label: "Image", icon: <ImageIcon className="h-4 w-4" />, color: "text-editor-track-image" },
  text: { label: "Text", icon: <Type className="h-4 w-4" />, color: "text-editor-track-text" },
  audio: { label: "Audio", icon: <Music2 className="h-4 w-4" />, color: "text-editor-track-audio" },
  caption: { label: "Caption", icon: <Captions className="h-4 w-4" />, color: "text-editor-track-caption" },
};

function fmtLen(sec: number) {
  const m = Math.floor(sec / 60);
  const s = sec - m * 60;
  return m > 0 ? `${m}:${s.toFixed(1).padStart(4, "0")}` : `${s.toFixed(1)}s`;
}

/** The selected clip's sticky header. */
function ClipHeader({ clip, track }: { clip: AnyClip; track: TrackKind }) {
  const meta = KIND_META[track];
  const updateClip = useEditorStore((s) => s.updateClip);
  const hasAttrs = useEditorStore((s) => s.attributeClipboard?.track === track);
  const locked = useEditorStore((s) => !!clip.locked || !!s.doc.trackState?.[track]?.locked);
  const { assets } = useAssets(track === "audio" ? "audio" : track === "image" ? "image" : "video");
  const asset = "assetId" in clip ? assets.find((a) => a.id === clip.assetId) : undefined;
  const frames = useVideoThumbnails(track === "video" || track === "overlay" ? asset?.url ?? null : null);
  const menu = useContextMenu();
  const name =
    clip.type === "text" ? clip.name || clip.text || "Text" :
    clip.type === "caption" ? clip.name || clip.text || "Caption" :
    ("name" in clip && clip.name) || asset?.name || meta.label;
  const renamable = track !== "video";
  const thumb = track === "image" ? asset?.url : frames[0];

  return (
    <div className="sticky top-0 z-20 flex h-12 items-center gap-2.5 border-b border-editor-border bg-editor-panel/95 px-3 backdrop-blur">
      <span className={`flex h-8 w-8 flex-shrink-0 items-center justify-center overflow-hidden rounded-[5px] border border-editor-border bg-editor-card ${meta.color}`}>
        {thumb ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={thumb} alt="" className="h-full w-full object-cover" />
        ) : (
          meta.icon
        )}
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        {renamable ? (
          <input
            key={clip.id}
            defaultValue={name}
            aria-label="Clip name"
            onBlur={(e) => {
              const v = e.currentTarget.value.trim();
              if (v && v !== name) updateClip(track, clip.id, { name: v }, true);
            }}
            onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
            className="w-full truncate rounded-[4px] border border-transparent bg-transparent px-1 -mx-1 text-[12.5px] font-semibold text-editor-text outline-none hover:border-editor-border focus:border-editor-accent"
          />
        ) : (
          <span className="truncate text-[12.5px] font-semibold text-editor-text">{name}</span>
        )}
        <span className="truncate text-[11px] text-editor-text-faint">
          {meta.label} · {fmtLen(clip.duration)}
        </span>
      </span>
      <button
        type="button"
        aria-label="Clip actions"
        title="Clip actions"
        onClick={(e) => menu.show(e)}
        className="editor-focus flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-editor-sm text-editor-text-muted transition-colors hover:bg-white/5 hover:text-editor-text cursor-pointer"
      >
        <MoreHorizontal className="h-4 w-4" />
      </button>
      <ContextMenu surface="editor" open={menu.open} x={menu.x} y={menu.y} onClose={menu.close}>
        <ContextMenuItem icon={<ClipboardCopy className="h-4 w-4" />} onClick={() => { menu.close(); useEditorStore.getState().copyAttributes(); }}>
          Copy attributes
        </ContextMenuItem>
        {hasAttrs && (
          <ContextMenuItem icon={<ClipboardPaste className="h-4 w-4" />} onClick={() => { menu.close(); useEditorStore.getState().pasteAttributes(); }}>
            Paste attributes
          </ContextMenuItem>
        )}
        <ContextMenuItem icon={<Copy className="h-4 w-4" />} onClick={() => { menu.close(); useEditorStore.getState().duplicateSelected(); }}>
          Duplicate
        </ContextMenuItem>
        {!locked && (
          <ContextMenuItem danger icon={<Trash2 className="h-4 w-4" />} onClick={() => { menu.close(); useEditorStore.getState().deleteSelected(); }}>
            Delete
          </ContextMenuItem>
        )}
      </ContextMenu>
    </div>
  );
}

const ASPECTS: { value: Aspect; label: string }[] = [
  { value: "9:16", label: "9:16" },
  { value: "4:5", label: "4:5" },
  { value: "1:1", label: "1:1" },
  { value: "16:9", label: "16:9" },
];
const FPS: FrameRate[] = [24, 25, 30, 60];

/** Nothing selected: the project's own settings. */
function ProjectSettings() {
  const aspect = useEditorStore((s) => s.doc.aspect);
  const setAspect = useEditorStore((s) => s.setAspect);
  const fps = useEditorStore((s) => s.doc.fps ?? 30);
  const setFps = useEditorStore((s) => s.setFps);
  const background = useEditorStore((s) => s.doc.background ?? "#000000");
  const setBackground = useEditorStore((s) => s.setBackground);
  const magnet = useEditorStore((s) => !!s.doc.magnet);
  const setMagnet = useEditorStore((s) => s.setMagnet);
  const normalize = useEditorStore((s) => !!s.doc.normalizeAudio);
  const setNormalize = useEditorStore((s) => s.setNormalizeAudio);
  const showEmpty = useLayoutPrefs((s) => s.showEmptyTracks);
  const setShowEmpty = useLayoutPrefs((s) => s.setShowEmptyTracks);
  const resetLayout = useLayoutPrefs((s) => s.resetLayout);
  const [soundsMuted, setSoundsMuted] = useSoundsMuted();

  return (
    <div className="flex flex-col">
      <div className="sticky top-0 z-20 flex h-12 items-center gap-2.5 border-b border-editor-border bg-editor-panel/95 px-3 backdrop-blur">
        <span className="flex h-8 w-8 items-center justify-center rounded-[5px] border border-editor-border bg-editor-card text-editor-text-muted">
          <Settings2 className="h-4 w-4" />
        </span>
        <span className="flex min-w-0 flex-col">
          <span className="text-[12.5px] font-semibold text-editor-text">Project</span>
          <span className="text-[11px] text-editor-text-faint">Select a clip to edit it</span>
        </span>
      </div>
      <div className="flex flex-col gap-1 px-3.5 pb-3">
        <PropertyCard title="Canvas" collapsible={false}>
          <FieldRow label="Shape">
            <Segmented size="xs" ariaLabel="Canvas shape" value={aspect} onChange={(a) => setAspect(a)} options={ASPECTS} />
          </FieldRow>
          <ColorField label="Background" value={background} onChange={(v) => setBackground(v ?? undefined)} />
          <FieldRow label="Frame rate">
            <Segmented size="xs" ariaLabel="Frame rate" value={fps} onChange={(f) => setFps(f)} options={FPS.map((f) => ({ value: f, label: String(f) }))} />
          </FieldRow>
        </PropertyCard>
        <PropertyCard title="Timeline" collapsible={false}>
          <FieldRow label="Main track magnet">
            <Switch checked={magnet} label="Main track magnet" onChange={setMagnet} />
          </FieldRow>
          <FieldRow label="Show empty tracks">
            <Switch checked={showEmpty} label="Show empty tracks" onChange={setShowEmpty} />
          </FieldRow>
        </PropertyCard>
        <PropertyCard title="Audio" collapsible={false}>
          <FieldRow label="Normalise loudness">
            <Switch checked={normalize} label="Normalise loudness" onChange={setNormalize} />
          </FieldRow>
        </PropertyCard>
        <PropertyCard title="Editor" collapsible={false}>
          <FieldRow label="Interface sounds">
            <Switch checked={!soundsMuted} label="Interface sounds" onChange={(on) => setSoundsMuted(!on)} />
          </FieldRow>
        </PropertyCard>
        <button
          type="button"
          onClick={resetLayout}
          className="editor-focus flex h-8 items-center justify-center gap-1.5 rounded-editor-sm border border-editor-border text-[12px] font-semibold text-editor-text-muted transition-colors hover:border-editor-border-strong hover:text-editor-text cursor-pointer"
        >
          <Rows3 className="h-3.5 w-3.5" /> Reset panel layout
        </button>
      </div>
    </div>
  );
}

export default function PropertiesPanel() {
  const selection = useEditorStore((s) => s.selection);
  const doc = useEditorStore((s) => s.doc);
  const isCompact = useIsCompactEditor();
  const isPhone = useIsPhoneEditor();
  const open = useEditorStore((s) => s.propertiesOpen);
  const setOpen = useEditorStore((s) => s.setPropertiesOpen);
  const width = useLayoutPrefs((s) => s.inspectorWidth);
  const setWidth = useLayoutPrefs((s) => s.setInspectorWidth);

  // Below `xl`, this panel has no always-visible icon rail of its own (unlike
  // SidebarTabs), so selecting a clip is the natural open trigger; a manual
  // toggle + close button cover the rest. Not on a phone: there the panel is
  // full screen, so it opens from the bottom bar's Edit button instead of
  // covering the timeline on every tap.
  useEffect(() => {
    if (selection && !isPhone) setOpen(true);
  }, [selection, isPhone, setOpen]);

  let clip: AnyClip | undefined;
  let content: React.ReactNode = null;
  if (selection) {
    if (selection.track === "video") {
      const c = doc.tracks.video.find((x) => x.id === selection.clipId);
      if (c) { clip = c; content = <VideoProperties clip={c} />; }
    } else if (selection.track === "text") {
      const c = doc.tracks.text.find((x) => x.id === selection.clipId);
      if (c) { clip = c; content = <TextProperties clip={c} />; }
    } else if (selection.track === "image") {
      const c = doc.tracks.image.find((x) => x.id === selection.clipId);
      if (c) { clip = c; content = <ImageProperties clip={c} />; }
    } else if (selection.track === "caption") {
      const c = doc.tracks.caption.find((x) => x.id === selection.clipId);
      if (c) { clip = c; content = <CaptionProperties clip={c} />; }
    } else if (selection.track === "overlay") {
      const c = doc.tracks.overlay.find((x) => x.id === selection.clipId);
      if (c) { clip = c; content = <OverlayProperties clip={c} />; }
    } else if (selection.track === "audio") {
      const c = doc.tracks.audio.find((x) => x.id === selection.clipId);
      if (c) { clip = c; content = <AudioProperties clip={c} />; }
    }
  }

  const docked = !isCompact && !isPhone;

  return (
    <>
      {/* Backdrop — overlay mode only (below xl), dismisses the panel */}
      {isCompact && open && (
        <div data-testid="editor-panel-backdrop" className="fixed inset-0 z-30 bg-black/40 xl:hidden" onClick={() => setOpen(false)} />
      )}

      {/* Manual toggle — overlay mode only, mirrors SidebarTabs' toggle on the opposite edge */}
      <button
        onClick={() => setOpen(!open)}
        aria-label={open ? "Close properties" : "Open properties"}
        title={open ? "Close properties" : "Open properties"}
        className="fixed top-1/2 right-0 z-50 flex h-8 w-6 -translate-y-1/2 items-center justify-center rounded-l-editor-sm border border-editor-border bg-editor-elevated text-editor-text-muted shadow-editor-sm transition-colors hover:bg-editor-card hover:text-editor-text cursor-pointer max-md:hidden xl:hidden"
      >
        <SlidersHorizontal className="h-3.5 w-3.5" />
      </button>

      {docked && (
        <ResizeHandle
          direction="x"
          invert
          label="Resize inspector"
          getSize={() => useLayoutPrefs.getState().inspectorWidth}
          onResize={setWidth}
          onReset={() => setWidth(LAYOUT_LIMITS.inspector.def)}
        />
      )}
      <aside
        aria-label="Inspector"
        style={docked ? { width } : undefined}
        // The aside only frames; the inner div scrolls. `.editor-region` is
        // plain (unlayered) CSS with overflow:hidden, which beats Tailwind's
        // layered overflow-y-auto, so a scrolling aside never scrolled when
        // docked and every long tab (Adjust, Effects, AI) was cut off.
        className={`flex flex-shrink-0 flex-col overflow-hidden ${
          docked
            ? "editor-region relative"
            : `fixed z-40 bg-editor-panel shadow-2xl transition-transform duration-200 max-md:inset-0 max-md:w-full max-md:pt-12 md:inset-y-1 md:right-1 md:w-80 md:rounded-[8px] md:border md:border-white/5 ${open ? "translate-x-0" : "translate-x-[110%]"}`
        }`}
      >
        {isPhone && <p className="absolute left-4 top-3.5 text-[14px] font-semibold text-editor-text">Edit</p>}
        {!docked && (
          <button
            onClick={() => setOpen(false)}
            aria-label="Close properties"
            className="absolute right-2 top-2.5 z-30 flex h-7 w-7 items-center justify-center rounded-editor-sm text-editor-text-muted hover:bg-editor-card hover:text-editor-text cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        )}
        <div data-testid="inspector-scroll" className="editor-scroll min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain">
          {clip && selection ? (
            <>
              <ClipHeader clip={clip} track={selection.track} />
              {content}
            </>
          ) : (
            <ProjectSettings />
          )}
        </div>
      </aside>
    </>
  );
}
