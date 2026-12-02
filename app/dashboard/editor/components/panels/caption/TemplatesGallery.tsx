"use client";

// Caption templates in the editor: the same templates as AutoClip, drawn by
// the same preview and burned by the same engine on export. Applies to the
// selected cue if one is selected, otherwise to every cue on the track (the
// CapCut-style default). "Plain" goes back to per-cue styling.
//
// One toolbar row — a Filter dropdown for the template families and the
// Plain option — then the styles straight away. The wall of family chips
// above the grid pushed every style below the fold.

import React, { useState } from "react";
import { Ban, Filter } from "lucide-react";
import type { CaptionFamilyId } from "@clipiro/shared/caption-templates";
import { useEditorStore } from "../../../store/editorStore";
import CaptionTemplateGallery from "@/app/components/captions/CaptionTemplateGallery";
import { useCaptionTemplates } from "@/app/components/captions/useCaptionTemplates";
import { useUpgradePrompt } from "@/app/components/captions/useUpgradePrompt";
import { Dropdown, showPanelToast } from "../../ui";
import { playUiSound } from "../../../hooks/useUiSound";

export default function TemplatesGallery() {
  const selection = useEditorStore((s) => s.selection);
  const captions = useEditorStore((s) => s.doc.tracks.caption);
  const updateClip = useEditorStore((s) => s.updateClip);
  const applyCaptionStyle = useEditorStore((s) => s.applyCaptionStyle);
  const upgrade = useUpgradePrompt();
  const { templates, families } = useCaptionTemplates();
  const [family, setFamily] = useState<CaptionFamilyId | "all">("all");

  const selected = selection?.track === "caption" ? captions.find((c) => c.id === selection.clipId) : undefined;
  const current = selected?.templateId ?? (captions.length && captions.every((c) => c.templateId === captions[0].templateId) ? captions[0].templateId : undefined);

  const apply = (templateId: string | undefined) => {
    const patch = { templateId };
    if (selected) updateClip("caption", selected.id, patch, true);
    else applyCaptionStyle(patch);
    playUiSound("pick");
    if (captions.length > 0) showPanelToast(`${templateId ? "Style" : "Plain captions"} applied to ${selected ? "this cue" : `all ${captions.length} cues`}`);
  };

  const options = [
    { value: "all" as const, label: "All styles", hint: String(templates.length) },
    ...families
      .map((f) => ({ value: f.id, label: f.name, hint: String(templates.filter((t) => t.family === f.id).length) }))
      .filter((o) => o.hint !== "0"),
  ];

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-1.5">
        <Dropdown
          size="sm"
          ariaLabel="Filter caption styles"
          title="Filter by style family"
          icon={<Filter className="h-3.5 w-3.5" />}
          value={family}
          minWidth={220}
          onChange={(v) => setFamily(v)}
          options={options}
          className={`min-w-0 flex-1 justify-between ${family !== "all" ? "border-editor-accent/60 text-editor-accent" : ""}`}
        />
        <button
          type="button"
          onClick={() => apply(undefined)}
          aria-pressed={!current}
          title="Plain captions: style each cue yourself"
          className={`editor-focus inline-flex h-8 flex-shrink-0 items-center gap-1.5 rounded-editor-sm border px-2.5 text-[12px] font-semibold transition-colors cursor-pointer ${
            current ? "border-editor-border bg-editor-card text-editor-text-muted hover:text-editor-text" : "border-editor-accent/70 bg-editor-accent/10 text-editor-accent"
          }`}
        >
          <Ban className="h-3.5 w-3.5" /> Plain
        </button>
      </div>
      <CaptionTemplateGallery
        value={current ?? null}
        onChange={apply}
        onLocked={upgrade}
        columns={3}
        scrollInside={false}
        family={family}
        onFamilyChange={setFamily}
      />
    </div>
  );
}
