import type { NextRequest } from "next/server";
import { autoEditStartRequest } from "@clipiro/shared";
import { GET as webAutoEditGet, POST as webAutoEditStart } from "@/app/api/auto-edit/route";
import { requireAdmin } from "@/lib/auth";
import { AUTO_EDIT_LIVE } from "@/lib/auto-edit/launch";
import { callWeb, mobileError, mobileJson, parseBody, webError, withMobileAuth } from "@/lib/mobile/http";
import { redis } from "@/lib/redis";

// GET  /api/mobile/v1/auto-edit → { live, templates, defaultTemplateId, credits, maxSec, freeMaxSec }
// POST /api/mobile/v1/auto-edit { assetId, templateId, pace, format, layers, instructions, idempotencyKey? }
//      → 202 { projectId }
// Both wrap the web's Auto Edit route (TOOL-T4): its launch switch (403
// coming_soon for everyone but admins until launch), length and Free-plan
// limits, the Clip Minutes + credits charge and refunds. The web start has no
// idempotency key, so a replayed key here answers with the first edit (Redis,
// 1 h) instead of charging a second, like AutoClip starts.

const KEY_TTL_SEC = 60 * 60;
const startKey = (userId: string, key: string) => `mobile:autoedit:idem:${userId}:${key}`;

export const GET = withMobileAuth(async (req: NextRequest) => {
  const r = await callWeb(webAutoEditGet, req, undefined, "GET", undefined, {});
  if (r.status >= 400) return webError(r);
  const live = AUTO_EDIT_LIVE || !!(await requireAdmin(req));
  return mobileJson({
    live,
    templates: r.json.templates ?? [],
    defaultTemplateId: r.json.defaultTemplateId,
    credits: r.json.credits,
    maxSec: r.json.maxSec,
    freeMaxSec: r.json.freeMaxSec,
  });
});

export const POST = withMobileAuth(async (req: NextRequest, auth) => {
  const body = await parseBody(req, autoEditStartRequest);
  if (!body.ok) return body.res;
  const b = body.data;
  const key = b.idempotencyKey ? startKey(auth.userId, b.idempotencyKey) : null;
  if (key && !(await redis.setNx(key, "pending", KEY_TTL_SEC))) {
    const projectId = await redis.get(key);
    if (projectId && projectId !== "pending") return mobileJson({ projectId }, 202);
    return mobileError(409, "This Auto Edit is already starting.", { code: "already_starting" });
  }
  try {
    const r = await callWeb(webAutoEditStart, req, {
      assetId: b.assetId,
      templateId: b.templateId,
      instructions: b.instructions,
      options: { pace: b.pace, format: b.format, layers: b.layers },
    });
    if (r.status >= 400 || typeof r.json.projectId !== "string") {
      if (key) await redis.del(key);
      if (r.status === 402) {
        return mobileError(402, String(r.json.error ?? "Not enough balance."), { code: r.json.code, required: r.json.required, balance: r.json.balance });
      }
      return r.status >= 400 ? webError(r) : mobileError(500, "Auto Edit started but can't be tracked. Try again.");
    }
    if (key) await redis.set(key, r.json.projectId, "EX", KEY_TTL_SEC);
    return mobileJson({ projectId: r.json.projectId }, 202);
  } catch (e) {
    if (key) await redis.del(key);
    throw e;
  }
});
