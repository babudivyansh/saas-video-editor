"use client";

// Clipiro AI over any dashboard page, the way Billing and Settings open:
//
//   const assistant = useAssistant();      // null when it's off for this person
//   assistant?.open({ text: "Find my best hooks" })
//
// Opens full screen, never as a side drawer. The same conversation has a page
// of its own at /dashboard/assistant.

import { createContext, useCallback, useContext, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import type { AssistantAbout } from "@clipiro/shared";
import { useAuth } from "@/app/components/AuthContext";
import { Modal } from "@/app/components/ui/Modal";
import { useAssistantChat, type AssistantChat } from "./useAssistantChat";
import { useAttachment, type AttachmentApi } from "./useAttachment";

// Only loaded once somebody opens it.
const ChatView = dynamic(() => import("./ChatView").then((m) => m.ChatView), { ssr: false });

interface AssistantApi {
  chat: AssistantChat;
  attachment: AttachmentApi;
  open: (o?: { text?: string }) => void;
  close: () => void;
  about: AssistantAbout | undefined;
  clearAbout: () => void;
}

const Ctx = createContext<AssistantApi | null>(null);

/** Null outside the dashboard shell, and while Clipiro AI is switched off for this person. */
export const useAssistant = () => useContext(Ctx);

/** What the address bar says is open, so "caption this one" works. */
export function aboutFromUrl(pathname: string, search: string): AssistantAbout | undefined {
  const params = new URLSearchParams(search);
  const editing = pathname === "/dashboard/editor" ? params.get("projectId") : null;
  if (editing) return { kind: "editor", id: editing };
  const project = pathname.match(/^\/dashboard\/projects\/(?!collections(?:\/|$))([^/]+)/)?.[1];
  if (project) {
    const clip = params.get("preview") ?? params.get("clip");
    return clip ? { kind: "clip", id: clip } : { kind: "project", id: decodeURIComponent(project) };
  }
  const asset = pathname.match(/^\/dashboard\/assets\/([^/]+)/)?.[1];
  return asset ? { kind: "asset", id: decodeURIComponent(asset) } : undefined;
}

export function AssistantProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const chat = useAssistantChat();
  const attachment = useAttachment();
  const [isOpen, setOpen] = useState(false);
  const [about, setAbout] = useState<AssistantAbout | undefined>();
  const { send } = chat;

  const open = useCallback(
    (o: { text?: string } = {}) => {
      const now = aboutFromUrl(window.location.pathname, window.location.search);
      setAbout(now);
      setOpen(true);
      if (o.text) void send(o.text, now);
    },
    [send],
  );
  const close = useCallback(() => setOpen(false), []);
  const clearAbout = useCallback(() => setAbout(undefined), []);
  const api = useMemo(() => ({ chat, attachment, open, close, about, clearAbout }), [chat, attachment, open, close, about, clearAbout]);

  return (
    <Ctx.Provider value={user?.assistant ? api : null}>
      {children}
      {user?.assistant && (
        <Modal open={isOpen} onClose={close} variant="fullscreen" ariaLabel="Clipiro AI" panelClassName="flex flex-col !overflow-hidden">
          <ChatView inOverlay />
        </Modal>
      )}
    </Ctx.Provider>
  );
}
