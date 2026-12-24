#!/bin/sh
# Editing a selection inside the last formatted word of a block (headless).
# Run from the core package root: sh scripts/verify-replace-formatted/run.sh
cd "$(dirname "$0")/../.." || exit 1
npx esbuild scripts/verify-replace-formatted/entry.ts \
  --bundle \
  --format=esm \
  --platform=node \
  --jsx=automatic \
  --packages=external \
  --alias:@do-md/utils=../utils \
  --alias:@do-md/zenith=../zenith \
  --outfile=scripts/verify-replace-formatted/out.mjs || exit 1
node scripts/verify-replace-formatted/out.mjs
