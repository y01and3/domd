#!/bin/sh
# Footnote definition blocks: headless assertion matrix.
# Run from the core package root: sh scripts/verify-footnotes/run.sh
cd "$(dirname "$0")/../.." || exit 1
npx esbuild scripts/verify-footnotes/entry.ts \
  --bundle \
  --format=esm \
  --platform=node \
  --jsx=automatic \
  --packages=external \
  --alias:@do-md/utils=../utils \
  --alias:@do-md/zenith=../zenith \
  --outfile=scripts/verify-footnotes/out.mjs || exit 1
node scripts/verify-footnotes/out.mjs
