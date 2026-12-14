"use client";

// Clipiro AI on a page of its own. The same conversation as the overlay every
// other dashboard page opens (app/components/assistant).

import { useTranslations } from "next-intl";
import { useAssistant } from "@/app/components/assistant/AssistantContext";
import { ChatView } from "@/app/components/assistant/ChatView";
import { useAuth } from "@/app/components/AuthContext";

export default function AssistantPage() {
  const t = useTranslations("Assistant");
  const { user } = useAuth();
  const assistant = useAssistant();
  if (assistant) return <div className="flex h-full flex-col"><ChatView /></div>;
  // Signed in, and it's off for them. Before that, nothing is known yet.
  return user ? <p className="px-4 py-24 text-center text-sm text-fg-muted">{t("unavailable")}</p> : null;
}
