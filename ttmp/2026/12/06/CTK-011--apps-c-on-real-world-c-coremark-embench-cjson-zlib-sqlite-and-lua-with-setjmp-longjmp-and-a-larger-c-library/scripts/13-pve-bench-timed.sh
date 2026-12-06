#!/usr/bin/env bash
# 13-pve-bench-timed.sh — one timed run of apps/wasm's benchmark suite inside the ctk-bench VM, in a synced worktree's
# apps/wasm (run it through 12-pve-bench.sh: `12-pve-bench.sh WT NAME bash ~/ctk/scripts/13-pve-bench-timed.sh OUT.json`).
# The protocol:
#   - one lock for every timed run in the VM, ~/ctk/.timing.lock (flock), held for the whole run;
#   - wait until the VM is quiet: 1-minute load average below 0.2 (the VM has one vCPU; builds and tests count);
#   - the VM's steal time (CPU time the host gave to other guests while this one wanted it) recorded before and after,
#     with the load, so a run disturbed by the host's other VMs shows in its .state.txt; the VM's vCPU is pinned to host
#     core 3 (10-pve-bench-vm.sh);
#   - engines run one at a time (run.ts), each benchmark in a fresh process.
# Extra arguments go to bench/run.ts (e.g. --engines …, --extra NAME=DIR, --simd).
set -euo pipefail
out=${1:?usage: $0 OUT.json [run.ts options…]}; shift
case $out in /*) ;; *) out=$PWD/$out ;; esac   # relative to where it was started
[ -e bench/run.ts ] || cd apps/wasm        # from the worktree's root or from apps/wasm
mkdir -p "$(dirname "$out")"
if [ -z "${CTK_TIMING_LOCK_HELD:-}" ]; then exec 9>"$HOME/ctk/.timing.lock"; flock 9; fi   # 12-pve-bench.sh holds it already
steal() { awk '/^cpu /{print $9}' /proc/stat; }   # jiffies stolen by the hypervisor, all time
state() { echo "load $(cut -d' ' -f1-3 /proc/loadavg); steal_jiffies $(steal); $(date -Is)"; }
until awk '{exit !($1 < 0.2)}' /proc/loadavg; do echo "waiting: $(state)"; sleep 30; done
s0=$(steal); t0=$(date +%s)
echo "before: $(state)" | tee "${out%.json}.state.txt"
node bench/run.ts --no-build --out "$out" "$@"
s1=$(steal); t1=$(date +%s)
echo "after: $(state)" | tee -a "${out%.json}.state.txt"
awk -v s="$((s1 - s0))" -v t="$((t1 - t0))" -v hz="$(getconf CLK_TCK)" \
  'BEGIN { printf "steal during the run: %.2f s of %d s (%.2f %%)\n", s / hz, t, 100 * s / hz / t }' | tee -a "${out%.json}.state.txt"
