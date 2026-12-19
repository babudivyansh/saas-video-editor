// Load test for Clipiro AI (PRD S9-5). Many people chatting at once, each
// message going through the real chat route (lib/assistant/chat-routes.ts):
// the allowance, the one-reply-at-a-time claim, the history, the tool loop,
// an action that changes a project in the editor, the saved reply. The model
// is a stand-in with a set delay, so it costs nothing and measures OUR side:
// Postgres, Redis and the server code, not Google's speed.
//
//   LOAD_USERS=40 LOAD_MESSAGES=5 LOAD_MODEL_MS=400 npm run load:assistant
//
// Needs a THROWAWAY database (its name must end in _ci, on localhost) with the
// migrations applied, and a Redis. Makes its own users and removes them.
// Exits 1 if any message failed, any change landed twice or not at all, or
// the 95th percentile is over LOAD_P95_MS.

import { NextRequest } from "next/server";
import type { Content, FunctionCall } from "@google/generative-ai";

const USERS = Number(process.env.LOAD_USERS ?? 40);
const MESSAGES = Number(process.env.LOAD_MESSAGES ?? 5);
const MODEL_MS = Number(process.env.LOAD_MODEL_MS ?? 400);
const P95_MS = Number(process.env.LOAD_P95_MS ?? 5000);

const db = new URL(process.env.DATABASE_URL ?? "postgresql://x@nowhere/x");
if (!["localhost", "127.0.0.1"].includes(db.hostname) || !db.pathname.endsWith("_ci")) {
  console.error("Refusing: DATABASE_URL must be a throwaway database on localhost whose name ends in _ci.");
  process.exit(1);
}
for (const k of ["JWT_SECRET", "AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "AWS_S3_BUCKET", "AWS_REGION", "RAZORPAY_KEY_ID", "RAZORPAY_KEY_SECRET", "RAZORPAY_WEBHOOK_SECRET"]) {
  process.env[k] ??= "load-not-a-real-secret-load-not-a-real-secret";
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const pct = (xs: number[], p: number) => xs.slice().sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor((p / 100) * xs.length))] ?? 0;

/** Three rounds, as a real edit takes: look at the project, change it, say so. The project is in the message. */
function standIn() {
  return (_history: Content[]) => {
    let round = 0;
    let projectId = "";
    return {
      sendMessageStream: async (request: unknown) => {
        if (round === 0) projectId = JSON.stringify(request).match(/projectId ([\w-]+)/)?.[1] ?? "";
        await sleep(MODEL_MS);
        const r = round++;
        const calls: FunctionCall[] | undefined =
          r === 0 ? [{ name: "get_editor_project", args: { projectId } }]
          : r === 1 ? [{ name: "edit_project", args: { projectId, changes: [{ action: "setSpeedAll", speed: 1.5 }] } }]
          : undefined;
        const text = r >= 2 ? "Done: every clip plays at 1.5×. Undo is on the card." : "";
        return {
          stream: (async function* () {
            if (text) yield { text: () => text };
          })(),
          response: Promise.resolve({ functionCalls: () => calls }),
        };
      },
    };
  };
}

async function main() {
  const { prisma } = await import("@/lib/prisma");
  const { setAssistantChat } = await import("@/lib/assistant/run");
  const { sendToChat } = await import("@/lib/assistant/chat-routes");
  const RUN = Math.random().toString(36).slice(2, 8);

  // People with a project open in the editor. Admins, so the web chat and its actions are on for them.
  const people: { userId: string; email: string; projectId: string }[] = [];
  for (let i = 0; i < USERS; i++) {
    const email = `load-${RUN}-${i}@test.invalid`;
    const u = await prisma.user.create({ data: { email, passwordHash: "x", role: "ADMIN" } });
    const a = await prisma.asset.create({ data: { userId: u.id, name: "take.mp4", s3Key: `load/${RUN}/${i}`, url: `https://clipiro-test.s3.amazonaws.com/load/${RUN}/${i}.mp4`, mimeType: "video/mp4", kind: "video", size: 1, duration: 60 } });
    const doc = { version: 1, aspect: "9:16", fps: 30, tracks: { video: [{ type: "video", id: "v1", assetId: a.id, srcIn: 0, timelineStart: 0, duration: 10, volume: 1, muted: false }], text: [], audio: [], image: [], caption: [], overlay: [] } };
    const p = await prisma.project.create({ data: { userId: u.id, title: `Load ${i}`, productType: "editor", status: "draft", editorDoc: doc } });
    people.push({ userId: u.id, email, projectId: p.id });
  }
  setAssistantChat(standIn());

  const times: number[] = [];
  const firstBytes: number[] = [];
  const errors: string[] = [];
  const started = Date.now();
  await Promise.all(
    people.map(async (p) => {
      for (let m = 0; m < MESSAGES; m++) {
        const t0 = Date.now();
        try {
          const req = new NextRequest("http://127.0.0.1/api/assistant/messages?tz=Asia%2FKolkata", {
            method: "POST",
            headers: { "content-type": "application/json", "x-forwarded-for": `10.0.${Math.floor(people.indexOf(p) / 250)}.${people.indexOf(p) % 250}` },
            body: JSON.stringify({ text: `speed up the edit, projectId ${p.projectId}`, about: { kind: "editor", id: p.projectId } }),
          });
          const res = await sendToChat(req, { userId: p.userId, email: p.email, sessionId: "load" }, "web");
          if (res.status !== 200 || !res.body) {
            errors.push(`${res.status} ${(await res.text()).slice(0, 120)}`);
            continue;
          }
          const reader = res.body.getReader();
          let first = 0;
          let body = "";
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            if (!first) first = Date.now() - t0;
            body += new TextDecoder().decode(value);
          }
          firstBytes.push(first);
          times.push(Date.now() - t0);
          if (/"type":"error"/.test(body)) errors.push(`stream error: ${body.match(/"type":"error"[^}]*/)?.[0]}`);
        } catch (e) {
          errors.push(String(e).slice(0, 160));
        }
      }
    }),
  );
  const wall = (Date.now() - started) / 1000;
  setAssistantChat(undefined);

  // Every message changed its project exactly once, and every card says done.
  const wrong: string[] = [];
  for (const p of people) {
    const project = await prisma.project.findUniqueOrThrow({ where: { id: p.projectId }, select: { editorVersion: true } });
    const actions = await prisma.assistantAction.groupBy({ by: ["status"], where: { userId: p.userId, tool: "edit_project" }, _count: true });
    const done = actions.find((a) => a.status === "done")?._count ?? 0;
    if (project.editorVersion !== 1 + done) wrong.push(`${p.email}: version ${project.editorVersion} after ${done} changes`);
    if (done !== MESSAGES) wrong.push(`${p.email}: ${done} of ${MESSAGES} changes done (${JSON.stringify(actions)})`);
  }

  await prisma.user.deleteMany({ where: { email: { startsWith: `load-${RUN}-` } } });

  const total = USERS * MESSAGES;
  console.log(`\n${USERS} people × ${MESSAGES} messages = ${total}, model delay ${MODEL_MS} ms a round (3 rounds a message)`);
  console.log(`done in ${wall.toFixed(1)} s, ${(times.length / wall).toFixed(1)} messages a second`);
  console.log(`whole reply: p50 ${pct(times, 50)} ms, p95 ${pct(times, 95)} ms, max ${Math.max(0, ...times)} ms`);
  console.log(`first byte:  p50 ${pct(firstBytes, 50)} ms, p95 ${pct(firstBytes, 95)} ms`);
  console.log(`our own time per message (reply minus model): p50 ${pct(times, 50) - 3 * MODEL_MS} ms, p95 ${pct(times, 95) - 3 * MODEL_MS} ms`);
  console.log(`failed: ${errors.length}${errors.length ? `\n  ${[...new Set(errors)].slice(0, 5).join("\n  ")}` : ""}`);
  console.log(`changes wrong: ${wrong.length}${wrong.length ? `\n  ${wrong.slice(0, 5).join("\n  ")}` : ""}`);
  await prisma.$disconnect();
  process.exit(errors.length || wrong.length || pct(times, 95) > P95_MS ? 1 : 0);
}

void main().catch((e) => {
  console.error(e);
  process.exit(1);
});
