#!/bin/sh
# Typing over the text of a heading keeps its prefix (headless).
# Run from the core package root: sh scripts/verify-heading-type-over/run.sh
cd "$(dirname "$0")/../.." || exit 1
npx esbuild scripts/verify-heading-type-over/entry.ts \
  --bundle \
  --format=esm \
  --platform=node \
  --jsx=automatic \
  --packages=external \
  --alias:@do-md/utils=../utils \
  --alias:@do-md/zenith=../zenith \
  --outfile=scripts/verify-heading-type-over/out.mjs || exit 1
node scripts/verify-heading-type-over/out.mjs
