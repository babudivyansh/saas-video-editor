// Auto Edit — opt-in line fixes (PRD "optional TTS line fix"). When the user
// switches it on and the planner finds a clear, uncorrected slip ("we grew
// 50%… er, 15 times" never fixed; a wrong product name), the corrected words
// are spoken in the creator's OWN voice: an Instant Voice Clone made from this
// take, used for the fix, then deleted at once, so it never stays on the
// account. A fix that comes out much longer than the slip is dropped (it would
// run over the next line). Any failure = no fix; the edit goes on.

import fs from "fs";
import path from "path";
import { logger } from "@/lib/logger";
import { cloneVoice, deleteClonedVoice, elevenLabsVoiceSlotsRemaining, isElevenLabsConfigured, synthesizeVoice } from "@/utils/elevenlabs";
import { probeMediaDuration } from "@/utils/ffmpeg-render";
import type { AutoEditPlan } from "./plan";

export { fixFits, wordsWithFixes, type LineFix } from "./line-fix-core";
import { fixFits, type LineFix } from "./line-fix-core";

/**
 * Re-voices the plan's fixes. `voiceSample` is the take's extracted audio.
 * `save` stores an mp3 and returns its asset id.
 */
export async function makeLineFixes(args: {
  fixes: NonNullable<AutoEditPlan["fixes"]>;
  voiceSample: string;
  tmp: string;
  projectId: string;
  save: (file: string, name: string, durationSec: number) => Promise<string | null>;
}): Promise<LineFix[]> {
  if (!args.fixes.length || !isElevenLabsConfigured() || !fs.existsSync(args.voiceSample)) return [];
  const slots = await elevenLabsVoiceSlotsRemaining().catch(() => ({ remaining: 0, limit: 0 }));
  if (slots.remaining < 2) {
    logger.warn("auto-edit", `line fix skipped for ${args.projectId}: no free voice slot`);
    return [];
  }
  let voiceId: string | null = null;
  try {
    voiceId = (await cloneVoice(`auto-edit-fix-${args.projectId.slice(0, 8)}`, fs.readFileSync(args.voiceSample), "take.mp3")).voiceId;
    const out: LineFix[] = [];
    for (const [i, f] of args.fixes.entries()) {
      const { audioBuffer } = await synthesizeVoice(f.text, voiceId, { stability: 0.6, similarityBoost: 0.9 });
      const file = path.join(args.tmp, `fix-${i}.mp3`);
      fs.writeFileSync(file, audioBuffer);
      const durationSec = (await probeMediaDuration(file)).durationSec ?? 0;
      if (!fixFits(f.endSec - f.startSec, durationSec)) {
        logger.info("auto-edit", `line fix ${i} dropped: ${durationSec.toFixed(2)}s for a ${(f.endSec - f.startSec).toFixed(2)}s slip`);
        continue;
      }
      const assetId = await args.save(file, `Auto Edit line fix · ${f.text.slice(0, 40)}`, durationSec);
      if (assetId) out.push({ ...f, assetId, durationSec });
    }
    return out;
  } catch (err) {
    logger.warn("auto-edit", `line fix failed for ${args.projectId}`, err);
    return [];
  } finally {
    // The clone exists only for this edit.
    if (voiceId) await deleteClonedVoice(voiceId).catch((e) => logger.warn("auto-edit", `couldn't delete fix voice ${voiceId}`, e));
  }
}
