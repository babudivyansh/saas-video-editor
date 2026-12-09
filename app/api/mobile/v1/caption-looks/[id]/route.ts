import type { NextRequest } from "next/server";
import { captionLookUpdateRequest } from "@clipiro/shared";
import { DELETE as webDelete, PATCH as webUpdate } from "@/app/api/caption-templates/mine/[id]/route";
import { callWeb, mobileJson, parseBody, withMobileAuth } from "@/lib/mobile/http";
import { lookRefusal } from "@/lib/mobile/caption-looks";

type Ctx = { params: Promise<{ id: string }> };

// PATCH  /api/mobile/v1/caption-looks/:id { name?, baseTemplateId?, style?, isDefault? } → { look }
// DELETE /api/mobile/v1/caption-looks/:id → { ok }
// The web routes find only the caller's own looks (404 otherwise).
export const PATCH = withMobileAuth(async (req: NextRequest, _auth, { params }: Ctx) => {
  const body = await parseBody(req, captionLookUpdateRequest);
  if (!body.ok) return body.res;
  const r = await callWeb(webUpdate, req, body.data, "PATCH", { id: (await params).id });
  if (r.status >= 400) return lookRefusal(r);
  return mobileJson({ look: r.json.template });
});

export const DELETE = withMobileAuth(async (req: NextRequest, _auth, { params }: Ctx) => {
  const r = await callWeb(webDelete, req, undefined, "DELETE", { id: (await params).id });
  if (r.status >= 400) return lookRefusal(r);
  return mobileJson({ ok: true as const });
});
