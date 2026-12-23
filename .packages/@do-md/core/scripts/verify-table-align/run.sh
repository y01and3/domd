#!/bin/sh
# Table column alignment from the delimiter row: headless assertion matrix.
# Run from the core package root: sh scripts/verify-table-align/run.sh
cd "$(dirname "$0")/../.." || exit 1
npx esbuild scripts/verify-table-align/entry.ts \
  --bundle \
  --format=esm \
  --platform=node \
  --jsx=automatic \
  --packages=external \
  --alias:@do-md/utils=../utils \
  --alias:@do-md/zenith=../zenith \
  --outfile=scripts/verify-table-align/out.mjs || exit 1
node scripts/verify-table-align/out.mjs
