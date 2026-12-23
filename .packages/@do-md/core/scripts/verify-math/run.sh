#!/bin/sh
# Math: inline-rule flags, the active prop and $$ fences (headless).
# Run from the core package root: sh scripts/verify-math/run.sh
cd "$(dirname "$0")/../.." || exit 1
npx esbuild scripts/verify-math/entry.ts \
  --bundle \
  --format=esm \
  --platform=node \
  --jsx=automatic \
  --packages=external \
  --alias:@do-md/utils=../utils \
  --alias:@do-md/zenith=../zenith \
  --outfile=scripts/verify-math/out.mjs || exit 1
node scripts/verify-math/out.mjs
