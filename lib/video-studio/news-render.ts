import fs from "fs/promises";
import path from "path";
import sharp from "sharp";
import type { VideoStudioProject } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { resolveCaptionTemplate } from "@clipiro/shared/caption-templates";
import { adaptTemplateToFrame } from "@clipiro/shared/caption-style";
import { inkOn, loadBrandKit } from "@/lib/auto-edit/brand";
import { buildCaptionFilterChain, buildCaptionTrack, escapeFilterArg, CAPTION_FONTS_DIR } from "@/lib/captions/engine";
import { sanitizeCaptionWord } from "@/lib/caption-sanitize";
import { parseS3Url } from "@/lib/s3-url";
import { downloadS3ObjectToBuffer, downloadS3ObjectToFile } from "@/utils/s3-upload";
import { MAX_TEMPO, NEWS_SHOT_SECONDS } from "@/lib/video-studio/news";
import { newsAss, type NewsGraphics } from "@/lib/video-studio/news-graphics";
import { newsTextOf, readyTrack } from "@/lib/video-studio/news-voice";
import { labelFilter } from "@/lib/video-studio/label";
import type { NewsLayer } from "@/lib/video-studio/join-graph";

// What a news video adds on top of its joined shots: the voice, captions,
// headline, source, labels and the user's logo.

const DEFAULT_ACCENT = "#c8102e";
const CAPTIONS = "boardroom";

/** How much faster a voice must be read to end with the video. */
export const voiceTempo = (voiceSeconds: number, target: number) => Math.min(MAX_TEMPO, Math.max(1, voiceSeconds / target));

/** The filters that draw everything over the joined picture, from one label to another. */
export function newsOverlay(o: { dir: { graphics: string; captions: string }; graphics: NewsGraphics; track: ReturnType<typeof buildCaptionTrack> | null; logoInput: number | null }) {
  const { W, H, shots } = o.graphics;
  return (from: string, to: string): string => {
    const parts: string[] = [];
    let at = from;
    const step = (filter: string, next: string) => { parts.push(`[${at}]${filter}[${next}]`); at = next; };
    step(`ass=filename='${escapeFilterArg(o.dir.graphics)}':fontsdir='${escapeFilterArg(CAPTION_FONTS_DIR)}':shaping=complex`, "ng");
    if (o.track) { parts.push(buildCaptionFilterChain({ track: o.track, assPath: o.dir.captions, inLabel: at, outLabel: "nc", prefix: "nw" })); at = "nc"; }
    if (o.logoInput !== null) {
      parts.push(`[${o.logoInput}:v]scale=${Math.round(W * 0.22)}:${Math.round(H * 0.07)}:force_original_aspect_ratio=decrease[nl]`);
      parts.push(`[${at}][nl]overlay=x=16:y=16[no]`);
      at = "no";
    }
    // AI shots already carry the corner mark; the rest of the video gets it here.
    const unmarked = shots.flatMap((s, i) => (s.kind === "ai" ? [] : [`gte(t,${i * NEWS_SHOT_SECONDS})*lt(t,${(i + 1) * NEWS_SHOT_SECONDS})`]));
    parts.push(`[${at}]${unmarked.length ? `${labelFilter()}:enable='${unmarked.join("+")}'` : "null"}[${to}]`);
    return parts.join(";");
  };
}

/** Everything the join needs for this news video, with its files written to `dir`. */
export async function newsLayer(p: VideoStudioProject, shots: NewsGraphics["shots"], size: { w: number; h: number }, dir: string): Promise<NewsLayer> {
  const track = readyTrack(p);
  if (!track) throw new Error("the voice doesn't match the script");
  const voiceKey = parseS3Url(track.url)?.key;
  if (!voiceKey) throw new Error("the voice file is missing");
  const voice = path.join(dir, "voice.mp3");
  const [brand] = await Promise.all([loadBrandKit(p.userId), downloadS3ObjectToFile(voiceKey, voice)]);
  const text = newsTextOf(p);
  const accent = brand?.accent ?? DEFAULT_ACCENT;
  const graphics: NewsGraphics = { W: size.w, H: size.h, seconds: p.targetSeconds, language: text.language, headline: text.headline, source: text.source, brandName: brand?.name ?? null, accent, onAccent: inkOn(accent), shots };
  const tempo = voiceTempo(track.seconds, p.targetSeconds);
  const words = track.words.map((w) => ({ word: sanitizeCaptionWord(w.word).trim(), start: w.start / tempo, end: Math.min(w.end / tempo, p.targetSeconds * 1000) })).filter((w) => w.word && w.start < w.end);
  const captions = words.length ? buildCaptionTrack({ words, template: adaptTemplateToFrame(resolveCaptionTemplate(brand?.captionTemplateId ?? CAPTIONS), size), W: size.w, H: size.h, accent: brand?.accent ?? null, positionY: size.h > size.w ? 72 : 76, durationMs: p.targetSeconds * 1000 }) : null;
  const files = { graphics: path.join(dir, "news.ass"), captions: path.join(dir, "captions.ass") };
  await fs.writeFile(files.graphics, newsAss(graphics));
  if (captions) await fs.writeFile(files.captions, captions.ass);

  let logo: string | null = null;
  const asset = brand?.logoAssetId ? await prisma.asset.findFirst({ where: { id: brand.logoAssetId, userId: p.userId, archivedAt: null, NOT: { moderationStatus: "flagged" } }, select: { s3Key: true } }) : null;
  if (asset) {
    logo = path.join(dir, "logo.png");
    await fs.writeFile(logo, await sharp(await downloadS3ObjectToBuffer(asset.s3Key)).rotate().resize(600, 600, { fit: "inside", withoutEnlargement: true }).png().toBuffer());
  }
  const extra = [voice, ...(logo ? [logo] : [])];
  return { extraInputs: extra, tempo, seconds: p.targetSeconds, overlay: (firstExtra) => newsOverlay({ dir: files, graphics, track: captions, logoInput: logo ? firstExtra + 1 : null }) };
}
