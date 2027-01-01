import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getAuthUser } from "@/lib/auth";
import { withRateLimit } from "@/lib/with-rate-limit";
import { recordFunnelEvent, recordUserEvent, REFUSAL_PLACES } from "@/lib/user-events";
import { SOURCE_REFUSALS } from "@/lib/autoclip-source";
import { UPGRADE_PLACEMENTS } from "@/lib/conversion";
import { STUDIO_ACTIONS, STUDIO_DETAILS, STUDIO_MODES } from "@/lib/video-studio/events";

// POST /api/events/funnel — the browser's half of the paywall funnel: an
// upgrade offer shown or clicked, the plans view opened, and a Razorpay
// checkout closed or failed (checkout STARTS are recorded server-side by
// /api/billing/checkout). Also a video refused before upload, which the server
// otherwise never hears about. Signed-in only; always 204 so analytics can never
// break the button that fired it.

const placement = z.enum(UPGRADE_PLACEMENTS);

const Body = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("upgrade_prompt"),
    placement,
    action: z.enum(["shown", "clicked"]),
    offer: z.enum(["trial", "pack", "plans"]).optional(),
  }),
  z.object({ type: z.literal("plans_viewed"), placement }),
  z.object({
    type: z.literal("checkout"),
    stage: z.enum(["dismissed", "failed"]),
    plan: z.string().min(1).max(60),
    placement,
    trial: z.boolean().optional(),
    reason: z.string().max(200).optional(),
  }),
  z.object({
    type: z.literal("source_refused"),
    reason: z.enum(SOURCE_REFUSALS),
    where: z.enum(REFUSAL_PLACES),
    sec: z.number().int().min(0).max(1_000_000).optional(),
  }),
  z.object({ type: z.literal("video_studio"), action: z.enum(STUDIO_ACTIONS), mode: z.enum(STUDIO_MODES), detail: z.enum(STUDIO_DETAILS).optional() }),
]);

async function handlePOST(req: NextRequest) {
  const auth = await getAuthUser(req);
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid event" }, { status: 400 });
  const e = parsed.data;

  if (e.type === "upgrade_prompt") {
    await recordFunnelEvent(auth.userId, { type: "upgrade_prompt", meta: { placement: e.placement, action: e.action, offer: e.offer } });
  } else if (e.type === "plans_viewed") {
    await recordFunnelEvent(auth.userId, { type: "plans_viewed", meta: { placement: e.placement } });
  } else if (e.type === "source_refused") {
    await recordUserEvent(auth.userId, "source_refused", { reason: e.reason, where: e.where, sec: e.sec });
  } else if (e.type === "video_studio") {
    // Opening it counts once a day; every use and every block counts.
    const day = new Date().toISOString().slice(0, 10);
    await recordUserEvent(auth.userId, "video_studio", { action: e.action, mode: e.mode, detail: e.detail }, e.action === "opened" ? `video_studio:${auth.userId}:${day}` : undefined);
  } else {
    await recordFunnelEvent(auth.userId, {
      type: "checkout",
      meta: { stage: e.stage, plan: e.plan, placement: e.placement, trial: e.trial, reason: e.reason },
    });
  }
  return new NextResponse(null, { status: 204 });
}

export const POST = withRateLimit(handlePOST, { limit: 60, windowSec: 60, keyBy: "user", name: "events:funnel" });
