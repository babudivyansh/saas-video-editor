# Graphics worker

One AWS Lambda function that draws Autopilot's animated hook titles and rolling
numbers. A self-contained HTML page goes in, a transparent WebM comes back in
the reply. It uses no storage, and its role can only write its own log.

```
lib/auto-edit/graphics/page.ts    the page (words, fonts, motion)
lib/auto-edit/graphics/swap.ts    which texts become clips, and the swap
lib/auto-edit/graphics/render.ts  calls this function, saves the clips
graphics-worker/index.mjs         this function: page -> WebM
```

**Optional by design.** With `AUTOPILOT_GRAPHICS_FUNCTION` unset, or when a
render fails, is throttled or takes over 60 s, the edit keeps its plain text.

## Deploy

In AWS CloudShell, in the app's region, with this folder uploaded:

```sh
APP_USER=<the app's IAM user> EMAIL=<for the $5 alert> bash deploy.sh
```

Then set `AUTOPILOT_GRAPHICS_FUNCTION=clipiro-graphics` on the app's server.
`AWS_REGION` there must be the region you deployed to. `destroy.sh` undoes it.

Changing a look (`page.ts`) needs no deploy here: raise `VERSION` in `render.ts`.
Deploy again only when `index.mjs` or the HyperFrames version changes. To change
that version, update it in `package.json` and `build.sh` with the new checksum.

## Why it is built this way

- **Not on the web server.** Production is shared hosting with capped CPU, and
  this runs a headless Chrome.
- **Not HyperFrames' own AWS stack.** That adds Step Functions, an S3 bucket and
  a much wider set of permissions, to split long videos. These clips are 1-3 s.
- **Not GSAP.** Its free licence bars no-code animation tools that compete with
  Webflow. The motion is ~20 lines of our own code.

## Numbers

Measured on AWS (ap-south-1, 3008 MB), 2026-12-13, for a 2.5 s title:

- 12 s warm, 15 s cold, four at once in 16 s. 791 MB of memory at most.
- About $0.0006 each (13 s at $0.0000167 per GB-second), before the free allowance.
- A whole real edit of a 26 s take, animated title included: 68 s.
- An edit makes at most 4 graphics, at the same time. New AWS accounts may run
  only 10 functions at once; past that, edits fall back to plain text. Ask AWS
  for a higher "Concurrent executions" limit as use grows.
