#!/bin/sh
# Text the browser writes into a heading's prefix node is flushed (headless).
# Run from the core package root: sh scripts/verify-heading-dirty-dom/run.sh
cd "$(dirname "$0")/../.." || exit 1
npx esbuild scripts/verify-heading-dirty-dom/entry.ts \
  --bundle \
  --format=esm \
  --platform=node \
  --jsx=automatic \
  --packages=external \
  --alias:@do-md/utils=../utils \
  --alias:@do-md/zenith=../zenith \
  --outfile=scripts/verify-heading-dirty-dom/out.mjs || exit 1
node scripts/verify-heading-dirty-dom/out.mjs
