import type { NextConfig } from "next";
import { VIDEO_STUDIO_LIVE } from "./lib/video-studio/launch";
import { withSentryConfig } from "@sentry/nextjs/config";
import createNextIntlPlugin from "next-intl/plugin";

// Build workers for "Collecting page data" and static generation. Next's
// default is os.cpus() - 1, and Hostinger reports the whole server's 48 cores
// to an account limited to a few, so it started 47 workers — each importing
// the server bundle and opening Redis/DB clients — beside the live app, under
// the same account memory/process limits. The 2026-11-18 rebuild of #453 died
// there with no error printed. 4 is Next's own fallback count. Override with
// NEXT_BUILD_CPUS (1-64) if a host needs a different number.
function buildCpus(raw: string | undefined): number {
  const n = Number.parseInt(raw ?? "", 10);
  return Number.isFinite(n) && n >= 1 && n <= 64 ? n : 4;
}

const nextConfig: NextConfig = {
  output: "standalone", // Optimizes build size for Node.js shared hosting
  poweredByHeader: false, // no free framework fingerprint in every response

  // Keep native packages out of the server bundle to prevent Turbopack build errors.
  //
  // pdfkit is here for a different reason than the other two: it is pure JS, but
  // it loads its built-in font metrics (.afm) from disk by path at runtime. When
  // it is bundled, those data files are not traced into the standalone output and
  // every report build dies with
  //   ENOENT … node_modules/pdfkit/js/data/Helvetica.afm
  // Only the standalone build shows this — in dev the files resolve from the
  // source tree, so it looked fine locally while PDF was broken in production.
  // fontkit (the caption engine's text measurement, lib/captions/engine/fonts.ts)
  // is Node-only and large; bundling it into every route that imports the
  // render pipeline made dev compiles noticeably slower.
  // onnxruntime-web (AutoClip's local face detector, lib/face-detect-local.ts)
  // loads its .wasm from beside its own file at runtime; bundled, that path
  // points into .next and the load fails.
  serverExternalPackages: ["ffmpeg-static", "@napi-rs/canvas", "pdfkit", "youtube-dl-exec", "fontkit", "onnxruntime-web"],
  // youtube-dl-exec spawns a plain `yt-dlp` executable that lives in the
  // package's bin/ — it is not a JS `require`, so Next's standalone tracer never
  // followed it and the binary was left out of the deploy. At runtime all three
  // yt-dlp callers resolve it as `${cwd}/node_modules/youtube-dl-exec/bin/yt-dlp`
  // and got spawn ENOENT, which is why the YouTube + Instagram downloaders AND
  // AutoClip's URL import all failed in production while working in dev (where the
  // binary resolves from the source tree). Force the binary into the trace for
  // exactly the routes that spawn it. bin/** covers yt-dlp (Linux) and
  // yt-dlp.exe (Windows) without hardcoding a platform.
  //
  // The ffmpeg binaries are the same story: utils/ffmpeg-render.ts probes for
  // them with fs.existsSync on a loop variable, which the tracer cannot follow
  // (and which is marked turbopackIgnore — unmarked, it traced the ENTIRE
  // project into .next/standalone). Ship them explicitly instead, for every
  // route (and so the in-process render workers started from instrumentation):
  //   - vendor/ffmpeg/ffmpeg: the pinned, checksum-verified Linux production
  //     runtime from scripts/install-render-ffmpeg.mjs (absent on Windows/macOS).
  //   - ffmpeg-static's binary: the dev fallback, and what resolveFfmpegBin()
  //     falls through to when the pinned runtime is missing.
  outputFileTracingIncludes: {
    "/**": [
      // sharp's native libvips libraries. The tracer copies sharp's .node
      // binary but not the DLLs/.so it loads beside it (sharp 0.35 only hints
      // the Linux one via require.resolve), and without them the server dies
      // at boot loading the instrumentation hook.
      "./node_modules/@img/**/*",
      "./vendor/ffmpeg/ffmpeg",
      "./node_modules/ffmpeg-static/ffmpeg",
      "./node_modules/ffmpeg-static/ffmpeg.exe",
      // The face detector: its model (read by path) and the one WebAssembly
      // build onnxruntime-web's Node entry loads (fetched by path, so the
      // tracer can't see it). Not the package's other ~140 MB of builds.
      "./vendor/models/yunet/*.onnx",
      "./node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.mjs",
      "./node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm",
    ],
    // vendor/yt-dlp/** is the pinned standalone Linux build (one-directory:
    // yt-dlp_linux + _internal/, nothing unpacked to the noexec /tmp) from
    // scripts/install-ytdlp.mjs — what production runs (lib/ytdlp.ts).
    // youtube-dl-exec's bin/ is the Windows/macOS dev binary; its Linux file
    // is a Python zipapp the Hostinger host's Python 3.9 can't run.
    "/api/tools/youtube-downloader": ["./vendor/yt-dlp/**", "./node_modules/youtube-dl-exec/bin/**"],
    "/api/tools/instagram-downloader": ["./vendor/yt-dlp/**", "./node_modules/youtube-dl-exec/bin/**"],
    "/api/projects/[id]/import-url": ["./vendor/yt-dlp/**", "./node_modules/youtube-dl-exec/bin/**"],
  },
  turbopack: {
    // Pin the workspace root to this project. Without this, Next can infer the
    // wrong root if an ancestor directory (e.g. the home dir) contains a stray
    // lockfile, which misplaces Turbopack's on-disk cache and can break dev.
    root: __dirname,
  },
  experimental: {
    cpus: buildCpus(process.env.NEXT_BUILD_CPUS),
    // proxy.ts runs an auth gate on every /api/* request, and this fork
    // buffers the request body (to let both proxy and the route handler read
    // it) up to this limit before silently truncating the rest — the default
    // 10MB was truncating /api/upload's multipart body for any video over
    // that size, which the route then rejects as an invalid/incomplete
    // upload. Match /api/upload's own 500MB cap (utils intentionally reject
    // anything larger there already) rather than raising this without bound.
    proxyClientMaxBodySize: "500mb",
    // Record that this app takes security-only Next.js upgrades from the
    // automated agent upgrade flow.
    agentUpgrade: "security",
    // Run Turbopack's Node-side work (PostCSS/Tailwind for globals.css, the
    // webpack loaders Sentry adds) on worker threads inside the build process
    // instead of spawned child processes. On Hostinger the spawned processes
    // die before Turbopack can connect to them — "creating new process: node
    // process exited before we could connect to it with exit status: 0" —
    // which panicked the build, first in a Sentry loader and then, with those
    // removed, in PostCSS (2026-09-28). Threads need no new process at all.
    //
    // Production builds only. Under `next dev` on Windows the same setting
    // crashes the dev server on the first page compile (V8 "Check failed:
    // object_ != kGlobalHandleZapValue" / "Check failed: node->IsInUse()", and
    // an HMR createIpc "Port ... NaN"). Dev never ran on Hostinger, so it keeps
    // Turbopack's default child processes.
    ...(process.env.NODE_ENV === "production" ? { turbopackPluginRuntimeStrategy: "workerThreads" as const } : {}),
  },
  images: {
    remotePatterns: [
      // Generated/uploaded video+image assets (bucket/region are configurable
      // via AWS_S3_BUCKET/AWS_REGION, hence the wildcard rather than one fixed host).
      { protocol: "https", hostname: "*.s3.*.amazonaws.com" },
      // Google OAuth profile avatar images.
      { protocol: "https", hostname: "lh3.googleusercontent.com" },
    ],
    // Next 16 only honours qualities on this allowlist, defaulting to [75].
    // The tool-page artwork carries small caption text that 75 visibly softens.
    qualities: [75, 90],
  },
  // Content-Security-Policy moved to proxy.ts (see lib/csp.ts) so it can
  // carry a per-request nonce — next.config.ts's headers() is static and
  // can't vary per request. Every other security header here doesn't need
  // one, so they stay declared statically.
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        ],
      },
      // Where an agent finds the machine-readable versions of the site
      // (RFC 8288).
      {
        source: "/",
        headers: [
          {
            key: "Link",
            value: [
              '</index.md>; rel="alternate"; type="text/markdown"',
              '</llms.txt>; rel="describedby"; type="text/plain"',
              '</.well-known/ai-catalog.json>; rel="ai-catalog"; type="application/ai-catalog+json"',
            ].join(", "),
          },
        ],
      },
      // The editor's Record tab (Audio → Record) needs the microphone, from
      // this origin only. Later matching rules override earlier ones per key.
      {
        source: "/dashboard/editor",
        headers: [{ key: "Permissions-Policy", value: "camera=(), microphone=(self), geolocation=()" }],
      },
    ];
  },
  // Subscription/Credits/Payment-History were consolidated into the single
  // tabbed /billing page (see app/billing/page.tsx) — permanent redirects so
  // existing bookmarks/emails linking to the old profile sub-pages still land
  // on the right content.
  async redirects() {
    return [
      // Billing is an overlay now, not a route. /billing must keep resolving:
      // four email CTAs and the auto-top-up link hardcode
      // https://clipiro.com/billing, and Notification rows in the database
      // carry href "/billing" — none of which can be edited retroactively.
      // Query strings forward automatically (same mechanism the /signup
      // redirect below relies on), so /billing?tab=history arrives intact.
      { source: "/billing", destination: "/dashboard?billing=1", permanent: true },
      { source: "/dashboard/profile/subscription", destination: "/dashboard?billing=1", permanent: true },
      { source: "/dashboard/profile/credits", destination: "/dashboard?billing=1&tab=usage", permanent: true },
      { source: "/dashboard/profile/payment-history", destination: "/dashboard?billing=1&tab=history", permanent: true },
      // /signup never existed as a route — every affiliate referral link
      // generated before this fix points here. redirects() runs before Proxy
      // (see proxy.ts), and the query string forwards automatically, so
      // proxy.ts still sees ?ref= on the resulting /register request.
      { source: "/signup", destination: "/register", permanent: true },
      // The AI video generator was removed (2026-09-27). Its public page was
      // indexed and its dashboard route was linked from emails and quests.
      // Its address is Video Studio's public page from launch, so the redirect
      // until then is temporary: browsers keep a permanent one for good.
      ...(VIDEO_STUDIO_LIVE ? [] : [{ source: "/tools/ai-video-generator", destination: "/tools", permanent: false }]),
      { source: "/dashboard/tools/video-generator", destination: VIDEO_STUDIO_LIVE ? "/dashboard/tools/video-studio" : "/dashboard/tools", permanent: false },
      // The six create products were removed (2026-09-10) and the old
      // script → voice → compile wizard at /editor went with the 2026-09-29
      // audit. Old bookmarks, emails and quests land somewhere real instead
      // of a 404.
      { source: "/editor", destination: "/dashboard/editor", permanent: true },
      { source: "/dashboard/create/:product(reddit-video|text-video|split-video|streamer-video|viral-split-screen)", destination: "/dashboard", permanent: true },
      { source: "/dashboard/ai-creator", destination: "/dashboard", permanent: true },
      // Blog posts moved from the anonymous team byline to the founder's
      // (2026-11 SEO pass); the old hub page was indexed and linked.
      { source: "/blog/author/clipiro-team", destination: "/blog/author/divyansh-verma", permanent: true },
      // The Social Tracker went from six tabs to two (2026-11). Old links,
      // bookmarks and report emails land on the view that replaced each one.
      // Not permanent: a tab could come back.
      { source: "/dashboard/social-tracker/content", destination: "/dashboard/social-tracker/posts", permanent: false },
      { source: "/dashboard/social-tracker/reports", destination: "/dashboard/social-tracker/settings", permanent: false },
      { source: "/dashboard/social-tracker/:tab(audience|competitors)", destination: "/dashboard/social-tracker", permanent: false },
    ];
  },
};

const withNextIntl = createNextIntlPlugin("./i18n/request.ts");

// Source-map upload only runs when SENTRY_AUTH_TOKEN/ORG/PROJECT are set;
// without them this just wraps error/tracing instrumentation with no-op
// upload, so the build stays green with no Sentry account configured yet.
export default withSentryConfig(withNextIntl(nextConfig), {
  silent: true,
  org: process.env.SENTRY_ORG,
  project: process.env.SENTRY_PROJECT,
  authToken: process.env.SENTRY_AUTH_TOKEN,
  widenClientFileUpload: true,
});
