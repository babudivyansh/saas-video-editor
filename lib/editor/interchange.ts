// Timeline exchange with Premiere Pro, DaVinci Resolve and Final Cut (editor
// Phase 9): the cut as Final Cut Pro 7 XML (xmeml, which all three import)
// and as a CMX 3600 EDL. Pure and client-side: the user downloads the file,
// relinks it to their own copies of the media (named after the Asset files),
// and finishes there. Carries the edit (which part of which file, where, on
// which track), not looks, text or effects.

import { escapeXml, sequenceSize } from "../clip-export-xml";
import type { TimelineDoc } from "./types";
import { docDuration } from "./doc-utils";

interface Placed {
  id: string;
  assetId: string;
  start: number; // timeline s
  duration: number; // timeline s
  srcIn: number; // source s
  speed: number;
}

function videoLayers(doc: TimelineDoc): Placed[][] {
  const main = doc.tracks.video.filter((c) => !c.freeze).map((c) => ({ id: c.id, assetId: c.assetId, start: c.timelineStart, duration: c.duration, srcIn: c.srcIn, speed: c.speed ?? 1 }));
  const lanes = new Map<number, Placed[]>();
  for (const o of doc.tracks.overlay ?? []) {
    const list = lanes.get(o.lane) ?? [];
    list.push({ id: o.id, assetId: o.assetId, start: o.timelineStart, duration: o.duration, srcIn: o.srcIn, speed: o.speed ?? 1 });
    lanes.set(o.lane, list);
  }
  return [main, ...[...lanes.entries()].sort((a, b) => a[0] - b[0]).map(([, l]) => l)];
}

/**
 * Audio tracks: the main lane's own sound, each overlay lane's own sound
 * (both unless muted), then the audio track. Video clipitems don't carry
 * their sound in xmeml — without these, the imported sequence was silent.
 */
function audioLayers(doc: TimelineDoc): Placed[][] {
  const fromVideo = doc.tracks.video
    .filter((c) => !c.freeze && !c.muted && c.volume > 0)
    .map((c) => ({ id: c.id, assetId: c.assetId, start: c.timelineStart, duration: c.duration, srcIn: c.srcIn, speed: c.speed ?? 1 }));
  const lanes = new Map<number, Placed[]>();
  for (const o of doc.tracks.overlay ?? []) {
    if (o.muted || o.volume <= 0) continue;
    const list = lanes.get(o.lane) ?? [];
    list.push({ id: o.id, assetId: o.assetId, start: o.timelineStart, duration: o.duration, srcIn: o.srcIn, speed: o.speed ?? 1 });
    lanes.set(o.lane, list);
  }
  const music = doc.tracks.audio.map((c) => ({ id: c.id, assetId: c.assetId, start: c.timelineStart, duration: c.duration, srcIn: c.srcIn, speed: 1 }));
  return [fromVideo, ...[...lanes.entries()].sort((a, b) => a[0] - b[0]).map(([, l]) => l), music].filter((l) => l.length > 0);
}

/** Final Cut Pro 7 XML of the timeline. `fileName(assetId)` names each source file. */
export function buildTimelineXmeml(doc: TimelineDoc, name: string, fileName: (assetId: string) => string): string {
  const fps = doc.fps ?? 30;
  const f = (s: number) => Math.max(0, Math.round(s * fps));
  const { width, height } = doc.aspect === "original" && doc.size ? { width: doc.size.w, height: doc.size.h } : sequenceSize(doc.aspect);
  const rate = `<rate><timebase>${fps}</timebase><ntsc>FALSE</ntsc></rate>`;
  const declared = new Set<string>();
  const item = (p: Placed, kind: "video" | "audio", n: number) => {
    const file = escapeXml(fileName(p.assetId));
    const first = !declared.has(p.assetId);
    declared.add(p.assetId);
    const srcLen = p.duration * p.speed;
    return `
          <clipitem id="${kind}-${n}-${escapeXml(p.id)}">
            <name>${file}</name>
            ${rate}
            <start>${f(p.start)}</start>
            <end>${f(p.start + p.duration)}</end>
            <in>${f(p.srcIn)}</in>
            <out>${f(p.srcIn + srcLen)}</out>
            ${first ? `<file id="file-${escapeXml(p.assetId)}"><name>${file}</name><pathurl>file://localhost/${encodeURIComponent(fileName(p.assetId))}</pathurl>${rate}<media><video/><audio/></media></file>` : `<file id="file-${escapeXml(p.assetId)}"/>`}
            ${kind === "audio" ? "<sourcetrack><mediatype>audio</mediatype><trackindex>1</trackindex></sourcetrack>" : ""}
            ${p.speed !== 1 ? `<filter><effect><name>Time Remap</name><effectid>timeremap</effectid><parameter><parameterid>speed</parameterid><value>${Math.round(p.speed * 100)}</value></parameter></effect></filter>` : ""}
          </clipitem>`;
  };
  const tracks = (layers: Placed[][], kind: "video" | "audio") =>
    layers.map((l, i) => `\n        <track>${l.map((p, j) => item(p, kind, i * 1000 + j)).join("")}\n        </track>`).join("");

  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE xmeml>
<xmeml version="4">
  <sequence id="sequence-1">
    <name>${escapeXml(name)}</name>
    <duration>${f(docDuration(doc))}</duration>
    ${rate}
    <media>
      <video>
        <format><samplecharacteristics>${rate}<width>${width}</width><height>${height}</height><pixelaspectratio>square</pixelaspectratio></samplecharacteristics></format>${tracks(videoLayers(doc), "video")}
      </video>
      <audio>${tracks(audioLayers(doc), "audio")}
      </audio>
    </media>
  </sequence>
</xmeml>
`;
}

function tc(sec: number, fps: number): string {
  const total = Math.max(0, Math.round(sec * fps));
  const fr = total % fps;
  const s = Math.floor(total / fps);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(Math.floor(s / 3600))}:${p(Math.floor((s % 3600) / 60))}:${p(s % 60)}:${p(fr)}`;
}

/** CMX 3600 EDL of the main video lane (EDLs carry one video track). */
export function buildTimelineEdl(doc: TimelineDoc, name: string, fileName: (assetId: string) => string): string {
  const fps = doc.fps ?? 30;
  const lines = [`TITLE: ${name.replace(/[\r\n]+/g, " ").slice(0, 70)}`, "FCM: NON-DROP FRAME", ""];
  const reels = new Map<string, string>();
  videoLayers(doc)[0]!
    .slice()
    .sort((a, b) => a.start - b.start)
    .forEach((p, i) => {
      if (!reels.has(p.assetId)) reels.set(p.assetId, `AX${String(reels.size + 1).padStart(4, "0")}`);
      const reel = reels.get(p.assetId)!;
      const n = String(i + 1).padStart(3, "0");
      lines.push(
        `${n}  ${reel.padEnd(8)} AA/V  C        ${tc(p.srcIn, fps)} ${tc(p.srcIn + p.duration * p.speed, fps)} ${tc(p.start, fps)} ${tc(p.start + p.duration, fps)}`,
        `* FROM CLIP NAME: ${fileName(p.assetId)}`,
        ...(p.speed !== 1 ? [`M2   ${reel.padEnd(8)} ${(p.speed * fps).toFixed(1).padStart(6)} ${tc(p.srcIn, fps)}`] : []),
        "",
      );
    });
  return lines.join("\n");
}
