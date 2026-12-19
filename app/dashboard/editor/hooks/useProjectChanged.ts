"use client";

// Clipiro AI changed the project open here (PRD S9-1): load the saved copy, so
// the timeline shows the change. Only when nothing here is waiting to be
// saved; otherwise the next save meets the newer version and the "saved
// somewhere else" banner lets them choose, so no work is lost either way.

import { useEffect } from "react";
import { PROJECT_CHANGED } from "@/app/components/assistant/events";
import { useEditorStore } from "../store/editorStore";
import { reloadLatestProject } from "./useAutosave";

export function useProjectChanged(): void {
  useEffect(() => {
    const onChanged = (e: Event) => {
      const id = (e as CustomEvent<{ projectId?: string }>).detail?.projectId;
      const s = useEditorStore.getState();
      if (!id || id !== s.projectId || s.saveState !== "saved") return;
      void reloadLatestProject(id);
    };
    window.addEventListener(PROJECT_CHANGED, onChanged);
    return () => window.removeEventListener(PROJECT_CHANGED, onChanged);
  }, []);
}
