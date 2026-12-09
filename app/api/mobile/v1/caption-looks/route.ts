import type { NextRequest } from "next/server";
import { captionLookCreateRequest } from "@clipiro/shared";
import { GET as webList, POST as webCreate } from "@/app/api/caption-templates/mine/route";
import { callWeb, mobileJson, parseBody, withMobileAuth } from "@/lib/mobile/http";
import { lookRefusal } from "@/lib/mobile/caption-looks";

// GET  /api/mobile/v1/caption-looks → { looks, limit }
// POST /api/mobile/v1/caption-looks { name, baseTemplateId, style, isDefault } → 201 { look }
// The web's saved caption looks (CAP-005): the same rows Caption Studio's
// "My templates" shows, with its plan limit and template locks.
export const GET = withMobileAuth(async (req: NextRequest) => {
  const r = await callWeb(webList, req, undefined, "GET");
  if (r.status >= 400) return lookRefusal(r);
  return mobileJson({ looks: r.json.templates ?? [], limit: r.json.limit ?? 0 });
});

export const POST = withMobileAuth(async (req: NextRequest) => {
  const body = await parseBody(req, captionLookCreateRequest);
  if (!body.ok) return body.res;
  const r = await callWeb(webCreate, req, body.data);
  if (r.status >= 400) return lookRefusal(r);
  return mobileJson({ look: r.json.template }, 201);
});
