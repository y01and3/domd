#!/bin/sh
# Composing over a selection edits the model as typing over it does (headless).
# Run from the core package root: sh scripts/verify-compose-over-selection/run.sh
cd "$(dirname "$0")/../.." || exit 1
npx esbuild scripts/verify-compose-over-selection/entry.ts \
  --bundle \
  --format=esm \
  --platform=node \
  --jsx=automatic \
  --packages=external \
  --alias:@do-md/utils=../utils \
  --alias:@do-md/zenith=../zenith \
  --outfile=scripts/verify-compose-over-selection/out.mjs || exit 1
node scripts/verify-compose-over-selection/out.mjs
