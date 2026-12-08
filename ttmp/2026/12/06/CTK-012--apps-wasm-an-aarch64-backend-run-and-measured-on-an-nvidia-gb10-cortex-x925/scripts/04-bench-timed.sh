#!/usr/bin/env bash
# 04-bench-timed.sh — one timed run of the benchmark suite on bling, in apps/wasm (run through 01-bling.sh with
# CORES=7, or by hand there). The protocol:
#   - our own lock, ~/ctk-arm64/.timing.lock (flock), held for the whole run;
#   - wait until the 1-minute load average is below 1.5 and nobody holds ~/irwb-cuda/.gpu.lock (other people's GPU runs);
#   - pinned to one Cortex-X925 core (taskset -c 7; every engine's process inherits it), one engine at a time;
#   - the machine state (load, governor and frequency of cpu7) recorded before and after, beside the results file.
# Engines: native (clang -O2, -ffp-contract=off on arm64), native-novec, wazero-compiler, gcc (-O2, built by
# 03-bench-checksums.sh into bench/out/gcc), ours, ours-checked; with SIMD=1 also the +simd columns.
#   CORES=7 scripts/01-bling.sh bash ~/ctk-arm64/scripts/04-bench-timed.sh OUT.json [extra run.ts options…]
set -euo pipefail
out=${1:?usage: $0 OUT.json [options]}; shift
exec 9>"$HOME/ctk-arm64/.timing.lock"
flock 9
state() {
  echo "load $(cut -d' ' -f1-3 /proc/loadavg); governor $(cat /sys/devices/system/cpu/cpu7/cpufreq/scaling_governor 2>/dev/null || echo ?);" \
    "cpu7 $(cat /sys/devices/system/cpu/cpu7/cpufreq/scaling_cur_freq 2>/dev/null || echo ?) kHz;" \
    "gpu lock $(flock -n "$HOME/irwb-cuda/.gpu.lock" true 2>/dev/null && echo free || echo held); $(date -Is)"
}
until awk '{exit !($1 < 1.5)}' /proc/loadavg && { [ ! -e "$HOME/irwb-cuda/.gpu.lock" ] || flock -n "$HOME/irwb-cuda/.gpu.lock" true; }; do
  echo "waiting: $(state)"; sleep 30
done
echo "before: $(state)" | tee "${out%.json}.state.txt"
engines=native,native-novec,wazero-compiler
simd=()
[ -n "${SIMD:-}" ] && { engines=$engines,wazero-compiler+simd; simd=(--simd); }
taskset -c 7 node bench/run.ts --no-build --engines "$engines" "${simd[@]}" \
  --extra gcc=bench/out/gcc --extra ours=bench/out/ours --extra ours-checked=bench/out/ours-checked --out "$out" "$@"
echo "after: $(state)" | tee -a "${out%.json}.state.txt"
