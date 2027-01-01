import { prisma } from "@/lib/prisma";
import { auditEvent } from "@/lib/admin/audit";
import { alertStaff } from "@/lib/admin/staff-alerts";

// Three refused requests or withheld clips in a day pause Video Studio for
// that user for 24 hours.

export const BLOCKED_ACTION = "video_studio.blocked";
const DAY = 86_400_000;
const LIMIT = 3;

/** When the pause ends, or null. `times` is newest first. */
export function pauseEnd(times: Date[], now: Date): Date | null {
  for (let i = 0; i + LIMIT - 1 < times.length; i++) {
    const end = times[i].getTime() + DAY;
    if (end <= now.getTime()) return null;
    if (times[i].getTime() - times[i + LIMIT - 1].getTime() <= DAY) return new Date(end);
  }
  return null;
}

export async function pausedUntil(userId: string, now = new Date()): Promise<Date | null> {
  const rows = await prisma.auditLog.findMany({
    where: { adminId: userId, actorType: "user", action: BLOCKED_ACTION, createdAt: { gt: new Date(now.getTime() - 2 * DAY) } },
    orderBy: { createdAt: "desc" }, select: { createdAt: true }, take: 50,
  });
  return pauseEnd(rows.map((r) => r.createdAt), now);
}

export async function recordBlocked(userId: string, stage: "words" | "picture" | "clip" | "news", reason: string, details: Record<string, unknown> = {}): Promise<void> {
  await auditEvent({ actorId: userId, actorType: "user", action: BLOCKED_ACTION, targetId: userId, reason, after: { stage, ...details } });
  const until = await pausedUntil(userId).catch(() => null);
  if (until) {
    await alertStaff(`video-studio-paused:${userId}:${until.toISOString().slice(0, 10)}`, {
      title: "Video Studio paused for a user",
      summary: "Three requests or clips were refused by the content policy within a day.",
      tone: "warning",
      rows: [{ label: "Last reason", value: reason }, { label: "Paused until", value: until.toISOString() }],
      href: `/admin/users/${encodeURIComponent(userId)}`, hrefLabel: "Open user",
    });
  }
}
