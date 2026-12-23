#!/bin/sh
# Paragraph lines that only look like a block start: headless assertion matrix.
# Run from the core package root: sh scripts/verify-paragraph-lines/run.sh
cd "$(dirname "$0")/../.." || exit 1
npx esbuild scripts/verify-paragraph-lines/entry.ts \
  --bundle \
  --format=esm \
  --platform=node \
  --jsx=automatic \
  --packages=external \
  --alias:@do-md/utils=../utils \
  --alias:@do-md/zenith=../zenith \
  --outfile=scripts/verify-paragraph-lines/out.mjs || exit 1
node scripts/verify-paragraph-lines/out.mjs
