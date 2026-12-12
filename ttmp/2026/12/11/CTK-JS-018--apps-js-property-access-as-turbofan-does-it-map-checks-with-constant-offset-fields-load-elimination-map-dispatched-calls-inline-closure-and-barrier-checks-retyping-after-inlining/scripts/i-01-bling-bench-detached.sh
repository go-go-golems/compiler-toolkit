#!/usr/bin/env bash
# i-01-bling-bench-detached.sh (CTK-JS-018 integration; a copy of CTK-JS-017 scripts/10-track-c-bling-bench-detached.sh) — CTK-JS-008's scripts/01-bling-bench-detached.sh with a 16 GB heap for the bench
# process (acorn-parse's profiled compile passes node's default heap; CTK-JS-017 Track C diary step 10), and BLING_ADDR
# for when bling.local does not resolve from the laptop (ssh -o HostName, the host key still bling.local's).
# The original's header follows.
#
# 01-bling-bench-detached.sh — a timed tools/bench run on bling (the GB10, AArch64), detached: CTK-015's
# scripts/24-bling-bench-detached.sh (CTK-012's protocol) for the JS workloads. gated's timing family is uu's
# (tools/uu/timed.sh, ~/ctk-uu/results), and bling has no `timing` resource, so bling's timed run goes this way:
#   - the worktree copied to ~/ctk-arm64/NAME (rsync --delete; node_modules, .git, outputs and sources stay out);
#   - `npm ci` and `bench.ts build` on the A725 cores 0-3 (captures under node 22.23.5 from ~/ctk-arm64/_third_party);
#   - ~/ctk-arm64/.timing.lock (flock) held for the whole timed run, started only when the 1-minute load is below 1.5
#     and nobody holds ~/irwb-cuda/.gpu.lock, pinned to one Cortex-X925 (taskset -c 7);
#   - the machine state before and after in LABEL.state.txt, with node 22's Maglev build flag.
# The log is ~/ctk-arm64/results/LABEL.out, the results ~/ctk-arm64/results/LABEL.{json,md,csv,js.csv,state.txt}.
#
#   01-bling-bench-detached.sh start WORKTREE NAME LABEL [bench options…]
#   01-bling-bench-detached.sh pid LABEL                 the run's pid on bling (empty when it ended)
#   01-bling-bench-detached.sh fetch LABEL OUT_DIR       copy the results back
set -euo pipefail
B=${BLING:-manuel@bling.local}
if [ -n "${BLING_ADDR:-}" ]; then
  # an ssh first on PATH (timeout and rsync run the binary, not a shell function)
  wrap=$(mktemp -d)
  printf '#!/bin/sh\nexec /usr/bin/ssh -o HostKeyAlias=bling.local -o HostName=%s "$@"\n' "$BLING_ADDR" > "$wrap/ssh"
  chmod +x "$wrap/ssh"
  PATH=$wrap:$PATH
fi
cmd=${1:?usage: $0 start|pid|fetch …}; shift
case $cmd in
start)
  repo=$(cd "${1:?WORKTREE}" && pwd); name=${2:?NAME}; label=${3:?LABEL}; shift 3
  case $name in */* | .* | '' | scripts | results | gate-* | gated | gomod | gocache | gopath | _third_party | ct | cleanup)
    echo "$0: NAME '$name' is not a name for a copy" >&2; exit 2 ;;
  esac
  commit="$(git -C "$repo" rev-parse --short HEAD)$(git -C "$repo" diff --quiet HEAD -- apps packages tools || echo +)"
  ssh -o BatchMode=yes "$B" "mkdir -p ~/ctk-arm64/$name ~/ctk-arm64/results"
  rsync -a --delete --exclude node_modules --exclude .git --exclude 'apps/*/out' --exclude 'apps/wasm/bench/out' \
    --exclude tools/bench/out --exclude tools/gate/out --exclude 'ttmp/**/sources' "$repo/" "$B:ctk-arm64/$name/"
  script='
    set -euo pipefail
    label=$1 commit=$2; shift 2
    export CTK_THIRD_PARTY=$HOME/ctk-arm64/_third_party
    res=$HOME/ctk-arm64/results/$label
    n="node --conditions=ctk-source --stack-size=4000 --max-old-space-size=16384"
    work=$HOME/ctk-arm64/results/$label.work
    taskset -c 0-3 npm ci --no-audit --no-fund --loglevel=error > /dev/null
    taskset -c 0-3 $n tools/bench-js/bench.ts build --work "$work" "$@"
    exec 9>"$HOME/ctk-arm64/.timing.lock"
    flock 9
    node22=$CTK_THIRD_PARTY/node-v22.23.5-linux-arm64/bin/node
    state() {
      echo "load $(cut -d" " -f1-3 /proc/loadavg); governor $(cat /sys/devices/system/cpu/cpu7/cpufreq/scaling_governor 2>/dev/null || echo ?);" \
        "cpu7 $(cat /sys/devices/system/cpu/cpu7/cpufreq/scaling_cur_freq 2>/dev/null || echo ?) kHz;" \
        "gpu lock $(flock -n "$HOME/irwb-cuda/.gpu.lock" true 2>/dev/null && echo free || echo held); $(date -Is)"
    }
    until awk "{exit !(\$1 < 1.5)}" /proc/loadavg && { [ ! -e "$HOME/irwb-cuda/.gpu.lock" ] || flock -n "$HOME/irwb-cuda/.gpu.lock" true; }; do
      echo "waiting: $(state)"; sleep 30
    done
    echo "node22 $($node22 --version), v8_enable_maglev=$($node22 -p process.config.variables.v8_enable_maglev); runner node $(node --version)" | tee "$res.state.txt"
    echo "before: $(state)" | tee -a "$res.state.txt"
    rc=0
    CTK_COMMIT=$commit taskset -c 7 $n tools/bench-js/bench.ts run --no-build --work "$work" --label "$label" --out "$res.json" "$@" || rc=$?
    echo "after: $(state); exit $rc" | tee -a "$res.state.txt"
    rm -rf "$work"
    echo "== done $(date +%T) exit $rc"
  '
  q=$(printf '%q ' bash -c "$script" bling.sh "$label" "$commit" "$@")
  timeout 30 ssh -o BatchMode=yes "$B" "cd ~/ctk-arm64/$name && setsid nohup $q > ~/ctk-arm64/results/$label.out 2>&1 < /dev/null & echo \$! > ~/ctk-arm64/results/$label.pid" || true
  ssh -o BatchMode=yes "$B" "cat ~/ctk-arm64/results/$label.pid"
  ;;
pid)
  label=${1:?LABEL}
  ssh -o BatchMode=yes "$B" "p=\$(cat ~/ctk-arm64/results/$label.pid 2>/dev/null); [ -n \"\$p\" ] && kill -0 \$p 2>/dev/null && echo \$p || true"
  ;;
fetch)
  label=${1:?LABEL}; out=${2:?OUT_DIR}
  mkdir -p "$out"
  rsync -a "$B:ctk-arm64/results/$label."{json,md,csv,js.csv,state.txt,out} "$out/" || true
  ls "$out"/"$label".*
  ;;
*) echo "$0: start, pid or fetch" >&2; exit 2 ;;
esac
