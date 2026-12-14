import type { AssistantCard, AssistantMessage, AssistantStreamEvent } from "@clipiro/shared";
import type { RequestClient } from "@/lib/request-client";

// Which cards a client can show. The Android app checks every answer against
// the card types it was built with and rejects the WHOLE answer when it meets
// one it doesn't know, so one new web card in the shared conversation would
// stop the app's chat from opening. Its user agent is the same in every
// release, so the server can't tell old from new either: the app gets only the
// cards its first release knew, until an updated app lists what it can show in
// the `x-assistant-cards` header.

export const CARDS_HEADER = "x-assistant-cards";

/** The cards of the app's first release. Never add to this list. */
export const FIRST_ANDROID_CARDS = ["hooks", "caption", "best_time", "autoclip"] as const;

export type CardFilter = (card: { type: string }) => boolean;

export function cardFilter(client: RequestClient, headers: Headers): CardFilter {
  if (client === "web") return () => true; // shipped together with the server
  const asked = headers.get(CARDS_HEADER);
  const known = new Set<string>(asked ? asked.split(",").map((s) => s.trim()) : FIRST_ANDROID_CARDS);
  return (card) => known.has(card.type);
}

export function messageFor(message: AssistantMessage, shows: CardFilter): AssistantMessage {
  if (!message.cards) return message;
  const { cards, ...rest } = message;
  const kept: AssistantCard[] = cards.filter(shows);
  return kept.length ? { ...rest, cards: kept } : rest;
}

/** The event as this client may see it, or null to leave it out. */
export function eventFor(e: AssistantStreamEvent, shows: CardFilter): AssistantStreamEvent | null {
  if (e.type === "card") return shows(e.card) ? e : null;
  if (e.type === "done" || e.type === "user") return { ...e, message: messageFor(e.message, shows) };
  return e;
}
