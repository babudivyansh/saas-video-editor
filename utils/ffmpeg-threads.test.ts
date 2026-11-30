import { afterEach, describe, expect, it } from "vitest";
import { capFfmpegArgs, encodeArgs, ffmpegThreads } from "./ffmpeg-render";

// Production is a shared host that reports 48 cores; uncapped ffmpeg decode and
// filter threads pinned the plan at 100% CPU. See ffmpegThreads.
describe("capFfmpegArgs", () => {
  afterEach(() => { delete process.env.FFMPEG_THREADS; });

  it("caps filter threads globally and decoder threads per input", () => {
    const out = capFfmpegArgs(["-y", "-ss", "1", "-i", "a.mp4", "-i", "b.mp4", "-map", "0:v", ...encodeArgs("cpu"), "o.mp4"]);
    expect(out.slice(0, 4)).toEqual(["-filter_threads", "2", "-filter_complex_threads", "2"]);
    expect(out.join(" ")).toContain("-ss 1 -threads 2 -i a.mp4 -threads 2 -i b.mp4");
    // The output pin for libx264 survives untouched.
    expect(out.join(" ")).toContain("-threads 1 -c:v libx264");
  });

  it("leaves an input that already sets -threads alone", () => {
    const out = capFfmpegArgs(["-threads", "4", "-i", "a.mp4", "o.mp4"]);
    expect(out.filter((a) => a === "-threads")).toHaveLength(1);
  });

  it("does not touch a bare probe", () => {
    expect(capFfmpegArgs(["-i", "a.mp4"])).toEqual(["-i", "a.mp4"]);
  });

  it("reads FFMPEG_THREADS, falling back to 2 on junk", () => {
    process.env.FFMPEG_THREADS = "1";
    expect(ffmpegThreads()).toBe(1);
    process.env.FFMPEG_THREADS = "nope";
    expect(ffmpegThreads()).toBe(2);
  });
});

// CLIPIRO-WEB-14/-24/-25 (2026-11-24/25): parallel renders hit the host's
// process/thread limit; those failures are retried, input errors are not.
describe("isTransientResourceError / withResourceRetry", () => {
  it("recognises spawn EAGAIN and ffmpeg's thread-allocation failure", async () => {
    const { isTransientResourceError } = await import("./ffmpeg-render");
    expect(isTransientResourceError(Object.assign(new Error("spawn /x/ffmpeg EAGAIN"), { code: "EAGAIN" }))).toBe(true);
    expect(isTransientResourceError(new Error("FFmpeg exited 1:\nFailed to inject frame into filter network: Resource temporarily unavailable"))).toBe(true);
    expect(isTransientResourceError(new Error("FFmpeg exited 1:\nInvalid data found when processing input"))).toBe(false);
  });

  it("retries a transient failure and gives up on any other at once", async () => {
    const { withResourceRetry } = await import("./ffmpeg-render");
    let calls = 0;
    const ok = await withResourceRetry("t", async () => {
      if (++calls < 3) throw Object.assign(new Error("spawn EAGAIN"), { code: "EAGAIN" });
      return "done";
    }, [0, 0, 0]);
    expect(ok).toBe("done");
    expect(calls).toBe(3);

    let other = 0;
    await expect(withResourceRetry("t", async () => { other++; throw new Error("Invalid data"); }, [0, 0])).rejects.toThrow("Invalid data");
    expect(other).toBe(1);
  });
});
