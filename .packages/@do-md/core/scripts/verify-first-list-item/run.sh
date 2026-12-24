#!/bin/sh
# Replacing text at the start of a list keeps its first marker (headless).
# Run from the core package root: sh scripts/verify-first-list-item/run.sh
cd "$(dirname "$0")/../.." || exit 1
npx esbuild scripts/verify-first-list-item/entry.ts \
  --bundle \
  --format=esm \
  --platform=node \
  --jsx=automatic \
  --packages=external \
  --alias:@do-md/utils=../utils \
  --alias:@do-md/zenith=../zenith \
  --outfile=scripts/verify-first-list-item/out.mjs || exit 1
node scripts/verify-first-list-item/out.mjs
