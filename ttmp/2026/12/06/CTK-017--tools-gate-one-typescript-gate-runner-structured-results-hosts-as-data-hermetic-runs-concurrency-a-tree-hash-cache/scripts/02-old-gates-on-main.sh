#!/usr/bin/env bash
# 02-old-gates-on-main.sh — the old gates on a tree, for parity with tools/gate (CTK-017): tools/uu/gates.sh on uu
# (through that tree's own tools/uu/sync.sh) and CTK-015's AArch64 suite (scripts/06-a64-suite.sh) on bling, the
# latter re-stated here with a copy of its own, ~/ctk-arm64/gate-parity-NAME (06 and CTK-012's 01-bling.sh write
# the shared ~/ctk-arm64/ct): sync, npm ci, spec:fetch, npm test in apps/wasm, spec:a64 plain and --checked with
# 4 jobs, tools/bench check; pinned to cores 0-3 as 01-bling.sh pins them. Logs into OUT.
#   02-old-gates-on-main.sh uu|bling TREE NAME OUT
#   TREE: a directory holding the tree (e.g. `git archive origin/main | tar -x -C TREE`)
set -uo pipefail
where=${1:?uu or bling}; tree=$(cd "${2:?TREE}" && pwd); name=${3:?NAME}; out=${4:?OUT}
mkdir -p "$out"
case $where in
  uu)
    t0=$(date +%s)
    WT=$tree bash "$tree/tools/uu/sync.sh" "gate-parity-$name" bash tools/uu/gates.sh > "$out/uu-gates.log" 2>&1
    rc=$?
    echo "uu gates.sh: exit $rc, $(( $(date +%s) - t0 )) s (log $out/uu-gates.log)"
    ssh -o BatchMode=yes manuel@uu.local "cat ~/ctk-uu/gates/gate-parity-$name/results.txt" > "$out/uu-results.txt"
    ;;
  bling)
    host=manuel@bling.local
    copy=ctk-arm64/gate-parity-$name
    run() { ssh -o BatchMode=yes "$host" "cd ~/$copy/$1 && taskset -c 0-3 $2"; }
    step() { # name dir command
      local n=$1 t=$(date +%s); shift
      if run "$@" > "$out/bling-$n.log" 2>&1; then s=ok; else s=FAIL; fi
      echo "$s $n ($(( $(date +%s) - t )) s): $(grep -E '^ℹ (pass|fail) |^v[12]: [0-9]+ passed|scripts failing|^check:|added|extracted' "$out/bling-$n.log" | tr '\n' ' ')"
    }
    t0=$(date +%s)
    rsync -a --delete --exclude node_modules --exclude .git --exclude 'apps/wasm/out' --exclude 'apps/wasm/bench/out' --exclude ttmp \
      "$tree/" "$host:$copy/"
    step npm-ci . 'npm ci --no-audit --no-fund --loglevel=error'
    step spec-fetch apps/wasm 'npm run spec:fetch'
    step npm-test apps/wasm 'npm test'
    step spec-plain apps/wasm 'npm run spec:a64 -- --jobs 4'
    step spec-checked apps/wasm 'npm run spec:a64 -- --checked --jobs 4'
    step bench-check . "node --conditions=ctk-source --stack-size=4000 tools/bench/bench.ts check --work ../gate-parity-$name-bench"
    echo "bling suite: $(( $(date +%s) - t0 )) s"
    ;;
esac
