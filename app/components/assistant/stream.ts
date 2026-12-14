// Reading Clipiro AI's reply: newline-delimited JSON, one event a line
// (lib/assistant/chat-routes.ts). Not validated here: the page and the server
// ship together, and a card type an old tab doesn't know draws nothing.

import type { AssistantAbout, AssistantStreamEvent } from "@clipiro/shared";

/** Refused before a reply started. `message` is the server's own words, when it sent any. */
export class ChatRefused extends Error {
  constructor(message: string, readonly code: string | null) {
    super(message);
  }
}

export async function sendMessage(text: string, about: AssistantAbout | undefined, signal: AbortSignal, onEvent: (e: AssistantStreamEvent) => void): Promise<void> {
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  const res = await fetch(`/api/assistant/messages?tz=${encodeURIComponent(tz)}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text, ...(about ? { about } : {}) }),
    signal,
  });
  if (!res.ok || !res.body) {
    const body = (await res.json().catch(() => null)) as { error?: unknown; code?: unknown } | null;
    throw new ChatRefused(typeof body?.error === "string" ? body.error : "", typeof body?.code === "string" ? body.code : null);
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let rest = "";
  for (;;) {
    const { done, value } = await reader.read();
    rest += done ? decoder.decode() : decoder.decode(value, { stream: true });
    const lines = rest.split("\n");
    rest = done ? "" : lines.pop()!;
    for (const line of lines) if (line.trim()) onEvent(JSON.parse(line) as AssistantStreamEvent);
    if (done) return;
  }
}
