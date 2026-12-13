import type { NextRequest } from "next/server";
import { buildLevel } from "@/lib/mobile/account";
import { mobileJson, withMobileAuth } from "@/lib/mobile/http";

// GET /api/mobile/v1/me/level → the creator level and the tasks that earn XP.
export const GET = withMobileAuth(async (_req: NextRequest, auth) => mobileJson(await buildLevel(auth.userId)));
