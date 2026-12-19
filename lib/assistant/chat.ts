// One Gemini conversation, with our own history.
//
// The SDK's ChatSession can't be used with tools on the Gemini 3 models
// (reproduced 2026-12-14). It rebuilds each reply from known fields, which
// drops the `thoughtSignature` those models attach to a tool call, and it
// skips saving a reply whose stream ended in an empty text part. The next
// request then carries a tool result with no tool call before it, and Google
// answers 400 "function response turn comes immediately after a function call
// turn". Here every part is kept exactly as it arrived and sent back.

import { GoogleGenerativeAI, type Content, type FunctionCall, type FunctionDeclaration, type Part } from "@google/generative-ai";
import { env } from "@/lib/env";
import { logger } from "@/lib/logger";
import { isGeminiModelRetired, isGeminiOverloaded } from "@/lib/gemini-overload";
import { ASSISTANT_FALLBACK_MODEL, ASSISTANT_MODEL, type Usage } from "./model";

/** The slice of a Gemini chat the loop uses (so tests can stand one in). */
export interface ChatLike {
  /** `tools`: what the model is told about for this round (./tool-groups.ts); otherwise the chat's own. */
  sendMessageStream(request: string | Part[], o?: { signal?: AbortSignal; tools?: FunctionDeclaration[] }): Promise<{
    stream: AsyncIterable<{ text(): string }>;
    /** Settles once `stream` has been read to its end. */
    response: Promise<{ functionCalls(): FunctionCall[] | undefined }>;
    /** Tokens used so far; right even when the stream was stopped partway. */
    used?(): Usage;
  }>;
}
export type StartChat = (history: Content[]) => ChatLike;

/** A streamed chunk as Google sends it; the SDK passes unknown fields through. */
export interface RawChunk {
  text(): string;
  candidates?: { content?: { parts?: Part[] } }[];
  usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number };
}
export type Generate = (contents: Content[], signal?: AbortSignal, tools?: FunctionDeclaration[]) => Promise<{ stream: AsyncIterable<RawChunk> }>;

/** Nothing to send back: an empty text part with no signature on it. */
const isEmptyPart = (p: Part) => {
  const { text, ...rest } = p as { text?: string };
  return text === "" && Object.keys(rest).length === 0;
};

/** A chat that keeps its own history. A turn is recorded only once it has fully arrived. */
export function historyChat(model: string, generate: Generate, from: Content[]): ChatLike & { getHistory(): Content[] } {
  const history = [...from];
  return {
    getHistory: () => [...history],
    async sendMessageStream(request, o = {}) {
      const asked: Content = { role: "user", parts: typeof request === "string" ? [{ text: request }] : request };
      const { stream } = await generate([...history, asked], o.signal, o.tools);
      const parts: Part[] = [];
      let usage: Usage = { model, inputTokens: 0, outputTokens: 0 };
      let settle!: { resolve: () => void; reject: (e: unknown) => void };
      const finished = new Promise<void>((resolve, reject) => (settle = { resolve, reject }));
      const response = finished.then(() => ({
        functionCalls: () => {
          const calls = parts.flatMap((p) => (p.functionCall ? [p.functionCall] : []));
          return calls.length ? calls : undefined;
        },
      }));
      // A stream that breaks throws in the loop, which then never awaits this
      // one: without a handler it would be an unhandled rejection.
      response.catch(() => {});
      return {
        response,
        used: () => usage,
        stream: (async function* () {
          try {
            for await (const chunk of stream) {
              for (const p of chunk.candidates?.[0]?.content?.parts ?? []) if (!isEmptyPart(p)) parts.push(p);
              const u = chunk.usageMetadata; // running totals: the last one counts
              if (u) usage = { model, inputTokens: u.promptTokenCount ?? 0, outputTokens: (u.candidatesTokenCount ?? 0) + (u.thoughtsTokenCount ?? 0) };
              yield chunk;
            }
            if (parts.length) history.push(asked, { role: "model", parts });
            settle.resolve();
          } catch (e) {
            settle.reject(e);
            throw e;
          }
        })(),
      };
    },
  };
}

/**
 * A chat on ASSISTANT_MODEL that moves to the fallback model, history and all,
 * the first time Google answers that the model is retired for this key (404)
 * or overloaded (503/429). A turn is only in the history once it succeeded,
 * so the refused message is simply sent again.
 */
export function withChatFallback<C extends ChatLike & { getHistory(): Content[] }>(
  start: (model: string, history: Content[]) => C,
  history: Content[],
): ChatLike {
  let chat = start(ASSISTANT_MODEL, history);
  let fellBack = false;
  return {
    async sendMessageStream(request, o) {
      try {
        return await chat.sendMessageStream(request, o);
      } catch (err) {
        if (fellBack || !(isGeminiModelRetired(err) || isGeminiOverloaded(err))) throw err;
        fellBack = true;
        logger.warn("assistant", `${ASSISTANT_MODEL} unavailable, using ${ASSISTANT_FALLBACK_MODEL}`, { reason: String(err).slice(0, 200) });
        chat = start(ASSISTANT_FALLBACK_MODEL, chat.getHistory());
        return chat.sendMessageStream(request, o);
      }
    },
  };
}

/** Per model round, stream included, so a stalled call ends the reply instead of hanging it. */
const ROUND_TIMEOUT_MS = 60_000;

/** One model, no fallback (the evaluation script compares models with this). */
export function chatOn(model: string, history: Content[], o: { systemInstruction: string; tools: FunctionDeclaration[] }) {
  const m = new GoogleGenerativeAI(env.GEMINI_API_KEY!).getGenerativeModel({ model, systemInstruction: o.systemInstruction });
  return historyChat(
    model,
    async (contents, signal, tools = o.tools) =>
      m.generateContentStream({ contents, ...(tools.length ? { tools: [{ functionDeclarations: tools }] } : {}) }, { timeout: ROUND_TIMEOUT_MS, ...(signal ? { signal } : {}) }) as unknown as Promise<{ stream: AsyncIterable<RawChunk> }>,
    history,
  );
}

export const geminiChat = (history: Content[], o: { systemInstruction: string; tools: FunctionDeclaration[] }): ChatLike =>
  withChatFallback((model, from) => chatOn(model, from, o), history);
