#!/bin/sh
# Caret after a typed closing code fence (headless).
# Run from the core package root: sh scripts/verify-fence-caret/run.sh
cd "$(dirname "$0")/../.." || exit 1
npx esbuild scripts/verify-fence-caret/entry.ts \
  --bundle \
  --format=esm \
  --platform=node \
  --jsx=automatic \
  --packages=external \
  --alias:@do-md/utils=../utils \
  --alias:@do-md/zenith=../zenith \
  --outfile=scripts/verify-fence-caret/out.mjs || exit 1
node scripts/verify-fence-caret/out.mjs
