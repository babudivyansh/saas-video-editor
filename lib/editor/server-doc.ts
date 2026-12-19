// The editor's timeline document, read and written on the server (Clipiro AI
// edits a project from the chat, PRD S9-1/S9-2). Writes go through the same
// optimistic version check as the editor's autosave (PATCH /api/projects/{id}):
// an editor open on the project gets a 409 on its next save and shows its
// conflict banner, so neither side silently overwrites the other. The doc
// being replaced is kept in Version history, as the conflict banner's
// "Keep my version" keeps it.

import { prisma } from "@/lib/prisma";
import { snapshotDoc } from "@/lib/project-versions";
import { invalidateDashboardSummary } from "@/lib/dashboard-summary-cache";
import { MAX_DOC_BYTES, normalizeDoc, validateDoc, type TimelineDoc } from "./types";

export interface EditorProject {
  id: string;
  title: string;
  doc: TimelineDoc;
  version: number;
}

/** Their project's timeline, or null if it isn't theirs or has never been opened in the editor. */
export async function loadEditorDoc(userId: string, projectId: string): Promise<EditorProject | null> {
  const p = await prisma.project.findFirst({ where: { id: projectId, userId }, select: { id: true, title: true, editorDoc: true, editorVersion: true } });
  if (!p?.editorDoc) return null;
  const raw = p.editorDoc as unknown as TimelineDoc;
  if (typeof raw !== "object" || raw.version !== 1 || typeof raw.tracks !== "object") return null;
  return { id: p.id, title: p.title, doc: normalizeDoc(raw), version: p.editorVersion };
}

export type SaveResult = { ok: true; version: number } | { ok: false; why: "conflict" | "invalid" | "too_big" };

/** Saves `doc` if the project is still at `expectedVersion`. Returns the new version. */
export async function saveEditorDoc(userId: string, project: EditorProject, doc: TimelineDoc): Promise<SaveResult> {
  if (validateDoc(doc)) return { ok: false, why: "invalid" };
  if (JSON.stringify(doc).length > MAX_DOC_BYTES) return { ok: false, why: "too_big" };
  const claimed = await prisma.project.updateMany({
    where: { id: project.id, userId, editorVersion: project.version },
    data: { editorDoc: doc as object, editorVersion: { increment: 1 } },
  });
  if (claimed.count === 0) return { ok: false, why: "conflict" };
  await snapshotDoc(project.id, project.doc, project.version, "overwrite");
  await invalidateDashboardSummary(userId).catch(() => {});
  return { ok: true, version: project.version + 1 };
}

/**
 * Reads, changes and saves, trying again if an autosave lands in between.
 * `change` returns null (or throws an Error with a reason for the person) when
 * there is nothing it can do.
 */
export async function changeEditorDoc(
  userId: string,
  projectId: string,
  change: (doc: TimelineDoc) => TimelineDoc | null,
): Promise<{ ok: true; before: EditorProject; version: number; doc: TimelineDoc } | { ok: false; why: string }> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const project = await loadEditorDoc(userId, projectId);
    if (!project) return { ok: false, why: "That project isn't in the editor any more." };
    let next: TimelineDoc | null;
    try {
      next = change(structuredClone(project.doc));
    } catch (e) {
      return { ok: false, why: e instanceof Error ? e.message : "That change didn't work." };
    }
    if (!next) return { ok: false, why: "There was nothing to change." };
    const saved = await saveEditorDoc(userId, project, next);
    if (saved.ok) return { ok: true, before: project, version: saved.version, doc: next };
    if (saved.why === "too_big") return { ok: false, why: "The project would be too big to save." };
    if (saved.why === "invalid") return { ok: false, why: "That change would break the timeline, so it wasn't made." };
  }
  return { ok: false, why: "The project kept changing while this ran. Try again in a moment." };
}
