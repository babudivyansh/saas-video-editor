import type { AssistantAbout } from "@clipiro/shared";
import { prisma } from "@/lib/prisma";

/**
 * What the person has open, as a line for the model, or null if it isn't
 * theirs (or is gone): then the message is simply answered without it.
 */
export async function describeAbout(userId: string, about: AssistantAbout | undefined): Promise<string | null> {
  if (!about) return null;
  // Quoted, with quotes and line breaks dropped: a title is the person's
  // content and must not read as part of the instruction around it.
  const q = (title: string) => JSON.stringify(title.replace(/["\s]+/g, " ").slice(0, 120));
  if (about.kind === "project") {
    const p = await prisma.project.findFirst({ where: { id: about.id, userId }, select: { id: true, title: true } });
    return p && `[They have this project open: ${q(p.title)}, projectId ${p.id}. "This" or "it" means that project.]`;
  }
  if (about.kind === "editor") {
    const p = await prisma.project.findFirst({ where: { id: about.id, userId }, select: { id: true, title: true } });
    return p && `[They are in the video editor with this project open: ${q(p.title)}, projectId ${p.id}. "This", "it" or "the video" means that project. Change it with the editor tools; the editor reloads to show the change.]`;
  }
  if (about.kind === "clip") {
    const c = await prisma.clip.findFirst({ where: { id: about.id, project: { userId } }, select: { id: true, title: true, project: { select: { id: true, title: true } } } });
    return c && `[They have this clip open: ${q(c.title ?? "Untitled")}, clipId ${c.id}, from project ${q(c.project.title)}, projectId ${c.project.id}. "This" or "it" means that clip.]`;
  }
  const a = await prisma.asset.findFirst({ where: { id: about.id, userId }, select: { id: true, name: true, kind: true } });
  return a && `[They have this ${a.kind} from Assets open: ${q(a.name)}, assetId ${a.id}. "This" or "it" means that file.]`;
}
