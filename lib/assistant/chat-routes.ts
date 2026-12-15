import { NextResponse, type NextRequest } from "next/server";
import { assistantSendRequest, type AssistantStreamEvent } from "@clipiro/shared";
import { noteAssistantSpend } from "@/lib/admin/staff-alerts";
import type { TokenPayload } from "@/lib/auth";
import { env } from "@/lib/env";
import { logger } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import type { RequestClient } from "@/lib/request-client";
import { timezoneSchema } from "@/lib/social/schemas";
import { describeAbout } from "./about";
import { cardFilter, eventFor, messageFor } from "./cards";
import { cardsNow, chatOverride, noUsage, runAssistant, toHistory } from "./run";
import { allowanceOf, claimReply, clear, giveBack, history, prune, recordReply, releaseReply, remaining, save, takeMessage } from "./store";
import { suggestionsFor } from "./suggestions";
import { actionsOpenTo, assistantOpenTo } from "./switches";

// Clipiro AI's chat, shared by /api/assistant/messages (web) and
// /api/mobile/v1/assistant/messages (the Android app). Both see the same
// conversation and the same allowance; each gets only the cards it can show.

/** A reply that isn't finished by now ends with what it has. */
const REPLY_TIMEOUT_MS = 120_000;

const fail = (status: number, error: string, code: string) => NextResponse.json({ error, code }, { status });
const unavailable = () => fail(503, "Clipiro AI isn’t available right now.", "assistant_unavailable");

const tzOf = (req: NextRequest) => {
  const parsed = timezoneSchema.safeParse(req.nextUrl.searchParams.get("tz") ?? "UTC");
  return parsed.success ? parsed.data : "UTC";
};

/** The caller, if Clipiro AI is switched on for them here. */
export async function admit(userId: string, client: RequestClient): Promise<{ isAdmin: boolean; canAct: boolean } | null> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { role: true } });
  const who = { userId, isAdmin: user?.role === "ADMIN" };
  if (!(await assistantOpenTo(who, client))) return null;
  // Only the web can show action cards.
  return { isAdmin: who.isAdmin, canAct: client === "web" && (await actionsOpenTo(who)) };
}

/** GET → { messages, remaining, limit, suggestions? } */
export async function readChat(req: NextRequest, auth: TokenPayload, client: RequestClient): Promise<Response> {
  const caller = await admit(auth.userId, client);
  if (!caller) return unavailable();
  const shows = cardFilter(client, req.headers);
  const [messages, left] = await Promise.all([history(auth.userId), remaining(auth.userId)]);
  const suggestions = client === "web" && !messages.length ? { suggestions: await suggestionsFor(auth.userId, caller.canAct) } : {};
  return NextResponse.json({ messages: messages.map((m) => messageFor(m, shows)), ...left, ...suggestions }, { headers: { "Cache-Control": "no-store" } });
}

/** DELETE → { ok }: "New chat". Open even when the assistant is off: it's the person's own data. */
export async function clearChat(auth: TokenPayload): Promise<Response> {
  await clear(auth.userId);
  return NextResponse.json({ ok: true });
}

/**
 * POST ?tz= { text, about? } → a stream of newline-delimited AssistantStreamEvent: the
 * saved question, text as it's written, tool status and cards, then the saved
 * reply (or an error). Closing the connection stops the reply; what was
 * written by then is kept.
 */
export async function sendToChat(req: NextRequest, auth: TokenPayload, client: RequestClient): Promise<Response> {
  const { userId } = auth;
  const caller = await admit(userId, client);
  if (!caller) return unavailable();
  const body = assistantSendRequest.safeParse(await req.json().catch(() => null));
  if (!body.success) return fail(400, body.error.issues[0]?.message ?? "Invalid request", "invalid_request");
  if (!env.GEMINI_API_KEY && !chatOverride()) return unavailable();
  if (!(await claimReply(userId, REPLY_TIMEOUT_MS / 1000 + 15))) return fail(409, "Clipiro AI is still answering your last message.", "assistant_busy");

  // From here the claim is held: every way out has to release it.
  const prepare = async () => {
    const allowance = await allowanceOf(userId);
    const taken = await takeMessage(userId, allowance);
    if (taken !== "ok") {
      return {
        refused:
          taken === "day"
            ? fail(429, `You’ve sent today’s ${allowance.day} messages to Clipiro AI. It resets in 24 hours.`, "assistant_limit")
            : fail(429, `You’ve sent this month’s ${allowance.month} messages to Clipiro AI.`, "assistant_limit"),
      };
    }
    try {
      const [earlier, about] = await Promise.all([history(userId), describeAbout(userId, body.data.about)]);
      return { allowance, earlier, about, question: await save(userId, "user", body.data.text) };
    } catch (e) {
      await giveBack(userId).catch(() => {});
      throw e;
    }
  };
  const prepared = await prepare().catch(async (e: unknown) => {
    await releaseReply(userId);
    throw e;
  });
  if ("refused" in prepared) {
    await releaseReply(userId);
    return prepared.refused!;
  }
  const { allowance, earlier, about, question } = prepared;
  void prune(userId).catch(() => {});

  const tz = tzOf(req);
  const shows = cardFilter(client, req.headers);
  const stop = new AbortController();
  req.signal?.addEventListener("abort", () => stop.abort(), { once: true });
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    stop.abort();
  }, REPLY_TIMEOUT_MS);

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (e: AssistantStreamEvent) => {
        const seen = eventFor(e, shows);
        if (!seen) return;
        try {
          controller.enqueue(encoder.encode(`${JSON.stringify(seen)}\n`));
        } catch {
          stop.abort(); // the person is gone: stop writing, keep what there is
        }
      };
      send({ type: "user", message: question });
      let wrote = false;
      const usage = noUsage();
      let outcome: "done" | "stopped" | "failed" = "done";
      try {
        const reply = await runAssistant(
          { ctx: { userId, tz, now: new Date(), client, ...caller, req }, history: toHistory(earlier), text: [cardsNow(earlier), about, body.data.text].filter(Boolean).join("\n"), startChat: chatOverride(), signal: stop.signal, usage },
          (e) => {
            if (e.type === "text" || e.type === "card") wrote = true;
            send(e);
          },
        );
        if (reply.stopped) outcome = "stopped";
        const empty = !reply.text && !reply.cards.length;
        if (empty && timedOut) throw new Error("reply timed out with nothing written");
        // Stopped before the first word: there is no reply to keep.
        if (!(empty && reply.stopped)) {
          const saved = await save(userId, "assistant", reply.text || "Done.", reply.cards);
          send({ type: "done", message: saved, remaining: (await remaining(userId, allowance)).remaining });
        }
      } catch (e) {
        outcome = "failed";
        logger.error("assistant", `reply failed for ${userId}`, e);
        // Nothing reached the person: the message doesn't count.
        if (!wrote) await giveBack(userId).catch(() => {});
        send({ type: "error", error: "Clipiro AI couldn’t answer just now. Try again.", code: "assistant_failed" });
      } finally {
        clearTimeout(timer);
        await releaseReply(userId).catch(() => {});
        await recordReply(userId, client, outcome, usage).then(noteAssistantSpend).catch((e: unknown) => logger.warn("assistant", "reply cost not recorded", { reason: String(e).slice(0, 200) }));
        try {
          controller.close();
        } catch {
          /* already closed by the person */
        }
      }
    },
    cancel() {
      stop.abort();
    },
  });
  return new Response(stream, {
    headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store", "X-Accel-Buffering": "no" },
  });
}
