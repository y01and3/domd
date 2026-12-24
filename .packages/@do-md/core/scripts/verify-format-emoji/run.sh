#!/bin/sh
# format() offsets beside emoji and other surrogate pairs (headless).
# Run from the core package root: sh scripts/verify-format-emoji/run.sh
cd "$(dirname "$0")/../.." || exit 1
npx esbuild scripts/verify-format-emoji/entry.ts \
  --bundle \
  --format=esm \
  --platform=node \
  --jsx=automatic \
  --packages=external \
  --alias:@do-md/utils=../utils \
  --alias:@do-md/zenith=../zenith \
  --outfile=scripts/verify-format-emoji/out.mjs || exit 1
node scripts/verify-format-emoji/out.mjs
