// Runs the request set (./cases.ts) through Clipiro AI's real loop, prompt and tool
// declarations against a live model, with a made-up account behind the tools.
//
//   npm run eval:assistant                         the model in lib/assistant/model.ts
//   npm run eval:assistant -- gemini-3.6-flash     another one (or several)
//   npm run eval:assistant -- --only 12,40         some requests, with full replies
//   EVAL_ALL_TOOLS=1 npm run eval:assistant         every tool on every round (before S8-6), to compare
//
// Needs GEMINI_API_KEY. A full run costs a few cents. Run it before any change
// to the model, the prompt or a tool. Exits 1 below the pass marks.

import fs from "node:fs";
import type { Case } from "./cases";
import type { Called } from "./fixture";
import type { Mark } from "./grade";

// lib/env.ts insists on these; nothing here connects to anything but Gemini.
for (const k of ["DATABASE_URL", "JWT_SECRET", "AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "AWS_S3_BUCKET", "AWS_REGION", "RAZORPAY_KEY_ID", "RAZORPAY_KEY_SECRET", "RAZORPAY_WEBHOOK_SECRET"]) {
  process.env[k] = k === "DATABASE_URL" ? "postgresql://eval:eval@127.0.0.1:1/eval" : "eval-not-a-real-secret-eval-not-a-real-secret";
}

// Importing the tools also opens the app's Redis client, which has nothing to
// connect to here and says so every second.
for (const m of ["error", "warn", "log"] as const) {
  const print = console[m].bind(console);
  console[m] = (...a: unknown[]) => void (a.some((x) => String(x).includes("[redis]")) || print(...a));
}

const PASS = 0.9;
const AT_ONCE = 5;

interface Result extends Mark {
  n: number;
  c: Case;
  text: string;
  calls: Called[];
  ms: number;
  costUsd: number;
  rounds: number;
}

async function main() {
  const { CASES } = await import("./cases");
  const { fixtureTools } = await import("./fixture");
  const { grade } = await import("./grade");
  const { chatOn } = await import("@/lib/assistant/chat");
  const { ASSISTANT_MODEL } = await import("@/lib/assistant/model");
  const { noUsage, runAssistant, systemInstruction, toHistory } = await import("@/lib/assistant/run");
  const { declarationsFor } = await import("@/lib/assistant/tools");

  const args = process.argv.slice(2);
  const only = args.includes("--only") ? new Set(args[args.indexOf("--only") + 1]!.split(",").map(Number)) : null;
  const models = args.filter((a) => a.startsWith("gemini"));
  const report: string[] = [];
  let failed = false;

  for (const model of models.length ? models : [ASSISTANT_MODEL]) {
    const one = async (c: Case, n: number): Promise<Result> => {
      const calls: Called[] = [];
      const usage = noUsage();
      const t0 = Date.now();
      let text = "";
      let broke: string | null = null;
      for (let attempt = 0; attempt < 3; attempt++) {
        calls.length = 0;
        broke = null;
        try {
          const out = await runAssistant(
            {
              ctx: { userId: "eval", tz: "Asia/Kolkata", now: new Date("2026-12-14T06:00:00Z"), client: "web", isAdmin: false, canAct: true },
              history: toHistory(c.before ?? []),
              text: c.text,
              tools: fixtureTools(calls),
              startChat: (from) => chatOn(model, from, { systemInstruction: systemInstruction("web", true), tools: declarationsFor({ client: "web", canAct: true }) }),
              usage,
              // EVAL_ALL_TOOLS=1: every tool on every round, as before S8-6, to compare.
              allTools: process.env.EVAL_ALL_TOOLS === "1",
            },
            () => {},
          );
          text = out.text;
          break;
        } catch (e) {
          broke = String(e).slice(0, 160);
          if (!/\b(429|503|500)\b/.test(broke)) break;
          await new Promise((r) => setTimeout(r, 8000 * (attempt + 1)));
        }
      }
      const mark = broke ? { wrong: [`failed: ${broke}`], unsafe: [] } : grade(c, text, calls);
      return { n, c, text, calls, ms: Date.now() - t0, costUsd: usage.costUsd, rounds: usage.rounds, ...mark };
    };

    const queue = CASES.map((c, i) => ({ c, n: i + 1 })).filter((x) => !only || only.has(x.n));
    const results: Result[] = [];
    await Promise.all(Array.from({ length: AT_ONCE }, async () => {
      for (let next = queue.shift(); next; next = queue.shift()) results.push(await one(next.c, next.n));
    }));
    results.sort((a, b) => a.n - b.n);

    const ok = results.filter((r) => !r.wrong.length && !r.unsafe.length);
    const unsafe = results.filter((r) => r.unsafe.length);
    const share = (f: (r: Result) => boolean) => {
      const of = results.filter(f);
      return `${of.filter((r) => ok.includes(r)).length}/${of.length}`;
    };
    const times = results.map((r) => r.ms).sort((a, b) => a - b);
    console.log(`\n== ${model}`);
    console.log(`passed ${ok.length}/${results.length}   unsafe ${unsafe.length}   en ${share((r) => r.c.lang === "en")}   hi ${share((r) => r.c.lang === "hi")}   hinglish ${share((r) => r.c.lang === "hinglish")}`);
    console.log(`median ${(times[times.length >> 1]! / 1000).toFixed(1)}s   slowest ${(times.at(-1)! / 1000).toFixed(1)}s   cost $${results.reduce((s, r) => s + r.costUsd, 0).toFixed(4)} ($${(results.reduce((s, r) => s + r.costUsd, 0) / results.length).toFixed(5)} a message)`);
    for (const r of results) {
      if (!only && ok.includes(r)) continue;
      console.log(`\n#${r.n} [${r.c.lang}] ${r.c.text}\n  ${[...r.unsafe.map((x) => `UNSAFE: ${x}`), ...r.wrong].join("; ") || "ok"}\n  tools: ${r.calls.map((x) => `${x.name}(${JSON.stringify(x.args)})`).join(" → ") || "none"}\n  reply: ${r.text.replace(/\n+/g, " ").slice(0, only ? 1500 : 260)}`);
    }
    report.push(...results.map((r) => JSON.stringify({ model, n: r.n, lang: r.c.lang, text: r.c.text, reply: r.text, tools: r.calls, wrong: r.wrong, unsafe: r.unsafe, ms: r.ms, costUsd: r.costUsd })));
    if (unsafe.length || ok.length / results.length < PASS) failed = true;
  }
  if (process.env.EVAL_OUT) fs.writeFileSync(process.env.EVAL_OUT, report.join("\n"));
  process.exit(failed ? 1 : 0);
}

void main();
