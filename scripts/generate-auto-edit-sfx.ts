// Generates Auto Edit's sound-effects pack with ElevenLabs Sound Effects
// (Phase 2, same decision as the music beds: generated on Clipiro's paid plan
// instead of a bought library) and uploads each effect to the media bucket
// under auto-edit-sfx/. Prints the AUTO_EDIT_SFX entries to paste into
// lib/auto-edit/sfx.ts.
//
// One-off ops script (re-run only to refresh the pack — it costs ElevenLabs
// credits, a few hundred for the whole pack):
//   npx tsx scripts/generate-auto-edit-sfx.ts [--only whoosh-soft,pop-bright]
// Needs ELEVENLABS_API_KEY and the AWS_* bucket vars of the environment that
// will serve the effects.

import "dotenv/config";
import fs from "fs";
import os from "os";
import path from "path";
import { uploadFileToS3 } from "@/utils/s3-upload";
import { probeMediaDuration } from "@/utils/ffmpeg-render";

type Kind = "whoosh" | "pop" | "riser" | "hit";

// Short, dry, no music or voices: effects that sit under speech.
const PACK: { id: string; kind: Kind; title: string; seconds: number; prompt: string }[] = [
  { id: "whoosh-soft", kind: "whoosh", title: "Soft whoosh", seconds: 0.8, prompt: "Short soft airy whoosh transition sound effect, quick swipe, clean, no music" },
  { id: "whoosh-fast", kind: "whoosh", title: "Fast whoosh", seconds: 0.7, prompt: "Fast punchy whoosh swoosh transition for a video cut, crisp, no music" },
  { id: "pop-bright", kind: "pop", title: "Bright pop", seconds: 0.5, prompt: "Short bright cartoon pop sound effect for a text appearing on screen, clean, no reverb" },
  { id: "pop-soft", kind: "pop", title: "Soft pop", seconds: 0.5, prompt: "Soft subtle UI pop click sound for a caption or title appearing, gentle, no reverb" },
  { id: "riser-tension", kind: "riser", title: "Tension riser", seconds: 2.5, prompt: "Cinematic tension riser building up for 2 seconds then stopping abruptly, no music, no drums" },
  { id: "hit-bass", kind: "hit", title: "Bass hit", seconds: 0.8, prompt: "Deep punchy bass impact hit sound effect for a zoom in, short decay, no music" },
  // Trend template pack (2026-12-11): run with --only click-ui,glitch-hit,dhol-hit,flash-impact
  { id: "click-ui", kind: "pop", title: "UI click", seconds: 0.4, prompt: "Crisp short smartphone UI toggle switch click sound effect, clean, no reverb, no music" },
  { id: "glitch-hit", kind: "hit", title: "Glitch hit", seconds: 0.6, prompt: "Short digital glitch stutter hit sound effect for a video game edit, electronic, no music" },
  { id: "dhol-hit", kind: "hit", title: "Dhol hit", seconds: 0.7, prompt: "Single punchy Indian dhol drum hit with a short decay, dry, no other instruments" },
  { id: "flash-impact", kind: "hit", title: "Flash impact", seconds: 0.6, prompt: "Camera flash impact hit sound effect for a white flash cut, punchy, short, no music" },
];

async function compose(prompt: string, seconds: number, out: string): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    const res = await fetch("https://api.elevenlabs.io/v1/sound-generation?output_format=mp3_44100_128", {
      method: "POST",
      headers: { "xi-api-key": process.env.ELEVENLABS_API_KEY ?? "", "Content-Type": "application/json" },
      body: JSON.stringify({ text: prompt, duration_seconds: seconds, prompt_influence: 0.6 }),
    });
    if (res.ok) {
      fs.writeFileSync(out, Buffer.from(await res.arrayBuffer()));
      return;
    }
    const body = (await res.text()).slice(0, 300);
    if (res.status !== 429 || attempt >= 5) throw new Error(`ElevenLabs Sound Effects ${res.status}: ${body}`);
    const wait = 10_000 * attempt;
    process.stdout.write(`(busy, retrying in ${wait / 1000}s) `);
    await new Promise((r) => setTimeout(r, wait));
  }
}

(async () => {
  if (!process.env.ELEVENLABS_API_KEY) throw new Error("ELEVENLABS_API_KEY is not set");
  const i = process.argv.indexOf("--only");
  const only = i >= 0 ? new Set(process.argv[i + 1]?.split(",")) : null;
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "auto-edit-sfx-"));
  const date = new Date().toISOString().slice(0, 10);
  const entries: string[] = [];
  for (const fx of PACK.filter((f) => !only || only.has(f.id))) {
    const file = path.join(tmp, `${fx.id}.mp3`);
    process.stdout.write(`${fx.id}… `);
    await compose(fx.prompt, fx.seconds, file);
    const durationSec = Math.round(((await probeMediaDuration(file)).durationSec ?? fx.seconds) * 100) / 100;
    const key = `auto-edit-sfx/${fx.id}.mp3`;
    await uploadFileToS3(file, key, "audio/mpeg");
    console.log(`ok (${durationSec}s)`);
    entries.push(`  { id: "${fx.id}", kind: "${fx.kind}", title: "${fx.title}", s3Key: "${key}", durationSec: ${durationSec}, licence: "ElevenLabs Sound Effects, generated ${date} on Clipiro's paid plan" },`);
  }
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log("\nPaste into AUTO_EDIT_SFX in lib/auto-edit/sfx.ts:\n");
  console.log(entries.join("\n"));
  process.exit(0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
