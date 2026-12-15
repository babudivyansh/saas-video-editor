"use client";

// The conversation: loading it, sending, streaming, stopping, retrying. Held
// by AssistantProvider rather than the chat view, so closing the overlay
// mid-reply doesn't lose the reply, and the page and overlay show one chat.

import { useCallback, useEffect, useRef, useState } from "react";
import type { AssistantAbout, AssistantActionView, AssistantCard, AssistantMessage, AssistantSuggestion } from "@clipiro/shared";
import { ChatRefused, sendMessage } from "./stream";

export interface ChatMessage extends AssistantMessage {
  /** Only on messages that aren't saved yet, or never were. */
  status?: "sending" | "failed";
  about?: AssistantAbout;
  /** Why it failed, in the server's words; null = no connection. */
  failure?: string | null;
  code?: string | null;
  /** Not a saved message, so it can't be reported. */
  local?: boolean;
}
/** The reply being written. */
export interface LiveReply {
  text: string;
  cards: AssistantCard[];
  status: string | null;
}
export type LoadState = "idle" | "loading" | "ready" | "failed" | "unavailable";

export interface AssistantChat {
  load: LoadState;
  messages: ChatMessage[];
  live: LiveReply | null;
  remaining: number | null;
  /** What to offer an empty conversation, once the server has said. */
  suggestions: AssistantSuggestion[] | null;
  /** The last finished reply, for screen readers. */
  announce: string;
  refresh: () => Promise<void>;
  send: (text: string, about?: AssistantAbout, retryId?: string) => Promise<void>;
  stop: () => void;
  /** An action card moved on: pressed, undone, or its job got further. */
  updateAction: (action: AssistantActionView) => void;
  /** False if it couldn't be cleared. */
  clear: () => Promise<boolean>;
}

const withAction = (cards: AssistantCard[], action: AssistantActionView): AssistantCard[] =>
  cards.map((c) => (c.type === "action" && c.action.id === action.id ? { type: "action", action } : c));

const EMPTY: LiveReply = { text: "", cards: [], status: null };

export function useAssistantChat(): AssistantChat {
  const [load, setLoad] = useState<LoadState>("idle");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [live, setLive] = useState<LiveReply | null>(null);
  const [remaining, setRemaining] = useState<number | null>(null);
  const [suggestions, setSuggestions] = useState<AssistantSuggestion[] | null>(null);
  const [announce, setAnnounce] = useState("");
  const running = useRef<AbortController | null>(null);
  const seq = useRef(0);
  /** Cards pressed while their reply was still being written: the finished reply arrives with the old state. */
  const pressed = useRef(new Map<string, AssistantActionView>());
  /** The saved conversation is on screen, not just what was sent from here. */
  const loaded = useRef(false);

  // Leaving the dashboard altogether stops a reply nobody will see finish.
  useEffect(() => () => running.current?.abort(), []);

  const refresh = useCallback(async () => {
    if (running.current) return;
    setLoad((s) => (s === "ready" ? s : "loading"));
    try {
      const res = await fetch("/api/assistant/messages");
      // Sent while this was loading: what's on screen is newer.
      if (running.current) return;
      if (res.status === 503) return setLoad("unavailable");
      if (!res.ok) throw new Error(String(res.status));
      const data = (await res.json()) as { messages: AssistantMessage[]; remaining: number; suggestions?: AssistantSuggestion[] };
      pressed.current.clear(); // the server's answer is newer
      setMessages(data.messages);
      setRemaining(data.remaining);
      if (data.suggestions) setSuggestions(data.suggestions);
      loaded.current = true;
      setLoad("ready");
    } catch {
      // A failed re-check keeps the conversation that's already there.
      setLoad((s) => (s === "ready" ? s : "failed"));
    }
  }, []);

  const send = useCallback(async (raw: string, about?: AssistantAbout, retryId?: string) => {
    const text = raw.trim();
    if (!text || running.current) return;
    const stop = new AbortController();
    running.current = stop;
    const newId = `local_${++seq.current}`;
    /** The message's id: ours until the server has saved it, then its own. */
    let id = retryId ?? newId;
    const sentAs = id;
    setMessages((m) =>
      retryId
        ? m.map((x) => (x.id === retryId ? { ...x, status: "sending" as const } : x))
        : [...m, { id: newId, role: "user", text, createdAt: new Date().toISOString(), status: "sending", about, local: true }],
    );
    setLoad("ready");
    setAnnounce("");
    // Mirrored outside state: needed whole when the reply ends or is stopped.
    let reply = EMPTY;
    const show = (next: LiveReply) => {
      reply = { ...next, cards: [...pressed.current.values()].reduce(withAction, next.cards) };
      setLive(reply);
    };
    show(EMPTY);
    let accepted = false;
    let ended = false;
    const add = (m: ChatMessage) => {
      const cards = m.cards && [...pressed.current.values()].reduce(withAction, m.cards);
      setMessages((all) => [...all, cards ? { ...m, cards } : m]);
    };
    const local = (t: string, cards: AssistantCard[] = []): ChatMessage => ({ id: `local_${++seq.current}`, role: "assistant", text: t, createdAt: new Date().toISOString(), local: true, ...(cards.length ? { cards } : {}) });
    const fail = (failure: string | null, code: string | null = null, at = id) => setMessages((m) => m.map((x) => (x.id === at ? { ...x, status: "failed" as const, failure, code } : x)));

    try {
      await sendMessage(text, about, stop.signal, (e) => {
        switch (e.type) {
          case "user":
            accepted = true;
            setMessages((m) => m.map((x) => (x.id === sentAs ? e.message : x)));
            id = e.message.id;
            return;
          case "text":
            return show({ ...reply, text: reply.text + e.delta, status: null });
          case "status":
            return show({ ...reply, status: e.label });
          case "card":
            return show({ ...reply, cards: [...reply.cards, e.card], status: null });
          case "done":
            ended = true;
            add(e.message);
            setRemaining(e.remaining);
            return setAnnounce(e.message.text);
          case "error":
            ended = true;
            add(local(e.error));
            return setAnnounce(e.error);
        }
      });
      // Closed without an ending: the server went away mid-reply.
      if (!ended) throw new Error("cut off");
    } catch (e) {
      const partial = reply.text || reply.cards.length > 0;
      if (partial) add(local(reply.text, reply.cards)); // the server keeps the same
      else if (!accepted && e instanceof ChatRefused) fail(e.message || null, e.code);
      else if (!stop.signal.aborted) fail(null);
      else if (!accepted) setMessages((m) => m.filter((x) => x.id !== sentAs)); // stopped before it was sent
    } finally {
      running.current = null;
      setLive(null);
      // Asked from Home or search before the chat had loaded: now bring in what
      // was said before. Not after a failure, which only exists here.
      if (ended && !loaded.current) void refresh();
    }
  }, [refresh]);

  const stop = useCallback(() => running.current?.abort(), []);

  const updateAction = useCallback((action: AssistantActionView) => {
    pressed.current.set(action.id, action);
    setMessages((all) => all.map((m) => (m.cards ? { ...m, cards: withAction(m.cards, action) } : m)));
    setLive((l) => l && { ...l, cards: withAction(l.cards, action) });
  }, []);

  const clear = useCallback(async () => {
    running.current?.abort();
    try {
      const res = await fetch("/api/assistant/messages", { method: "DELETE" });
      if (!res.ok) return false;
      setMessages([]);
      void refresh(); // and what to offer now
      return true;
    } catch {
      return false;
    }
  }, [refresh]);

  return { load, messages, live, remaining, suggestions, announce, refresh, send, stop, updateAction, clear };
}
