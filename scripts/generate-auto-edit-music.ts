// Generates Auto Edit's music library with ElevenLabs Music (decided
// 2026-12-04: AI-generated beds instead of a purchased library) and uploads
// each track to the media bucket under auto-edit-music/. Prints the
// AUTO_EDIT_MUSIC entries to paste into lib/auto-edit/music.ts.
//
// One-off ops script (re-run only to refresh the library — it costs
// ElevenLabs credits, ~$0.15 per generated minute):
//   npx tsx scripts/generate-auto-edit-music.ts [--per-mood 2] [--seconds 60] [--moods warm,upbeat]
// Needs ELEVENLABS_API_KEY (paid plan: the Music API refuses free accounts)
// and the AWS_* bucket vars of the environment that will serve the tracks.

import "dotenv/config";
import fs from "fs";
import os from "os";
import path from "path";
import { uploadFileToS3 } from "@/utils/s3-upload";
import { probeMediaDuration } from "@/utils/ffmpeg-render";

type Mood = "energetic" | "calm" | "warm" | "upbeat" | "cinematic" | "hype" | "playful" | "dreamy";

// Instrumental only, steady, no drops or long intros: a bed that sits under
// speech (Auto Edit ducks it) and loops cleanly.
const PROMPTS: Record<Mood, { title: string; prompt: string }[]> = {
  energetic: [
    { title: "Drive", prompt: "Energetic modern hip-hop instrumental beat for a fast-paced talking-head short video, punchy drums, deep bass, steady groove, no vocals, no long intro, loopable" },
    { title: "Pulse", prompt: "High-energy electronic trap instrumental, crisp hi-hats, confident motivational mood, steady tempo around 140 BPM, no vocals, loopable background bed" },
  ],
  calm: [
    { title: "Still Water", prompt: "Calm minimal ambient piano and soft pads, thoughtful focused mood for a founder speaking to camera, gentle and unobtrusive, no vocals, no percussion drops, loopable" },
    { title: "Paper Light", prompt: "Soft lo-fi instrumental with mellow keys and light brushed drums, calm and clear, sits under speech, no vocals, loopable background" },
  ],
  warm: [
    { title: "Golden Hour", prompt: "Warm acoustic guitar and soft strings, nostalgic storytelling mood, gentle build, no vocals, steady background for a personal story video, loopable" },
    { title: "Old Letters", prompt: "Warm cinematic indie instrumental with felt piano, light cello and soft percussion, emotional but understated, no vocals, loopable" },
  ],
  upbeat: [
    { title: "Bright Side", prompt: "Upbeat feel-good pop instrumental with claps, plucky synths and bouncy bass, positive product-showcase mood, no vocals, loopable" },
    { title: "Checklist", prompt: "Upbeat modern corporate pop instrumental, light percussion, clean guitar and synth, energetic but friendly, ideal for list-style videos, no vocals, loopable" },
  ],
  // Phase 2 moods for the new templates.
  cinematic: [
    { title: "Wide Open", prompt: "Cinematic travel vlog instrumental, airy synth pads, soft driving drums, uplifting and expansive, no vocals, steady background, loopable" },
    { title: "Golden Road", prompt: "Cinematic indie folk instrumental with acoustic guitar, warm strings and light percussion, adventurous lifestyle vlog mood, no vocals, loopable" },
  ],
  hype: [
    { title: "Grind", prompt: "Aggressive motivational trap instrumental, hard 808 bass, intense drums, gym workout energy, no vocals, no long intro, loopable" },
    { title: "Rise Up", prompt: "Epic motivational hybrid orchestral trap instrumental, powerful drums and brass hits, intense determined mood, no vocals, loopable" },
  ],
  playful: [
    { title: "Silly Walk", prompt: "Playful quirky comedy instrumental with pizzicato strings, bouncy bassoon and light percussion, funny meme video mood, no vocals, loopable" },
    { title: "Bop", prompt: "Light bouncy funny ukulele and whistle instrumental, cheeky comedic reaction video mood, no vocals, loopable" },
  ],
  dreamy: [
    { title: "Soft Focus", prompt: "Dreamy soft aesthetic lo-fi instrumental with warm electric piano and gentle vinyl texture, beauty and fashion mood, no vocals, loopable" },
    { title: "Pastel Sky", prompt: "Ethereal dreamy pop instrumental with shimmering synths and soft slow beat, calm aesthetic lifestyle mood, no vocals, loopable" },
  ],
};

function arg(name: string, fallback: number): number {
  const i = process.argv.indexOf(`--${name}`);
  const v = i >= 0 ? Number(process.argv[i + 1]) : NaN;
  return Number.isFinite(v) && v > 0 ? v : fallback;
}

/** One generation, retried on ElevenLabs' "system busy" 429s with a growing wait. */
async function compose(prompt: string, seconds: number, out: string): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await composeOnce(prompt, seconds, out);
    } catch (e) {
      const busy = e instanceof Error && /429|system_busy|rate_limit/.test(e.message);
      if (!busy || attempt >= 5) throw e;
      const wait = 15_000 * attempt;
      process.stdout.write(`(busy, retrying in ${wait / 1000}s) `);
      await new Promise((r) => setTimeout(r, wait));
    }
  }
}

async function composeOnce(prompt: string, seconds: number, out: string): Promise<void> {
  const res = await fetch("https://api.elevenlabs.io/v1/music?output_format=mp3_44100_128", {
    method: "POST",
    headers: { "xi-api-key": process.env.ELEVENLABS_API_KEY ?? "", "Content-Type": "application/json" },
    body: JSON.stringify({ prompt, music_length_ms: Math.round(seconds * 1000), model_id: "music_v1" }),
  });
  if (!res.ok) throw new Error(`ElevenLabs Music ${res.status}: ${(await res.text()).slice(0, 300)}`);
  fs.writeFileSync(out, Buffer.from(await res.arrayBuffer()));
}

(async () => {
  if (!process.env.ELEVENLABS_API_KEY) throw new Error("ELEVENLABS_API_KEY is not set");
  const perMood = arg("per-mood", 2);
  const seconds = arg("seconds", 60);
  const i = process.argv.indexOf("--moods");
  const only = i >= 0 ? new Set(process.argv[i + 1]?.split(",")) : null;
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "auto-edit-music-"));
  const date = new Date().toISOString().slice(0, 10);
  const entries: string[] = [];
  for (const mood of (Object.keys(PROMPTS) as Mood[]).filter((m) => !only || only.has(m))) {
    for (const { title, prompt } of PROMPTS[mood].slice(0, perMood)) {
      const id = `${mood}-${title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
      const file = path.join(tmp, `${id}.mp3`);
      process.stdout.write(`${id}… `);
      await compose(prompt, seconds, file);
      const durationSec = Math.round(((await probeMediaDuration(file)).durationSec ?? seconds) * 10) / 10;
      const key = `auto-edit-music/${id}.mp3`;
      await uploadFileToS3(file, key, "audio/mpeg");
      console.log(`ok (${durationSec}s)`);
      entries.push(`  { id: "${id}", mood: "${mood}", title: "${title}", s3Key: "${key}", durationSec: ${durationSec}, licence: "ElevenLabs Music (music_v1), generated ${date} on Clipiro's paid plan" },`);
    }
  }
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log("\nPaste into AUTO_EDIT_MUSIC in lib/auto-edit/music.ts:\n");
  console.log(entries.join("\n"));
  process.exit(0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
