import type { EditorCreateRequest, TimelineDoc } from "@clipiro/shared";
import { router } from "expo-router";
import { editor, projects } from "@/lib/api";
import { apiErrorMessage } from "@/lib/errors";

// The ways into the editor: open an existing edit, or start one (from a
// clip, a file in Assets, or blank) and open it.

export function openEdit(projectId: string) {
  router.push({ pathname: "/editor", params: { projectId } });
}

/**
 * Edits started blank in this app session. The editor needs a project id from
 * the first second, so "Start from scratch" creates one up front; if the person
 * leaves without adding anything, discardIfEmpty deletes it again. Found in the
 * Sprint 1 device run (2026-12-06): every tap on Create → Editor left an empty
 * "Untitled edit" in Projects, the same problem the web fixed in PR #205.
 */
const blankEdits = new Set<string>();

/** Creates the edit on the server, then opens it. Returns the error line on failure (for a toast). */
export async function startEdit(req: EditorCreateRequest): Promise<string | null> {
  try {
    const { projectId } = await editor.create(req);
    if (req.from === "blank") blankEdits.add(projectId);
    openEdit(projectId);
    return null;
  } catch (e) {
    return apiErrorMessage(e);
  }
}

/** True when nothing was ever put on any track. */
export function isEmptyDoc(doc: TimelineDoc): boolean {
  return Object.values(doc.tracks).every((track) => !track || track.length === 0);
}

/**
 * Deletes a blank edit the person left without adding anything to.
 * Returns true when it deleted one (so the caller refreshes the lists).
 * Edits opened from a clip, an asset or an existing draft are never touched.
 */
export async function discardIfEmpty(projectId: string | null, doc: TimelineDoc): Promise<boolean> {
  if (!projectId || !blankEdits.has(projectId)) return false;
  blankEdits.delete(projectId);
  if (!isEmptyDoc(doc)) return false;
  try {
    await projects.remove(projectId);
    return true;
  } catch {
    return false; // an empty draft left behind is harmless; never block leaving
  }
}
