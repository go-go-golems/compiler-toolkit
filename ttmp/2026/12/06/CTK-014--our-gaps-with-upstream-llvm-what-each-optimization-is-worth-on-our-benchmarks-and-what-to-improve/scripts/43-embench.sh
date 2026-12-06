#!/usr/bin/env bash
# 43-embench.sh — Embench under callgrind, ctk-c against clang's wasm32 on the same backend (CTK-014; the harness's
# timings, ctk-011/harness 43e9fe5: ctk-c 1.71× gcc on Embench, wikisort 6.17× where clang→wasm32 is 0.64×). The
# harness builds each program (CPU_MHZ=1: one short run, enough for counts) as ctk-c, as ctk-c with the inlineCopy
# prototype (CTK_C_INLINE_COPY=32), and as the reference; each module goes through apps/wasm's x86-64 backend with
# named symbols (21-prof-so.py) and runs once under callgrind in ctk-c's WASI host. Then 22-prof-compare.py, twice:
# WORK/base (ctkc = ctk-c) and WORK/ic (ctkc = ctk-c with inlineCopy), the reference in both.
# Run on uu from the root of a synced worktree, with node_modules:
#   bash SCRIPTS/43-embench.sh WORK [PROGRAM…]          (default: all 19)
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
repo=$(cd "$here/../../../../../.." && pwd)
VALGRIND=${VALGRIND:-$HOME/ctk-uu/bin/valgrind}
n="node --conditions=ctk-source --stack-size=4000"
W=$(mkdir -p "${1:?WORK}" && cd "$1" && pwd); shift
progs=${*:-aha-mont64 crc32 cubic edn huffbench matmult-int minver nbody nettle-aes nettle-sha256 nsichneu picojpeg qrduino sglib-combined slre st statemate ud wikisort}
cd "$repo/apps/c"
list=$(echo $progs | tr ' ' ',')
[ -e "$W/rw/build.done" ] || { $n realworld/realworld.ts build --work "$W/rw" --programs "$list" embench > "$W/rw.log" 2>&1 || true; touch "$W/rw/build.done"; }
[ -e "$W/rw-ic/build.done" ] || { CTK_C_INLINE_COPY=32 $n realworld/realworld.ts build --work "$W/rw-ic" --programs "$list" embench > "$W/rw-ic.log" 2>&1 || true; touch "$W/rw-ic/build.done"; }
mkdir -p "$W/so" "$W/base/prof" "$W/ic/prof" "$W/run"
for p in $progs; do
  for v in ctkc ref ctkc-ic; do
    case $v in ctkc) w=$W/rw/embench/$p/ctkc.wasm ;; ref) w=$W/rw/embench/$p/ref.wasm ;; ctkc-ic) w=$W/rw-ic/embench/$p/ctkc.wasm ;; esac
    [ -e "$w" ] || { echo "$p $v: no module"; continue; }
    so=$W/so/$p.$v.so
    [ -e "${so%.so}.prof.so" ] || { host=$($n "$here/14-wasm-so.ts" native "$w" "$so" | tail -1); echo "$host" > "$W/host"
      python3 -I "$here/21-prof-so.py" "$w" "${so%.so}.s" "${so%.so}.prof.so" out/native > /dev/null; }
  done
done
host=$(cat "$W/host")
for p in $progs; do
  for v in ctkc ref ctkc-ic; do
    so=$W/so/$p.$v.prof.so; [ -e "$so" ] || continue
    case $v in ctkc) d=base; b=ctkc ;; ref) d=base; b=ref ;; ctkc-ic) d=ic; b=ctkc ;; esac
    echo "$p	$v	$d	$b	$so"
  done
done > "$W/jobs.tsv"
# shellcheck disable=SC2016
xargs -P "${JOBS:-8}" -d '\n' -I{} bash -c '
  IFS=$'"'"'\t'"'"' read -r p v d b so <<< "$1"
  cd "$2/run"; "$3" --tool=callgrind --callgrind-out-file="$2/$d/prof/$p.$b.cg" "$4" --dir . "$so" "$p" > /dev/null 2>&1; echo "$p $v exit $?"
  callgrind_annotate --threshold=99.5 "$2/$d/prof/$p.$b.cg" > "$2/$d/prof/$p.$b.txt" 2>/dev/null
' _ {} "$W" "$VALGRIND" "$host" < "$W/jobs.tsv"
for p in $progs; do [ -e "$W/base/prof/$p.ref.txt" ] && cp "$W/base/prof/$p.ref.txt" "$W/ic/prof/"; done
for d in base ic; do python3 -I "$here/22-prof-compare.py" "$W/$d" --top 6 --json "$W/$d/prof-compare.json" --md "$W/$d/prof-compare.md" > /dev/null; done
python3 -I - "$W" <<'EOF'
import json, sys
W = sys.argv[1]
b, ic = json.load(open(f'{W}/base/prof-compare.json')), json.load(open(f'{W}/ic/prof-compare.json'))
print('| program | ref Ir | ctk-c / ref | ctk-c inlineCopy / ref |'); print('|---|---:|---:|---:|')
for p in b:
    print(f"| {p} | {b[p]['totals']['ref']:,} | {b[p]['ctkc_over_ref']:.3f} | {ic[p]['ctkc_over_ref'] if p in ic else float('nan'):.3f} |")
EOF
