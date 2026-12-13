// Autopilot animated graphics — making the clips. Sends each page to the
// graphics worker (graphics-worker/, one AWS Lambda function that turns a page
// into a transparent WebM and can reach nothing else) and swaps the results
// into the edit. Not configured, slow or failed: the edit keeps its plain text,
// so this can never fail an edit.

import { createHash } from "crypto";
import fs from "fs";
import path from "path";
import { InvokeCommand, LambdaClient } from "@aws-sdk/client-lambda";
import { env } from "@/lib/env";
import { logger } from "@/lib/logger";
import type { TimelineDoc } from "@/lib/editor/types";
import type { HookStyle } from "../templates";
import { graphicHtml, type Graphic } from "./page";
import { graphicJobs } from "./swap";

/** A cold worker takes ~35 s; past this the text is used instead. */
const TIMEOUT_MS = 60_000;
/** Bump when the pages change, so a re-edit doesn't reuse an older look. */
const VERSION = 1;

/** Static bold cuts: the browser draws these as they are (ffmpeg's text uses the variable files). */
const FONTS: Record<string, string> = {
  Anton: "Anton-Regular.ttf",
  "Bebas Neue": "BebasNeue-Regular.ttf",
  Montserrat: "Montserrat-800.ttf",
  Oswald: "Oswald-700.ttf",
  "Playfair Display": "PlayfairDisplay-700.ttf",
  Poppins: "Poppins-Bold.ttf",
};
/** Latin, Devanagari and ₹ in one file. */
const FALLBACK_FONT = "Baloo2-800.ttf";

export function animatedGraphicsConfigured(): boolean {
  return Boolean(env.AUTOPILOT_GRAPHICS_FUNCTION);
}

// turbopackIgnore: the file name is dynamic, so the tracer would follow the whole
// folder; the fonts reach the standalone build as public/ (scripts/postbuild.js).
const readFont = (file: string) => fs.readFileSync(path.join(/*turbopackIgnore: true*/ process.cwd(), "public/fonts", file)).toString("base64");

/** The page for a graphic, or null when we don't hold its font. */
export function graphicPage(graphic: Graphic, fontFamily: string): string | null {
  const file = FONTS[fontFamily];
  if (!file) return null;
  const text = graphic.kind === "title" ? graphic.lines.join(" ") : graphic.text;
  return graphicHtml(graphic, { main: readFont(file), ...(/[^\x20-\xFF]/.test(text) ? { fallback: readFont(FALLBACK_FONT) } : {}) });
}

let client: LambdaClient | null = null;

/** Page in, WebM bytes out. Throws on any failure. */
async function renderPage(html: string, g: Graphic): Promise<Buffer> {
  // One retry covers a throttle (the account's Lambda limit) or a dropped connection.
  client ??= new LambdaClient({ region: env.AWS_REGION, maxAttempts: 2 });
  const res = await client.send(
    new InvokeCommand({
      FunctionName: env.AUTOPILOT_GRAPHICS_FUNCTION,
      Payload: Buffer.from(JSON.stringify({ html, width: g.width, height: g.height, durationSec: g.durationSec })),
    }),
    { abortSignal: AbortSignal.timeout(TIMEOUT_MS) },
  );
  const body = JSON.parse(Buffer.from(res.Payload ?? []).toString("utf8") || "{}") as { webm?: unknown; errorMessage?: unknown };
  if (res.FunctionError || typeof body.webm !== "string") throw new Error(`graphics worker: ${String(body.errorMessage ?? "no clip returned").slice(0, 300)}`);
  const clip = Buffer.from(body.webm, "base64");
  // EBML header: a WebM and nothing else goes into the library.
  if (clip.readUInt32BE(0) !== 0x1a45dfa3) throw new Error("graphics worker: not a WebM");
  return clip;
}

export async function animateGraphics(args: {
  doc: TimelineDoc;
  hookStyle: HookStyle;
  accent: string;
  totalSec: number;
  newId: () => string;
  tmp: string;
  /** Clips made by this edit's earlier runs (a tweak reuses them), by content. */
  made: Record<string, string>;
  /** Stores a clip in the user's library and returns its asset id. */
  save: (file: string, name: string, durationSec: number) => Promise<string | null>;
  render?: (html: string, g: Graphic) => Promise<Buffer>;
}): Promise<Record<string, string>> {
  const render = args.render ?? renderPage;
  const used: Record<string, string> = {};
  const jobs = graphicJobs(args.doc, args);
  const clips = await Promise.all(jobs.map(async (job, i) => {
    try {
      const key = createHash("sha256").update(JSON.stringify([VERSION, job.fontFamily, job.graphic])).digest("hex").slice(0, 24);
      if (args.made[key]) return { key, assetId: args.made[key] };
      const html = graphicPage(job.graphic, job.fontFamily);
      if (!html) return null;
      const file = path.join(args.tmp, `graphic-${i}.webm`);
      fs.writeFileSync(file, await render(html, job.graphic));
      const assetId = await args.save(file, job.graphic.kind === "title" ? "Autopilot animated title" : "Autopilot animated counter", job.graphic.durationSec);
      return assetId ? { key, assetId } : null;
    } catch (e) {
      logger.warn("auto-edit", "animated graphic skipped, the text stays", e);
      return null;
    }
  }));
  // In order, so stacking doesn't depend on which came back first.
  jobs.forEach((job, i) => {
    const clip = clips[i];
    if (clip && job.place(clip.assetId, args.newId)) used[clip.key] = clip.assetId;
  });
  return used;
}
