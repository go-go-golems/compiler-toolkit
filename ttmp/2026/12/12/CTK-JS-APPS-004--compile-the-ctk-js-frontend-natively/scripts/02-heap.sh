#!/usr/bin/env bash
# One invocation under batch. Separate processes for the self-compile and
# the full APPS-004 native build. Final validation runs outside the samples.
set -euo pipefail
s=$(realpath "$(dirname "$0")")
p=$(realpath ttmp/2026/12/12/CTK-JS-APPS-001--*/scripts)
a=$(realpath ttmp/2026/12/12/CTK-JS-APPS-002--*/scripts)
w="$s/work"
mkdir -p "$w"
export TMPDIR="$w"
node22=$(node --conditions=ctk-source --input-type=module -e "import {captureNode} from '@go-go-golems/ctk-js'; process.stdout.write(captureNode())")
"$node22" -v
"$node22" --trace-gc-nvp --expose-gc "$s/02-front.mjs" "$a" > "$w/front.log"
grep -E '^(heap-sample|matched)' "$w/front.log"
"$node22" --trace-gc-nvp --conditions=ctk-source --stack-size=4000 --max-old-space-size=8192 \
  "$s/01-native.mjs" "$p" "$a" > "$w/build.log"
grep '^heap-sample' "$w/build.log"
# Count GC observations only through the last stage of each workload.
for run in front build; do
  awk -v run="$run" '
    /total_size_before=/ {
      for (i=1; i<=NF; ++i) if ($i ~ /^total_size_before=/) {
        split($i, pair, "=")
        if (pair[2]+0 > peak) peak=pair[2]+0
      }
    }
    /^heap-sample/ {
      if ($3+0 > peak) peak=$3+0
      print run, $2, $3, peak, $4
    }
  ' OFS='\t' "$w/$run.log"
done > "$w/heap.tsv"
{ printf 'process\tstage\theap_used_bytes\tlargest_heap_observed_bytes\tpeak_rss_kib\n'; cat "$w/heap.tsv"; } > "$s/../sources/heap.tsv"
cat "$s/../sources/heap.tsv"
