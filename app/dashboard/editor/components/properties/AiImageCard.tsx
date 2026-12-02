"use client";

// AI actions on an image clip (editor Phase 7): Remove background runs the
// clip's picture through the Background Remover tool and swaps the cut-out
// (a transparent PNG) onto the clip as one undo step. The original stays in
// Assets; the result is also saved there.

import React, { useState } from "react";
import { Eraser } from "lucide-react";
import { useEditorStore } from "../../store/editorStore";
import type { ImageClip } from "@/lib/editor/types";
import { useAssets } from "../panels/shared/assetData";
import { Button, PropertyCard, showPanelToast } from "../ui";
import { runToolOnAsset } from "./toolJob";

export default function AiImageCard({ clip }: { clip: ImageClip }) {
  const { assets } = useAssets("image");
  const asset = assets.find((a) => a.id === clip.assetId);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const removeBg = async () => {
    if (!asset) return setError("This picture isn't loaded yet.");
    setBusy(true);
    setError(null);
    try {
      const assetId = await runToolOnAsset("/api/tools/background-remover", asset);
      useEditorStore.getState().updateClip("image", clip.id, { assetId });
      showPanelToast("Background removed");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Remove background failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <PropertyCard title="AI" collapsible={false}>
      <Button variant="subtle" size="sm" onClick={removeBg} disabled={busy} className={busy ? "editor-thinking" : ""}>
        <Eraser className="h-3.5 w-3.5" /> {busy ? "Removing background…" : "Remove background"}
      </Button>
      <p className="text-[11px] leading-snug text-editor-text-faint">Uses the Background Remover tool and its price. Undo with Ctrl+Z.</p>
      {error && <p role="alert" className="text-xs text-red-400">{error}</p>}
    </PropertyCard>
  );
}
