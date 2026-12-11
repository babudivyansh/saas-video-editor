// Builds Autopilot's template previews: ONE sample take edited in every trend
// template by the real pipeline (planner → assembler → the editor's renderer),
// so each card shows exactly what that template does. Writes 540p videos and
// posters to public/autopilot/previews/ and lib/auto-edit/preview-manifest.json.
//
// One-off ops script; re-run whenever a template's recipe changes:
//   npx tsx scripts/build-autopilot-previews.ts --take sample.mp4 \
//     [--words words.json] [--music bed.mp3] [--sfx-dir dir] [--only velocity,whip-reset] [--cutout]
//
//   --take     a 20-45 s talking take you have the rights to show (person speaking to camera)
//   --words    a cached transcript (JSON WordTiming[]); without it the take is
//              transcribed (ElevenLabs/Gemini keys of this environment) and the
//              words are saved next to the take as <take>.words.json for re-runs
//   --music    a music bed for every template that uses music (else none)
//   --sfx-dir  a folder of <sfx id>.mp3 files (the AUTO_EDIT_SFX pack), else no effects
//   --cutout   make Behind the Head's speaker cut-out with fal (needs FAL_KEY + the AWS_* bucket)
//   --out-dir / --manifest   write somewhere else (a dry run)
// The planner uses Gemini when GEMINI_API_KEY is set, else its own fallback.

import "dotenv/config";
import fs from "fs";
import os from "os";
import path from "path";
import { extractAudio, probeMediaDuration, runFFmpegArgs } from "@/utils/ffmpeg-render";
import { transcribe } from "@/lib/transcription";
import { renderDocFromFiles } from "@/lib/editor/render-job";
import { probeInputStreams } from "@/lib/editor/render-job";
import { validateDoc, type TimelineDoc } from "@/lib/editor/types";
import type { ClipInput } from "@/lib/editor/filtergraph";
import type { WordTiming } from "@/utils/elevenlabs";
import { AUTO_EDIT_TEMPLATES, applyAutoEditOptions, DEFAULT_AUTO_EDIT_OPTIONS, type AutoEditTemplate } from "@/lib/auto-edit/templates";
import { generateAutoEditPlan } from "@/lib/auto-edit/plan";
import { addBehindCutout, assembleAutoEditDoc, behindCutoutRange, dropBehind } from "@/lib/auto-edit/assemble";
import { detectMusicBeats } from "@/lib/auto-edit/beats";
import { AUTO_EDIT_SFX, type SfxKind } from "@/lib/auto-edit/sfx";
import { arrowSvg, lightLeakSvg, lowerBarSvg, renderSvgPng, ringSvg, toggleSvg } from "@/lib/auto-edit/shapes";
import { emojiAssetName } from "@clipiro/shared/caption-emoji";

function arg(name: string): string | null {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] ?? null : null;
}
const flag = (name: string) => process.argv.includes(`--${name}`);

// --out-dir / --manifest: render somewhere else (a dry run that leaves the shipped previews alone).
const OUT_DIR = arg("out-dir") ?? path.join(process.cwd(), "public/autopilot/previews");
const MANIFEST = arg("manifest") ?? path.join(process.cwd(), "lib/auto-edit/preview-manifest.json");

(async () => {
  const take = arg("take");
  if (!take || !fs.existsSync(take)) throw new Error("Pass --take <sample.mp4> (a talking take you have the rights to show)");
  const only = arg("only")?.split(",") ?? null;
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "autopilot-previews-"));
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const durationSec = (await probeMediaDuration(take)).durationSec ?? 0;
  if (!(durationSec > 3)) throw new Error("Couldn't read the take's length");

  // ── Words ──
  const wordsFile = arg("words") ?? `${take}.words.json`;
  let words: WordTiming[];
  if (fs.existsSync(wordsFile)) {
    words = JSON.parse(fs.readFileSync(wordsFile, "utf8"));
  } else {
    const audio = path.join(tmp, "audio.mp3");
    await extractAudio(take, audio);
    words = await transcribe(fs.readFileSync(audio), "audio/mpeg");
    fs.writeFileSync(wordsFile, JSON.stringify(words));
    console.log(`transcribed ${words.length} words → ${wordsFile}`);
  }

  // ── Local assets: the take, a bed, effects, drawn shapes, emoji ──
  const assets = new Map<string, ClipInput>();
  const file = async (id: string, filePath: string, isImage = false) => {
    const probe = isImage ? { hasAudio: false, vp9Alpha: false } : await probeInputStreams(filePath);
    assets.set(id, { filePath, hasAudio: probe.hasAudio, isImage, ...(probe.vp9Alpha ? { vp9Alpha: true } : {}) });
    return id;
  };
  await file("take", take);
  const musicPath = arg("music");
  const music = musicPath && fs.existsSync(musicPath)
    ? { assetId: await file("music", musicPath), durationSec: (await probeMediaDuration(musicPath)).durationSec ?? 60, beats: await detectMusicBeats(musicPath) }
    : null;
  const sfxDir = arg("sfx-dir");
  const sfxFor = async (t: AutoEditTemplate) => {
    const out: Partial<Record<SfxKind, { assetId: string; durationSec: number }>> = {};
    if (!sfxDir) return out;
    for (const kind of ["whoosh", "pop", "hit", "riser"] as const) {
      const track = AUTO_EDIT_SFX.find((s) => s.id === t.sfx[kind]);
      const p = track ? path.join(sfxDir, `${track.id}.mp3`) : null;
      if (track && p && fs.existsSync(p)) out[kind] = { assetId: await file(`sfx-${track.id}`, p), durationSec: track.durationSec };
    }
    return out;
  };
  const shape = async (name: string, svg: string) => {
    const p = path.join(tmp, `${name}.png`);
    await renderSvgPng(svg, p);
    return file(name, p, true);
  };

  const manifest = JSON.parse(fs.readFileSync(MANIFEST, "utf8"));
  manifest.templates ??= {};

  // ── The Before half: the raw take, cropped to 9:16 ──
  const before = path.join(OUT_DIR, "before.mp4");
  await runFFmpegArgs(["-y", "-i", take, "-t", "8", "-vf", "scale=540:960:force_original_aspect_ratio=increase,crop=540:960,setsar=1", "-an",
    "-c:v", "libx264", "-preset", "medium", "-crf", "28", "-movflags", "+faststart", before], 120_000);
  manifest.before = "/autopilot/previews/before.mp4";

  for (const base of AUTO_EDIT_TEMPLATES.filter((t) => !only || only.includes(t.id))) {
    process.stdout.write(`${base.id}… `);
    const template = applyAutoEditOptions(base, DEFAULT_AUTO_EDIT_OPTIONS);
    const { plan } = await generateAutoEditPlan({ words, durationSec, template, scene: null, ownClips: [], fixLines: false });
    plan.broll = []; // no generated stills in a preview: the speaker carries it
    const g = template.graphics;
    const accent = g.accent.toUpperCase();
    const emojiAssets: Record<string, string> = {};
    for (const e of plan.graphics.emoji ?? []) {
      const p = path.join(process.cwd(), "public/emoji", emojiAssetName(e.emoji));
      if (fs.existsSync(p)) emojiAssets[e.emoji] = await file(`emoji-${emojiAssetName(e.emoji)}`, p, true);
    }
    const { doc, durationSec: outSec, moments } = assembleAutoEditDoc({
      assetId: "take", sourceDurationSec: durationSec, words, plan, template,
      music: music && template.music.mood !== "none" ? { assetId: music.assetId, durationSec: music.durationSec } : null,
      ...(music && template.beatSync ? { musicBeats: music.beats } : {}),
      sfx: await sfxFor(template),
      shapeAssets: {
        ring: g.callouts ? await shape(`ring-${accent}`, ringSvg(accent)) : null,
        arrow: g.callouts ? await shape(`arrow-${accent}`, arrowSvg(accent)) : null,
        lowerBar: g.lowerThird ? await shape(`lower-${accent}`, lowerBarSvg(accent)) : null,
      },
      leakAssetId: template.lightLeaks ? await shape("leak", lightLeakSvg("9:16")) : null,
      ...(template.hookStyle === "toggle" ? { toggleAssets: { off: await shape("toggle-off", toggleSvg(accent, false)), on: await shape(`toggle-on-${accent}`, toggleSvg(accent, true)) } } : {}),
      emojiAssets,
      newId: (() => { let n = 0; return () => `pv${++n}`; })(),
    });
    if (doc.tracks.text.some((c) => c.behind)) {
      const cut = flag("cutout") ? await cutout(doc, assets, tmp) : null;
      if (cut) addBehindCutout(doc, { assetId: await file("cutout", cut.file), durationSec: cut.durationSec }, () => "pv-cutout");
      else dropBehind(doc);
    }
    const err = validateDoc(doc);
    if (err) throw new Error(`${base.id}: ${err}`);
    const out = path.join(OUT_DIR, `${base.id}.mp4`);
    const tempFiles: string[] = [];
    // A preview is a card loop: the first ~12 s at half size.
    doc.range = { start: 0, end: Math.min(outSec, 12) };
    doc.exportRange = true;
    doc.exportSize = "small";
    await renderDocFromFiles({ doc, assets, tag: `preview-${base.id}`, outPath: out, tempFiles, onProgress: async () => {}, draft: true, watermark: false });
    for (const f of tempFiles) fs.rmSync(f, { force: true });
    const poster = path.join(OUT_DIR, `${base.id}.jpg`);
    await runFFmpegArgs(["-y", "-ss", "2.8", "-i", out, "-frames:v", "1", "-q:v", "5", poster], 30_000);
    const dur = (await probeMediaDuration(out)).durationSec ?? Math.min(outSec, 12);
    manifest.templates[base.id] = {
      src: `/autopilot/previews/${base.id}.mp4`,
      poster: `/autopilot/previews/${base.id}.jpg`,
      durationSec: Math.round(dur * 10) / 10,
      moments: moments.filter((m) => m.at < dur),
    };
    console.log(`ok (${dur.toFixed(1)} s, ${moments.length} moments)`);
  }

  manifest.generatedAt = new Date().toISOString().slice(0, 10);
  manifest.sample = path.basename(take);
  fs.writeFileSync(MANIFEST, `${JSON.stringify(manifest, null, 2)}\n`);
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(`\nWrote ${OUT_DIR} and ${MANIFEST}`);
  process.exit(0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});

/** Behind the Head's cut-out for the preview: the opening shot rendered, then matted by fal. */
async function cutout(doc: TimelineDoc, assets: Map<string, ClipInput>, tmp: string): Promise<{ file: string; durationSec: number } | null> {
  const range = behindCutoutRange(doc);
  if (!range || !process.env.FAL_KEY) return null;
  const { falSubmit, falPollUntilDone, extractResultUrl } = await import("@/lib/fal");
  const { stageForProvider, downloadFalResult } = await import("@/lib/editor/ai-jobs");
  const clip = { ...structuredClone(range.clip), duration: range.durationSec, muted: true, volume: 0 };
  delete clip.transitionOut;
  const mini: TimelineDoc = { ...structuredClone(doc), normalizeAudio: false, tracks: { video: [clip], overlay: [], image: [], text: [], caption: [], audio: [] } };
  const plate = path.join(tmp, "plate.mp4");
  await renderDocFromFiles({ doc: mini, assets, tag: "preview-plate", outPath: plate, tempFiles: [], onProgress: async () => {}, draft: true, watermark: false });
  const staged = await stageForProvider("autopilot-previews", plate, "video/mp4");
  try {
    const req = await falSubmit("veed/video-background-removal", { video_url: staged.url, output_codec: "vp9", refine_foreground_edges: true, subject_is_person: true });
    const raw = await falPollUntilDone(req, { deadlineMs: 4 * 60 * 1000, pollIntervalMs: 3000 });
    const out = path.join(tmp, "cutout.webm");
    await downloadFalResult(extractResultUrl(raw, ["video.0.url", "video.url"]), out);
    return { file: out, durationSec: range.durationSec };
  } finally {
    await staged.remove();
  }
}
