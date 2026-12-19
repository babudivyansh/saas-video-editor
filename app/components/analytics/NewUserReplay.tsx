"use client";

import { useEffect } from "react";
import * as Sentry from "@sentry/nextjs";
import { useAuth } from "@/app/components/AuthContext";
import { shouldRecordReplay } from "@/lib/new-user-replay";

/**
 * Starts a Sentry session replay for an account in its first days, inside the
 * app only, so the team can see why new signups leave Home without uploading
 * (December 2026: 25 of 28 never uploaded anything, and the data couldn't
 * say why). Every piece of text, every input and all media are masked
 * (instrumentation-client.ts), and nothing records when Analytics is switched
 * off on /cookies. Renders nothing.
 */
export function NewUserReplay() {
  const { user } = useAuth();
  const createdAt = user?.createdAt;
  useEffect(() => {
    if (!createdAt) return;
    if (!shouldRecordReplay({ createdAt, cookies: document.cookie, now: Date.now() })) return;
    const replay = Sentry.getReplay();
    try {
      replay?.start();
    } catch {
      // Already recording (e.g. an error started a buffer). Nothing to do.
    }
  }, [createdAt]);
  return null;
}
