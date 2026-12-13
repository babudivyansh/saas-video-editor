# Autopilot animated graphics: HyperFrames prototype

Two graphics (a title with a highlighted word, a rolling counter) written as
HTML, rendered to transparent clips by [HyperFrames](https://github.com/heygen-com/hyperframes)
(Apache 2.0) and laid over footage by Autopilot's existing renderer. **The app
does not use this.** It has its own `package.json`, so nothing here reaches the
app's dependencies.

| File | What it is |
| --- | --- |
| `graphics.ts` | Options in, one `index.html` out. Pure; escapes the transcript's text. |
| `render.mjs` | Renders in one process, or split the way the Lambda adapter does it. |
| `bench.mjs` | Time, size and transparency of each way to render. |
| `samples.mjs` | The graphics the tests render. |
| `aws-test/` | Runs them on real AWS Lambda from CloudShell (`run.sh`), then removes it all (`cleanup.sh`). `bundle.mjs` makes the folder to upload. |
| `composite.ts` | Places the clips on the overlay lane with `renderDocFromFiles`. |

## Run it

```sh
npm ci --prefix prototypes/autopilot-graphics
npx hyperframes browser ensure      # or set PRODUCER_HEADLESS_SHELL_PATH
npx tsx prototypes/autopilot-graphics/bench.mjs out
npx tsx prototypes/autopilot-graphics/composite.ts out
```

Split and one-process renders match (SSIM 0.996 and 0.997).

Set `HYPERFRAMES_NO_TELEMETRY=1` to keep HyperFrames from sending usage data.

## Findings (2026-12-13, Windows dev machine under other load)

Each clip is 2.5 s, 75 frames, 1080 px wide and 560 or 640 px tall.

| | Title | Counter |
| --- | --- | --- |
| WebM, one process | 14 s | 21 s |
| WebM, first run (cold) | 51 s | 54 s |
| ProRes MOV, one process | 7 s, 32 MB | 9 s, 26 MB |
| WebM size | 0.5 MB | 0.6 MB |
| Split, 3 chunks: plan / slowest chunk / join | 2.7 / 7.6 / 0.4 s | 17.1 / 12.9 / 0.8 s |

- **Transparency works**, including the split mode Lambda uses (HyperFrames
  0.10.39 accepts WebM there; only HDR is refused).
- **No renderer change needed.** `probeInputStreams` recognises the clips as VP9
  with alpha, like the Behind the Head cut-out.
- **Text is better than drawtext**: Hindi shaping, shrink to fit, masks, real
  easing. The counter rolls instead of swapping text clips.
- **It is slow**: about 0.2 s per frame. Transparent output forces Chrome's
  screenshot capture.
- **Not for the web server.** Production is shared hosting with capped CPU; a
  headless Chrome next to ffmpeg does not belong there. It needs Lambda or
  another worker.
- **Estimated Lambda cost**: about $0.004 per graphic (10 GB x 25 s x
  $0.0000167 per GB-second), so about 1 cent for three. Calculated from local
  times, not measured.
- **No GSAP.** Its free licence bars no-code animation tools that compete with
  Webflow, so ~20 lines of our own code drive the motion.

## Not tested

- A real Lambda deployment: cold start, Linux Chromium, real cost.
- Playing the clips in the editor preview (Safari's WebM alpha is incomplete).

## If this goes into Autopilot

1. Run `aws-test/` for real Lambda times and cost. HyperFrames' own `lambda
   destroy` leaves its S3 bucket behind; `cleanup.sh` removes it.
2. Start the graphics as soon as the plan is ready, next to the B-roll, and
   cache by a hash of the options.
3. On any failure or timeout, fall back to today's text clips.
4. Decide editing: today's titles stay editable text in the editor; a rendered
   clip does not. Changing one means rendering it again.
