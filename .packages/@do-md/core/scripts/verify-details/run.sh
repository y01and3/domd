#!/bin/sh
# <details> blocks: headless assertion matrix.
# Run from the core package root: sh scripts/verify-details/run.sh
cd "$(dirname "$0")/../.." || exit 1
npx esbuild scripts/verify-details/entry.ts \
  --bundle \
  --format=esm \
  --platform=node \
  --jsx=automatic \
  --packages=external \
  --alias:@do-md/utils=../utils \
  --alias:@do-md/zenith=../zenith \
  --outfile=scripts/verify-details/out.mjs || exit 1
node scripts/verify-details/out.mjs
