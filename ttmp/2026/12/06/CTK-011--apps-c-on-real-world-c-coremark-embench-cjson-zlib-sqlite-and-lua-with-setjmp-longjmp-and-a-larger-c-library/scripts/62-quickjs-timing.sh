#!/usr/bin/env bash
# 62-quickjs-timing.sh — the uu side of 61-quickjs-timing.sh, run in the synced worktree (~/ctk-uu/quickjs-timing) as
# `bash ttmp/2026/12/06/CTK-011--*/scripts/62-quickjs-timing.sh`.
#   62-quickjs-timing.sh build              the four builds into ~/ctk-uu/quickjs-timing-builds/ (untimed)
#   62-quickjs-timing.sh run OUTDIR REPS    the timed runs (under 19-uu-timed.sh): OUTDIR/<build>-<rep>.out, wall.tsv
# Two workloads: QuickJS's tests/microbench.js, which calibrates itself (its wall time hardly depends on the build;
# its per-test times are the measure), and a fixed one with a meaningful wall time: the toolkit's four test files,
# type-stripped and bundled into plain scripts by packages/toolkit/scripts/quickjs-check.mjs (our code), checks off.
# QuickJS is the pinned release (realworld/quickjs/manifest.json: url and sha256), which the user allows to be built
# and run natively ("you can build and run it, it's vetted source"); the native builds run in fresh copies, never in
# the repository.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
repo=$PWD
tp=${CTK_THIRD_PARTY:?}
B=$HOME/ctk-uu/quickjs-timing-builds
node="node --conditions=ctk-source --stack-size=4000"
case "${1:?build|run}" in
build)
  npm ci --no-audit --no-fund --loglevel=error > /dev/null
  (cd apps/c && $node realworld/realworld.ts fetch quickjs)
  src=$(ls -d "$tp"/quickjs-2026-06-04/quickjs-2026-06-04)
  rm -rf "$B"; mkdir -p "$B"
  for cc in gcc clang; do
    cp -r "$src" "$B/native-$cc"
    if [ $cc = gcc ]; then make -C "$B/native-$cc" -j8 qjs > "$B/native-$cc.log" 2>&1
    else make -C "$B/native-$cc" -j8 CONFIG_CLANG=y CC=clang-18 HOST_CC=clang-18 qjs > "$B/native-$cc.log" 2>&1; fi
  done
  (cd apps/c && $node realworld/realworld.ts build --work "$B/rw" quickjs)
  # the toolkit's bundles (quickjs-check.mjs runs QJS on each; `true` prints nothing, so it reports failures: ignored)
  mkdir -p "$B/tk"; (cd packages/toolkit && OUT="$B/tk" QJS=true node scripts/quickjs-check.mjs > /dev/null 2>&1 || true)
  ls "$B"/tk/*.qjs.js > /dev/null
  for w in ctkc ref; do
    $node "$here/63-quickjs-timing.ts" so "$B/rw/quickjs/qjs/$w.wasm" "$B/$w.so"
  done
  { gcc --version | head -1; clang-18 --version | head -1; git -C "$repo" rev-parse --short HEAD 2>/dev/null || echo "commit: n/a (rsync copy)"; } > "$B/versions.txt"
  ls -l "$B"/native-*/qjs "$B"/*.so "$B"/rw/quickjs/qjs/*.wasm
  ;;
run)
  out=${2:?OUTDIR}; reps=${3:?REPS}
  mkdir -p "$out"; : > "$out/wall.tsv"
  src=$(ls -d "$tp"/quickjs-2026-06-04/quickjs-2026-06-04)
  host=$(cd apps/c && $node -e "import('./src/native.ts').then(m => console.log(m.buildWasiHost()))")
  for rep in $(seq 1 "$reps"); do
    for b in gcc clang ref ctkc; do
      d=$(mktemp -d); cp -r "$src/tests" "$d/"
      case $b in
      gcc | clang) cmd=("$B/native-$b/qjs" --std tests/microbench.js) ;;
      *) cmd=("$host" --dir "$d" "$B/$b.so" qjs --std tests/microbench.js) ;;
      esac
      t0=$(date +%s%N)
      set +e; (cd "$d" && "${cmd[@]}") > "$out/$b-$rep.out" 2>&1; rc=$?; set -e
      t1=$(date +%s%N)
      printf '%s\t%s\t%s\t%s\t%s\n' "$b" "$rep" microbench "$(( (t1 - t0) / 1000000 ))" "$rc" | tee -a "$out/wall.tsv"
      rm -rf "$d"
      # the toolkit's bundles, checks off: the four files one after the other, one wall time
      d=$(mktemp -d); cp "$B"/tk/{blocks,examples,more,types}.qjs.js "$d/"
      rc=0; t0=$(date +%s%N)
      for f in blocks examples more types; do
        case $b in
        gcc | clang) c=("$B/native-$b/qjs" "$f.qjs.js") ;;
        *) c=("$host" --dir "$d" "$B/$b.so" qjs "$f.qjs.js") ;;
        esac
        set +e; (cd "$d" && "${c[@]}") >> "$out/$b-$rep.toolkit" 2>&1 || rc=$?; set -e
      done
      t1=$(date +%s%N)
      printf '%s\t%s\t%s\t%s\t%s\n' "$b" "$rep" toolkit "$(( (t1 - t0) / 1000000 ))" "$rc" | tee -a "$out/wall.tsv"
      rm -rf "$d"
    done
  done
  cp "$B/versions.txt" "$out/"
  ;;
esac
