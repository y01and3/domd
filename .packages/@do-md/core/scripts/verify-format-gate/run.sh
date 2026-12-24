#!/bin/sh
# format() writes only where formatState says it can (headless).
# Run from the core package root: sh scripts/verify-format-gate/run.sh
cd "$(dirname "$0")/../.." || exit 1
npx esbuild scripts/verify-format-gate/entry.ts \
  --bundle \
  --format=esm \
  --platform=node \
  --jsx=automatic \
  --packages=external \
  --alias:@do-md/utils=../utils \
  --alias:@do-md/zenith=../zenith \
  --outfile=scripts/verify-format-gate/out.mjs || exit 1
node scripts/verify-format-gate/out.mjs
