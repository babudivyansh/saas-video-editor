import { randomUUID } from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { getAuthUser, getUserTier, requireAdmin } from "@/lib/auth";
import { withRateLimit } from "@/lib/with-rate-limit";
import { prisma } from "@/lib/prisma";
import { AUTO_EDIT_COMING_SOON_MESSAGE, AUTO_EDIT_LIVE } from "@/lib/auto-edit/launch";
import { AUTO_EDIT_TEMPLATES, parseAutoEditOptions } from "@/lib/auto-edit/templates";
import { startAutoEdit } from "@/lib/auto-edit/start-edit";
import { readAutoEditMeta } from "@/lib/auto-edit/meta";
import { BULK_MAX_VIDEOS, bulkAllowed } from "@/lib/auto-edit/billing";

// POST /api/auto-edit/bulk { assetIds, templateId?, options?, instructions? }
//   The Agency bulk queue (PRD Phase 4): up to BULK_MAX_VIDEOS takes edited
//   with the same style and settings, one project each, all tagged with one
//   batchId. Each edit is charged (and refunded) on its own, exactly like a
//   single one, and queues just behind single edits of the same plan. Stops at
//   the first take the balance can't cover; the rest are reported, not started.
// GET  /api/auto-edit/bulk?batch=<id>
//   Every edit of a batch with its status, for the batch view.

const TEMPLATE_IDS = new Set([...AUTO_EDIT_TEMPLATES.map((t) => t.id as string), "auto"]);

async function handlePOST(req: NextRequest) {
  const auth = await getAuthUser(req);
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const admin = await requireAdmin(req);
  if (!AUTO_EDIT_LIVE && !admin) {
    return NextResponse.json({ error: AUTO_EDIT_COMING_SOON_MESSAGE, code: "coming_soon" }, { status: 403 });
  }
  if (!admin && !bulkAllowed(await getUserTier(auth.userId))) {
    return NextResponse.json({ error: "Bulk Auto Edit is part of the Agency plan.", code: "plan" }, { status: 403 });
  }
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const assetIds = Array.isArray(body?.assetIds) ? [...new Set(body.assetIds.filter((x): x is string => typeof x === "string" && x.length > 0))] : [];
  if (assetIds.length < 2) return NextResponse.json({ error: "Pick at least 2 videos for a bulk edit." }, { status: 400 });
  if (assetIds.length > BULK_MAX_VIDEOS) return NextResponse.json({ error: `A bulk edit takes up to ${BULK_MAX_VIDEOS} videos.` }, { status: 400 });
  const templateId = typeof body?.templateId === "string" ? body.templateId : "auto";
  if (!TEMPLATE_IDS.has(templateId)) return NextResponse.json({ error: "Unknown template" }, { status: 400 });
  const options = parseAutoEditOptions(body?.options);
  const instructions = typeof body?.instructions === "string" ? body.instructions.trim().slice(0, 500) : "";

  const batchId = randomUUID();
  const results: { assetId: string; projectId?: string; error?: string }[] = [];
  let stopped: string | null = null;
  for (const assetId of assetIds) {
    if (stopped) { results.push({ assetId, error: "Not started" }); continue; }
    const res = await startAutoEdit({ userId: auth.userId, assetId, templateId, options, instructions, batchId, priorityOffset: 1 });
    const json = (await res.json().catch(() => ({}))) as { projectId?: string; error?: string };
    if (res.status === 202 && json.projectId) results.push({ assetId, projectId: json.projectId });
    else {
      results.push({ assetId, error: json.error ?? "Couldn't start this one" });
      // Out of minutes or credits (or the Free monthly cap): the rest would fail the same way.
      if (res.status === 402 || res.status === 403) stopped = json.error ?? "Stopped";
    }
  }
  const started = results.filter((r) => r.projectId).length;
  if (started === 0) return NextResponse.json({ error: results[0]?.error ?? "None of these could be started.", results }, { status: 400 });
  return NextResponse.json({ batchId, started, results, ...(stopped ? { stopped } : {}) }, { status: 202 });
}

async function handleGET(req: NextRequest) {
  const auth = await getAuthUser(req);
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const batchId = req.nextUrl.searchParams.get("batch") ?? "";
  if (!/^[0-9a-f-]{36}$/i.test(batchId)) return NextResponse.json({ error: "batch required" }, { status: 400 });
  const rows = await prisma.project.findMany({
    where: { userId: auth.userId, productType: "editor", subtitlesStyle: { path: ["autoEdit", "batchId"], equals: batchId } },
    orderBy: { createdAt: "asc" },
    select: { id: true, title: true, status: true, progress: true, failureReason: true, subtitlesStyle: true },
  });
  if (rows.length === 0) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json({
    batchId,
    items: rows.map((p) => {
      const meta = readAutoEditMeta(p.subtitlesStyle);
      return {
        projectId: p.id,
        title: p.title,
        status: p.status,
        progress: p.progress ?? 0,
        failureReason: p.failureReason,
        templateId: meta?.live?.templateId ?? meta?.templateId ?? null,
      };
    }),
  });
}

export const POST = withRateLimit(handlePOST, { limit: 5, windowSec: 60, keyBy: "user", name: "auto-edit:bulk" });
export const GET = withRateLimit(handleGET, { limit: 120, windowSec: 60, keyBy: "user", name: "auto-edit:bulk-status" });
