#!/bin/sh
# Runs every scripts/verify-*/run.sh (and the main.ts/main.tsx suites via esbuild,
# with --packages=external as verify-render-component's header documents);
# baseline failures upstream already has are reported but do not fail the run.
cd "$(dirname "$0")/../.packages/@do-md/core" || exit 1
BASELINE="verify-empty-blocks"
fail=0
for dir in scripts/verify-*/; do
  name=$(basename "$dir")
  if [ -f "$dir/run.sh" ]; then out=$(sh "$dir/run.sh" 2>&1); code=$?
  else
    main=$(ls "$dir"main.ts "$dir"main.tsx 2>/dev/null | head -1)
    out=$(npx esbuild "$main" --bundle --format=esm --platform=node --jsx=automatic --packages=external \
      --alias:@do-md/utils=../utils --alias:@do-md/zenith=../zenith \
      --outfile="$dir/out.mjs" --log-level=error && node "$dir/out.mjs" 2>&1); code=$?
  fi
  last=$(printf '%s\n' "$out" | tail -1)
  if [ $code -eq 0 ] && ! printf '%s' "$last" | grep -qE '[1-9][0-9]* (assertion\(s\) )?failed'; then
    echo "$name: PASS $last"
  else
    case " $BASELINE " in *" $name "*) echo "$name: BASELINE-FAIL $last" ;;
      *) echo "$name: FAIL $last"; fail=1 ;; esac
  fi
done
exit $fail
