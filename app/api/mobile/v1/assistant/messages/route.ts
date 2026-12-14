import { clearChat, readChat, sendToChat } from "@/lib/assistant/chat-routes";
import { withMobileAuth } from "@/lib/mobile/http";

// Clipiro AI in the Android app (mobile Phase 13). One ongoing chat per
// person, shared with the web and free within an allowance. The work is in
// lib/assistant/chat-routes.ts; this adds the app's sign-in and its card list.

// GET /api/mobile/v1/assistant/messages → { messages, remaining, limit }
export const GET = withMobileAuth((req, auth) => readChat(req, auth, "android"));

// DELETE /api/mobile/v1/assistant/messages → { ok }: "New chat".
export const DELETE = withMobileAuth((_req, auth) => clearChat(auth));

// POST /api/mobile/v1/assistant/messages?tz= { text } → the reply, streamed.
export const POST = withMobileAuth((req, auth) => sendToChat(req, auth, "android"));
