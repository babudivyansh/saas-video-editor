import UploadService from "../../modules/upload-service";

// Keeps the app awake while it uploads (the native foreground service in
// modules/upload-service). Every upload holds it while its parts go up
// (src/features/create/upload.ts sendParts); the service runs while anyone
// holds it and shows one "Uploading…" notification with the latest progress.
//
// On builds without the module (older APKs, tests) every call does nothing:
// uploads then pause in the background and resume on return, as before.

/** Between two queued files the service stays up, since Android won't let a stopped app start it again from the background. */
const STOP_DELAY_MS = 5_000;
/** At most one notification update per this, so a fast upload doesn't flood the notification shade. */
const UPDATE_EVERY_MS = 1_000;

type Holder = { name: string; fraction: number };

const holders = new Map<number, Holder>();
let seq = 0;
let running = false;
let stopTimer: ReturnType<typeof setTimeout> | null = null;
let lastUpdate = 0;

/** What the notification says for everything being uploaded now. */
export function describe(list: Holder[]): { title: string; text: string; percent: number } {
  const only = list.length === 1 ? list[0] : undefined;
  if (only) {
    const percent = Math.round(only.fraction * 100);
    return { title: `Uploading ${only.name}`, text: `${percent}% · keeps going if you leave the app`, percent };
  }
  const percent = Math.round((list.reduce((sum, h) => sum + h.fraction, 0) / Math.max(1, list.length)) * 100);
  return { title: `Uploading ${list.length} files`, text: `${percent}% · keeps going if you leave the app`, percent };
}

function refresh(force = false) {
  if (!UploadService || !running) return;
  const now = Date.now();
  if (!force && now - lastUpdate < UPDATE_EVERY_MS) return;
  lastUpdate = now;
  const d = describe([...holders.values()]);
  UploadService.update(d.title, d.text, d.percent);
}

/**
 * Holds the service for one upload. Returns `progress(fraction)` to report
 * how far it is and `release()` for when it's done, failed or cancelled.
 */
export function holdForUpload(name: string): { progress: (fraction: number) => void; release: () => void } {
  const id = ++seq;
  holders.set(id, { name, fraction: 0 });
  if (stopTimer) {
    clearTimeout(stopTimer);
    stopTimer = null;
  }
  if (UploadService && !running) {
    const d = describe([...holders.values()]);
    running = UploadService.start(d.title, d.text);
  } else {
    refresh(true);
  }
  let released = false;
  return {
    progress: (fraction) => {
      const h = holders.get(id);
      if (!h) return;
      h.fraction = Math.max(0, Math.min(1, fraction));
      refresh();
    },
    release: () => {
      if (released) return;
      released = true;
      holders.delete(id);
      if (holders.size > 0) return refresh(true);
      if (!UploadService || !running) return;
      stopTimer = setTimeout(() => {
        stopTimer = null;
        if (holders.size > 0 || !running) return;
        running = false;
        UploadService?.stop();
      }, STOP_DELAY_MS);
    },
  };
}
