import { File, Paths } from "expo-file-system";
import { Asset, requestPermissionsAsync } from "expo-media-library";
import * as Sharing from "expo-sharing";
import { Platform } from "react-native";
import { projects } from "@/lib/api";
import { reportHandledError } from "@/lib/sentry";
import { noteClipsSaved } from "@/lib/storeReview";

// A clip's MP4 on the phone: fetched from its signed link
// (GET /clips/:id/download) into the cache, then saved to the gallery
// (DCIM/, see saveOne) or handed to Android's share sheet.

/** The gallery permission was refused; `message` says how to fix it. */
export class GalleryDenied extends Error {
  constructor() {
    super("Clipiro can’t save to your gallery. Allow it under Photos and videos in Android settings.");
  }
}

/** Downloads a video from a signed link into the app cache; returns the local file uri. */
export async function fetchVideoFile(url: string, name: string): Promise<string> {
  const file = new File(Paths.cache, name);
  if (file.exists) file.delete(); // signed links change; the video may have been re-rendered
  const saved = await File.downloadFileAsync(url, file);
  return saved.uri;
}

/** Downloads one clip into the app cache; returns the local file uri. */
export async function fetchClipFile(clipId: string): Promise<string> {
  const link = await projects.downloadLink(clipId);
  return fetchVideoFile(link.url, `clip-${clipId}.mp4`);
}

/** Android 10 (API 29) and newer let an app add files to the gallery with no permission at all. */
const needsWritePermission = () => Platform.OS === "android" && typeof Platform.Version === "number" && Platform.Version < 29;

/**
 * Puts one local video into the gallery, in DCIM/ next to camera videos.
 *
 * Found on the emulator, 2026-12-06: expo-media-library files any ALBUM under
 * Pictures/ (MimeType.albumRootDirectory), so a "Clipiro" album lands in
 * Pictures/Clipiro/. Google Photos and most phone galleries only put DCIM
 * videos in their main timeline; other folders hide under "On this device", so
 * the person saw "Saved" and found nothing. A plain Asset.create (no album)
 * writes to DCIM/ (assetRootDirectory) in one MediaStore insert: no permission
 * on Android 10+, nothing read, nothing moved.
 */
async function saveOne(uri: string): Promise<void> {
  await Asset.create(uri);
}

/** Saves downloaded videos (local uris) into the gallery, then drops the cached copies. */
async function addToGallery(next: () => Promise<string>, count: number, onEach?: (done: number) => void): Promise<void> {
  if (needsWritePermission()) {
    const { status } = await requestPermissionsAsync(true);
    if (status !== "granted") throw new GalleryDenied();
  }
  for (let i = 0; i < count; i++) {
    const uri = await next();
    try {
      await saveOne(uri);
    } catch (e) {
      reportHandledError(e, "gallery:save");
      throw e;
    } finally {
      new File(uri).delete(); // the gallery has its own copy now (or the save failed)
    }
    onEach?.(i + 1);
  }
}

/** Saves a video from a signed link (an editor export) to the gallery. */
export async function saveVideoToGallery(url: string, name: string): Promise<void> {
  await addToGallery(() => fetchVideoFile(url, name), 1);
}

/** Opens Android's share sheet with a file from a signed link (a video unless `mimeType` says otherwise). */
export async function shareVideo(url: string, name: string, title: string, mimeType = "video/mp4"): Promise<void> {
  await Sharing.shareAsync(await fetchVideoFile(url, name), { mimeType, dialogTitle: title });
}

/** Writes a small text file (subtitles) and opens Android's share sheet with it. */
export async function shareTextFile(body: string, name: string, mimeType: string, title: string): Promise<void> {
  const file = new File(Paths.cache, name);
  if (file.exists) file.delete();
  await file.write(body);
  await Sharing.shareAsync(file.uri, { mimeType, dialogTitle: title });
}

/** Saves clips to the gallery, one at a time; `onEach` reports how many are done. */
export async function saveClipsToGallery(clipIds: string[], onEach?: (done: number) => void): Promise<void> {
  let i = 0;
  await addToGallery(() => fetchClipFile(clipIds[i++]!), clipIds.length, onEach);
  void noteClipsSaved(clipIds.length); // the Play review prompt (ANL-T3)
}

/** Opens Android's share sheet with the clip's MP4 (WhatsApp, Instagram, Drive…). */
export async function shareClip(clipId: string, title: string): Promise<void> {
  const uri = await fetchClipFile(clipId);
  await Sharing.shareAsync(uri, { mimeType: "video/mp4", dialogTitle: title });
}
