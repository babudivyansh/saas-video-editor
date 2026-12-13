import fs from "fs";
import path from "path";
import { NextResponse, type NextRequest } from "next/server";
import { freeToolGate } from "@/lib/free-tool-caps";
import { balanceArgs, compressArgs, mp3Args } from "@/lib/free-utilities";
import { jobTempDir, loadOwnedAsset, saveResultAsset, startEditorJob } from "@/lib/editor/ai-jobs";
import { getAssetReadUrl } from "@/utils/s3-upload";
import { runFFmpegWithProgress } from "@/utils/ffmpeg-render";

// The free utilities in the app (TOOL-T6, decision D8: on the server): Video
// Compressor, MP3 Converter and Audio Balancer, on a file already in Assets,
// with the web tools' own ffmpeg settings (lib/free-utilities.ts). Unlike the
// anonymous web tools, the result is saved to the person's Assets and the job
// is tracked on a Generation row (the editor AI job runner, at 0 credits), so
// it survives the app closing and shows up like any other job. Same daily
// fair-use caps as the web tools (lib/free-tool-caps.ts).

export const UTILITY_TOOLS = ["video-compressor", "mp3-converter", "audio-balancer"] as const;
export type UtilityTool = (typeof UTILITY_TOOLS)[number];

export interface UtilityRequest {
  tool: UtilityTool;
  assetId: string;
  quality?: string;
  resolution?: string;
  mode?: string;
  idempotencyKey?: string;
}

const SPEC: Record<UtilityTool, { kinds: string[]; label: string; ext: "mp4" | "mp3"; mime: string; suffix: string }> = {
  "video-compressor": { kinds: ["video"], label: "Video compression", ext: "mp4", mime: "video/mp4", suffix: "compressed" },
  "mp3-converter": { kinds: ["video", "audio"], label: "MP3 conversion", ext: "mp3", mime: "audio/mpeg", suffix: "" },
  "audio-balancer": { kinds: ["video", "audio"], label: "Audio balancing", ext: "mp3", mime: "audio/mpeg", suffix: "balanced" },
};

/** Starts a utility on one of the caller's assets: 202 { jobId } (a Generation id), or the refusal. */
export async function startUtility(req: NextRequest, userId: string, b: UtilityRequest): Promise<NextResponse> {
  const spec = SPEC[b.tool];
  const gate = await freeToolGate(req, b.tool); // kill switch + the daily free cap
  if (gate instanceof NextResponse) return gate;
  const asset = await loadOwnedAsset(userId, b.assetId, spec.kinds);
  if (!asset) return NextResponse.json({ error: b.tool === "video-compressor" ? "Pick a video from your Assets." : "Pick a video or audio file from your Assets." }, { status: 404 });

  const base = asset.name.replace(/\.[^.]+$/, "") || "file";
  return startEditorJob({
    userId,
    toolSlug: b.tool,
    amount: 0,
    idempotencyKey: b.idempotencyKey,
    label: spec.label,
    log: { generationType: "utility" },
    run: async ({ generationId, progress }) => {
      const tmp = jobTempDir(b.tool);
      try {
        const input = await getAssetReadUrl(asset.s3Key, 3600);
        const output = path.join(/*turbopackIgnore: true*/ tmp.dir, `out.${spec.ext}`);
        const args =
          b.tool === "video-compressor" ? compressArgs(input, output, b.quality, b.resolution)
          : b.tool === "mp3-converter" ? mp3Args(input, output, b.quality)
          : balanceArgs(input, output, b.mode);
        await runFFmpegWithProgress(args, (pct) => progress(Math.min(95, pct)));
        if (!fs.existsSync(output)) throw new Error(`${b.tool} produced no file`);
        const assetId = await saveResultAsset({
          userId, generationId, toolSlug: b.tool, source: { filePath: output }, mimeType: spec.mime,
          name: `${base}${spec.suffix ? `-${spec.suffix}` : ""}.${spec.ext}`,
          meta: { sourceAssetId: asset.id, ...(b.quality ? { quality: b.quality } : {}), ...(b.resolution ? { resolution: b.resolution } : {}), ...(b.mode ? { mode: b.mode } : {}) },
        });
        return { assetId };
      } finally {
        tmp.done();
      }
    },
  });
}
