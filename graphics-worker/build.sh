#!/usr/bin/env bash
# Builds worker.zip: HyperFrames' released Lambda package (pinned by checksum)
# with its handler replaced by index.mjs. Needs Node 22.19+, curl and python3.
set -euo pipefail
cd "$(dirname "$0")"
VERSION=0.10.39
SHA=ff208bd545f5dc4257ce3df330d2e8c4bb02a329da0e44711d885380fbe839a9
BUILD=${BUILD:-.build}
mkdir -p "$BUILD"
PUPPETEER_SKIP_DOWNLOAD=1 npm ci --no-audit --no-fund
BASE="$BUILD/hyperframes-$VERSION.zip"
[ -f "$BASE" ] || curl -fsSL -o "$BASE" "https://github.com/heygen-com/hyperframes/releases/download/v$VERSION/hyperframes-lambda-handler.zip"
echo "$SHA *$BASE" | sha256sum -c -
npx esbuild index.mjs --bundle --platform=node --target=node22 --format=esm --outfile="$BUILD/index.mjs" --log-level=warning \
  --external:@sparticuz/chromium --external:puppeteer --external:puppeteer-core \
  --banner:js='import{createRequire as __cr}from"module";import{fileURLToPath as __fu}from"url";import{dirname as __dn}from"path";const require=__cr(import.meta.url),__filename=__fu(import.meta.url),__dirname=__dn(__filename);'
python3 - "$BASE" "$BUILD/index.mjs" "$BUILD/worker.zip" <<'PY'
import sys, zipfile
base, handler, out = sys.argv[1:]
with zipfile.ZipFile(base) as src, zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as dst:
    for item in src.infolist():  # keeps each file's mode, so ffmpeg stays runnable
        if item.filename != "handler.mjs":
            dst.writestr(item, src.read(item.filename), zipfile.ZIP_DEFLATED)
    info = zipfile.ZipInfo("index.mjs", (2026, 1, 1, 0, 0, 0))
    info.external_attr = 0o644 << 16
    dst.writestr(info, open(handler, "rb").read(), zipfile.ZIP_DEFLATED)
PY
ls -l "$BUILD/worker.zip"
