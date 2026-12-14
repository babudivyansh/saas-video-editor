import { NextResponse, type NextRequest } from "next/server";
import { clearChat, readChat, sendToChat } from "@/lib/assistant/chat-routes";
import { getAuthUser, type TokenPayload } from "@/lib/auth";
import { withRateLimit } from "@/lib/with-rate-limit";

// Clipiro AI on the web (docs/assistant/WEB_ASSISTANT_PRD.md). The same
// conversation and allowance as the Android app; the work is in
// lib/assistant/chat-routes.ts. Open to admins only until Release 1
// (lib/assistant/switches.ts, "web").

const signedIn = (handler: (req: NextRequest, auth: TokenPayload) => Promise<Response>) => async (req: NextRequest) => {
  const auth = await getAuthUser(req);
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  return handler(req, auth);
};

// GET /api/assistant/messages → { messages, remaining, limit }
export const GET = withRateLimit(signedIn((req, auth) => readChat(req, auth, "web")), { limit: 60, windowSec: 60, keyBy: "user", name: "assistant:history" });

// POST /api/assistant/messages?tz= { text } → the reply, streamed as newline-delimited events.
export const POST = withRateLimit(signedIn((req, auth) => sendToChat(req, auth, "web")), { limit: 15, windowSec: 60, keyBy: "user", name: "assistant:send" });

// DELETE /api/assistant/messages → { ok }: "New chat".
export const DELETE = withRateLimit(signedIn((_req, auth) => clearChat(auth)), { limit: 20, windowSec: 60, keyBy: "user", name: "assistant:clear" });
