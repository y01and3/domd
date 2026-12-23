#!/bin/sh
# `_` / `__` / `___` emphasis: headless assertion matrix.
cd "$(dirname "$0")/../.." || exit 1
npx esbuild scripts/verify-underscore/entry.ts \
  --bundle \
  --format=esm \
  --platform=node \
  --jsx=automatic \
  --alias:@do-md/utils=../utils \
  --alias:@do-md/zenith=../zenith \
  --outfile=scripts/verify-underscore/out.mjs || exit 1
node scripts/verify-underscore/out.mjs
