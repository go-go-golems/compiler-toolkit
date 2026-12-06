#!/usr/bin/env bash
# 60-uu-corpus-gates.sh — the corpus gates of a compiler-toolkit worktree, run on uu in its synced copy
# (~/ctk-uu/NAME): c-testsuite on interp, native and rv32emu, GCC's torture tests on interp and native (CTK-008's
# scripts 12 and 13, 4 jobs each: 8 at once), then the benchmark checksums against clang (CTK-008's 03). 17-uu.sh
# leaves ttmp/ out of the copy, so CTK-008's scripts directory is synced into it here (the scripts import apps/ by
# relative paths). Run 18-uu-gates.sh NAME first: it makes node_modules. The corpora are read from
# ~/ctk-uu/_third_party (SYNC_THIRD_PARTY=1 with 17-uu.sh puts them there). Logs and JSON in ~/ctk-uu/gates/NAME/.
#   60-uu-corpus-gates.sh WORKTREE NAME          (the baseline: c-testsuite 216/217/217, torture 1455/1455)
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
UU=${UU:-manuel@uu.local}
wt=${1:?usage: $0 WORKTREE NAME}; name=${2:?NAME}
c8=$(cd "$wt" && ls -d ttmp/2026/12/05/CTK-008--*)
"$here/17-uu.sh" "$wt" "$name" true
ssh -o BatchMode=yes "$UU" "mkdir -p ~/ctk-uu/$name/$c8/scripts ~/ctk-uu/gates/$name"
rsync -a --delete "$wt/$c8/scripts/" "$UU:ctk-uu/$name/$c8/scripts/"
NO_SYNC=1 "$here/17-uu.sh" "$wt" "$name" bash -c '
  set -u
  export CTK_NO_TIMING_WAIT=1 # timed runs on uu are pinned to their own CPUs (19-uu-timed.sh)
  s=$1; out=$HOME/ctk-uu/gates/$2; tp=$HOME/ctk-uu/_third_party
  n="node --conditions=ctk-source --stack-size=4000"
  $n $s/12-c-testsuite.ts --engines interp,native,rv32emu --jobs 4 --dir $tp/c-testsuite/tests/single-exec \
    --work /tmp/ctk-$2-ctest --out $out/c-testsuite.json > $out/c-testsuite.log 2>&1 &
  a=$!
  $n $s/13-gcc-torture.ts --engines interp,native --jobs 4 --dir $tp/gcc-torture/gcc/testsuite/gcc.c-torture/execute \
    --work /tmp/ctk-$2-torture --out $out/torture.json > $out/torture.log 2>&1 &
  b=$!
  wait $a; wait $b
  $n $s/03-bench-checksums.ts > $out/checksums.log 2>&1 || true
  echo "== c-testsuite"; grep -E -i "^(interp|native|rv32emu)|pass" $out/c-testsuite.log | head -12
  echo "== torture"; grep -E -i "^(interp|native)|pass" $out/torture.log | head -12
  echo "== checksums"; tail -3 $out/checksums.log
' _ "$c8/scripts" "$name"
