#!/bin/sh
# Code block footer slot: export and view-only rendering (headless).
# Run from the core package root: sh scripts/verify-code-footer/run.sh
cd "$(dirname "$0")/../.." || exit 1
npx esbuild scripts/verify-code-footer/entry.ts \
  --bundle \
  --format=esm \
  --platform=node \
  --jsx=automatic \
  --packages=external \
  --alias:@do-md/utils=../utils \
  --alias:@do-md/zenith=../zenith \
  --outfile=scripts/verify-code-footer/out.mjs || exit 1
node scripts/verify-code-footer/out.mjs
