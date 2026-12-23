#!/bin/sh
# Usage: scribble/release.sh <n>  → builds 0.15.0-scribble.<n>, prints the tgz path.
set -e
n="$1"; [ -n "$n" ] || { echo "usage: $0 <n>" >&2; exit 2; }
cd "$(dirname "$0")/../.packages/@do-md/core"
npm version --no-git-tag-version --allow-same-version "0.15.0-scribble.$n" >/dev/null
npm run build >&2
(cd dist && npm pack --silent) | tail -1 | sed "s#^#$(pwd)/dist/#"
