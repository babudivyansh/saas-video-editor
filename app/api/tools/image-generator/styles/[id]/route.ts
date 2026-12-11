import { NextRequest, NextResponse } from "next/server";
import { getAuthUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { withRateLimit } from "@/lib/with-rate-limit";

// DELETE /api/tools/image-generator/styles/:id — removes one of the user's
// saved styles. The images it pointed at stay in their Assets.

async function handleDELETE(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const auth = await getAuthUser(req);
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id } = await ctx.params;
  const { count } = await prisma.imageStyle.deleteMany({ where: { id, userId: auth.userId } });
  if (!count) return NextResponse.json({ error: "That style no longer exists." }, { status: 404 });
  return NextResponse.json({ ok: true });
}

export const DELETE = withRateLimit(handleDELETE, { limit: 30, windowSec: 60, keyBy: "user", name: "tools:image-generator:styles:delete" });
