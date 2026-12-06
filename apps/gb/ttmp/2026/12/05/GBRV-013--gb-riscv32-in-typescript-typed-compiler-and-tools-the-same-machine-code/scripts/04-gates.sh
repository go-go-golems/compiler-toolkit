#!/bin/sh
# 04-gates.sh — the port's gates, in the repository root, each heavy one right after 03-wait-quiet.sh (no benchmark
# timing on the host). Writes each gate's output to OUT/ (default: a fresh directory under /tmp) and a summary to stdout.
#   1. npm run typecheck            2. npm test                    3. gen-interp + git diff --exit-code runtime/gen
#   4. make cpu-test (+ sha256 of the vectors)                     5. npm run golden            6. npm run image-check
#   With BASE_IMG=DIR (the images an earlier image-check wrote: DIR/sml.gbimg, …), gate 6 also compares the new images
#   with those, field by field except the compiler id (05-image-diff.mjs).
# Exit 0 when all pass. GATES=1,2,3 runs a subset.
HERE=$(cd "$(dirname "$0")" && pwd)
OUT=${OUT:-$(mktemp -d /tmp/gates.XXXXXX)}
GATES=${GATES:-1,2,3,4,5,6}
mkdir -p "$OUT"
st=0
want() { echo ",$GATES," | grep -q ",$1,"; }
run() { # name, command
  t0=$(date +%s)
  sh -c "$2" > "$OUT/$1.txt" 2>&1; rc=$?
  echo "$1: exit $rc ($(( $(date +%s) - t0 )) s)"
  [ $rc -eq 0 ] || st=1
}
if want 1; then run typecheck 'npm run typecheck'; tail -5 "$OUT/typecheck.txt" | grep -i error; fi
if want 2; then run test 'npm test'; grep -E '^ℹ (tests|pass|fail) ' "$OUT/test.txt" | tr '\n' ' '; echo; fi
if want 3; then run gen 'node compiler/sm83/gen-interp.* && git diff --exit-code --stat runtime/gen'; cat "$OUT/gen.txt"; fi
if want 4; then "$HERE/03-wait-quiet.sh"; run cpu 'make cpu-test && sha256sum build/cpu-vectors/vectors.bin'; grep -E 'gen-vectors:|check-meta:|mismatching|cpu-test:|vectors.bin' "$OUT/cpu.txt"; fi
if want 5; then "$HERE/03-wait-quiet.sh"; run golden 'npm run golden'; grep -E 'regions|differ|Error' "$OUT/golden.txt"; fi
if want 6; then "$HERE/03-wait-quiet.sh"; run image 'npm run image-check && sha256sum build/tests/image/sml.gbimg build/tests/image/metroid2.gbimg build/tests/image/sml2.gbimg'; grep -oE '^[a-z0-9]+: [0-9]+ regions, [0-9]+ blocks, code [0-9]+ bytes, image [0-9]+ bytes|[0-9]+ problems|^[0-9a-f]{64} .*' "$OUT/image.txt"
  if [ -n "$BASE_IMG" ]; then for g in sml metroid2 sml2; do node "$HERE/05-image-diff.mjs" . "$BASE_IMG/$g.gbimg" "build/tests/image/$g.gbimg" | head -1 || st=1; done; fi
fi
echo "outputs: $OUT; all: $([ $st -eq 0 ] && echo PASS || echo FAIL)"
exit $st
