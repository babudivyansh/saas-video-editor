import { NextResponse, type NextRequest } from "next/server";
import { getAuthUser } from "@/lib/auth";
import type { ActionAnswer } from "./actions";
import { admit } from "./chat-routes";
import type { ToolContext } from "./tools/types";

// What /api/assistant/actions/* share: who is pressing, and what they get back.

type Params = { params: Promise<{ id: string }> };

/** A signed-in press on one action. The session says who; nothing in the request can. */
export const onAction =
  (handler: (ctx: ToolContext, id: string, req: NextRequest) => Promise<ActionAnswer>) =>
  async (req: NextRequest, { params }: Params): Promise<NextResponse> => {
    const auth = await getAuthUser(req);
    if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    // Closed for them altogether: they can still see, cancel and undo what it did, but not start anything.
    const caller = (await admit(auth.userId, "web")) ?? { isAdmin: false, canAct: false };
    const out = await handler({ userId: auth.userId, tz: "UTC", now: new Date(), client: "web", ...caller, req }, (await params).id, req);
    return out.ok ? NextResponse.json({ action: out.action }, { headers: { "Cache-Control": "no-store" } }) : NextResponse.json({ error: out.error, code: out.code }, { status: out.status });
  };
