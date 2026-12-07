#!/usr/bin/env bash
# 18-uu-csmith-detached.sh — CTK-011's Csmith campaign (scripts/40-csmith.ts) on a worktree, detached on uu (CTK-015
# phase 4a). Copies the worktree to ~/ctk-uu/NAME (as 16-uu-bench-detached.sh does), installs its node_modules, then
# runs PARTS batches of 40-csmith.ts at once under `setsid nohup`, each 4 jobs (the script's maximum) on its own seed
# range and work directory ~/ctk-uu/results/LABEL-pN/ (verdicts.jsonl, summary-*.json, the findings' seed-S/).
# Native only (x86-64, against gcc), as the user decided on 2026-12-07 ("native only by default"); ENGINES and
# RV32_EVERY in the environment add the interpreter (ENGINES=interp,native) or the RV32 emulator (RV32_EVERY=10).
# Log: ~/ctk-uu/results/LABEL.out; the pid file holds the process group's leader.
#
#   18-uu-csmith-detached.sh start WORKTREE NAME LABEL FIRST_SEED COUNT_PER_PART [PARTS=2]
#   18-uu-csmith-detached.sh pid LABEL              the campaign's pid on uu (empty when it ended)
#   18-uu-csmith-detached.sh summary LABEL          every part's summary line and findings so far
set -euo pipefail
UU=${UU:-manuel@uu.local}
cmd=${1:?usage: $0 start|pid|summary …}; shift
case $cmd in
start)
  repo=$(cd "${1:?WORKTREE}" && pwd); name=${2:?NAME}; label=${3:?LABEL}; first=${4:?FIRST_SEED}; count=${5:?COUNT}; parts=${6:-2}
  case $name in */* | .* | '' | scripts | tools | bin | opt | env | _third_party | results | gates | gate-* | gomod | gocache | gopath)
    echo "$0: NAME '$name' is not a name for a copy" >&2; exit 2 ;;
  esac
  ssh -o BatchMode=yes "$UU" "mkdir -p ~/ctk-uu/$name ~/ctk-uu/results"
  rsync -a --delete --exclude node_modules --exclude .git --exclude 'apps/*/out' --exclude 'apps/wasm/bench/out' \
    --exclude tools/bench/out --exclude tools/gate/out --exclude 'ttmp/**/sources' "$repo/" "$UU:ctk-uu/$name/"
  script='
    set -uo pipefail
    label=$1 first=$2 count=$3 parts=$4 engines=$5 rv32every=$6
    npm ci --no-audit --no-fund --loglevel=error > /dev/null || exit 1
    cs=$(echo ttmp/2026/12/*/CTK-011--*/scripts/40-csmith.ts)
    pids=()
    for ((p = 0; p < parts; p++)); do
      s=$((first + p * count))
      node --conditions=ctk-source --stack-size=4000 "$cs" --start $s --count $count --jobs 4 --engines "$engines" --rv32-every "$rv32every" \
        --work "$HOME/ctk-uu/results/$label-p$p" > "$HOME/ctk-uu/results/$label-p$p.log" 2>&1 &
      pids+=($!)
    done
    for p in "${pids[@]}"; do wait $p; echo "== part pid $p exit $?"; done
    echo "== done $(date +%T)"
  '
  q=$(printf '%q ' bash -c "$script" csmith "$label" "$first" "$count" "$parts" "${ENGINES:-native}" "${RV32_EVERY:-0}")
  # the ssh session may stay open after the start (the job keeps it, though its output is redirected):
  # it is cut after 30 s, and the pid read separately
  timeout 30 ssh -o BatchMode=yes "$UU" ". ~/ctk-uu/env; cd ~/ctk-uu/$name && setsid nohup $q > ~/ctk-uu/results/$label.out 2>&1 < /dev/null & echo \$! > ~/ctk-uu/results/$label.pid" || true
  ssh -o BatchMode=yes "$UU" "cat ~/ctk-uu/results/$label.pid"
  ;;
pid)
  label=${1:?LABEL}
  ssh -o BatchMode=yes "$UU" "p=\$(cat ~/ctk-uu/results/$label.pid 2>/dev/null); [ -n \"\$p\" ] && kill -0 \$p 2>/dev/null && echo \$p || true"
  ;;
summary)
  label=${1:?LABEL}
  ssh -o BatchMode=yes "$UU" "cat ~/ctk-uu/results/$label.out; for f in ~/ctk-uu/results/$label-p*.log; do echo \"-- \$f\"; grep -E 'csmith:|seed [0-9]+:|/[0-9]+ \\(' \$f | tail -12; done"
  ;;
*) echo "$0: start, pid or summary" >&2; exit 2 ;;
esac
