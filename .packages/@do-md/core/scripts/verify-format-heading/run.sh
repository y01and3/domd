#!/bin/sh
# format() inside a heading: prefix kept, selection only (headless).
# Run from the core package root: sh scripts/verify-format-heading/run.sh
cd "$(dirname "$0")/../.." || exit 1
npx esbuild scripts/verify-format-heading/entry.ts \
  --bundle \
  --format=esm \
  --platform=node \
  --jsx=automatic \
  --packages=external \
  --alias:@do-md/utils=../utils \
  --alias:@do-md/zenith=../zenith \
  --outfile=scripts/verify-format-heading/out.mjs || exit 1
node scripts/verify-format-heading/out.mjs
