#!/usr/bin/env bash
# tools/uu/timed.sh — one timed command on uu, on the L3 group reserved for timing (README.md, "Timed runs"). Runs on
# uu, in a copy of a worktree (tools/bench/uu.sh makes one and calls it):
#   bash tools/uu/timed.sh OUT_STEM CMD…
#   e.g. … timed.sh ~/ctk-uu/results/x node tools/bench/bench.ts run --out ~/ctk-uu/results/x.json …
#
# uu is shared with throughput work, so the protocol keeps that work away from the timed process rather than waiting
# for a quiet machine:
#   - the Ryzen 9 3950X has four L3 groups of 4 cores; the last one (cores 12-15: CPUs 12-15 and 28-31) is reserved.
#     ~/ctk-uu/env pins everything started through it to CPUs 0-11,16-27; the timed command runs pinned to one CPU of
#     the reserved group (TIMING_CPU, default 15), its SMT sibling and the other 3 cores idle, so it has a core, its L2
#     and a 16 MB L3 to itself. Memory bandwidth and the chip's power budget stay shared;
#   - every process of this user that is not a timed one (CTK_UU_TIMING in its environment) is re-pinned to the
#     throughput CPUs before the run and every 5 s during it, so jobs started without the env file move away too;
#   - one lock for every timed run, ~/ctk-uu/.timing.lock (flock), held for the whole run (the same lock as CTK-011's
#     scripts/19-uu-timed.sh, so the two never time at once). Timed runs go through gated (tools/bench/uu.sh submits a
#     `timing` request, CTK-029 phase 5), whose `timing` resource already serializes them and keeps the rest of uu to
#     quietCores; the lock stays as the guard against a timed run started outside gated, and says when one holds it;
#   - before the run, wait until the reserved CPUs are idle (under 3 % busy over 2 s), at most 2 minutes;
#   - OUT_STEM.state.txt records the load, how busy the other reserved CPUs were during the run (interference), and
#     the timed CPU's effective clock before and after (calib.c; acpi-cpufreq reports only P-states, and the 3950X
#     boosts per core with the chip's load and temperature: the clock is the number to look at when two runs differ).
# The command sees CTK_UU_TIMING=1, CTK_UU_CPU, CTK_UU_RESERVED (the other reserved CPUs) and CTK_UU_CALIB (the clock
# probe), so it can record clock and interference per round itself (tools/bench does).
set -euo pipefail
stem=${1:?usage: $0 OUT_STEM CMD…}; shift
here=$(cd "$(dirname "$0")" && pwd)
cpu=${TIMING_CPU:-15}
reserved="12 13 14 15 28 29 30 31"
mkdir -p "$(dirname "$stem")" "$HOME/ctk-uu/tools"
exec 9> "$HOME/ctk-uu/.timing.lock"
if ! flock -n 9; then
  echo "waiting for ~/ctk-uu/.timing.lock: a timed run outside gated holds it"
  flock 9
fi
# busy and total jiffies of one CPU
jif() { awk -v c="cpu$1" '$1 == c { b = $2 + $3 + $4 + $7 + $8 + $9; print b, b + $5 + $6 }' /proc/stat; }
snap() { for c in $reserved; do echo "$c $(jif "$c")"; done; }
busy() { # busy % per CPU between two snapshots (files), the timed CPU left out
  join <(sort "$1") <(sort "$2") | awk -v x="$cpu" '$1 != x { db = $4 - $2; dt = $5 - $3; printf "cpu%s %.1f%% ", $1, dt ? 100 * db / dt : 0 }'
}
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"; kill $(jobs -p) 2> /dev/null || true' EXIT
# every process of this user except timed ones onto the throughput CPUs
repin() {
  for d in /proc/[0-9]*; do
    [ -O "$d" ] || continue
    grep -qz '^CTK_UU_TIMING=' "$d/environ" 2> /dev/null && continue
    taskset -apc 0-11,16-27 "${d#/proc/}" > /dev/null 2>&1 || true
  done
}
repin
for i in $(seq 1 60); do
  snap > "$tmp/a"; sleep 2; snap > "$tmp/b"
  max=$(join <(sort "$tmp/a") <(sort "$tmp/b") | awk '{ dt = $5 - $3; p = dt ? 100 * ($4 - $2) / dt : 0; if (p > m) m = p } END { print m + 0 }')
  awk -v m="$max" 'BEGIN { exit !(m < 3) }' && break
  echo "waiting: the reserved CPUs are busy ($(busy "$tmp/a" "$tmp/b"))"
  ps -eo pid,psr,stat,pcpu,comm --no-headers | awk -v r=" $reserved " 'index(r, " " $2 " ") && $3 ~ /R/' | head -5
  [ "$i" = 60 ] && echo "the reserved CPUs stayed busy for 2 minutes: timing anyway, see the state file"
done
calib=$HOME/ctk-uu/tools/calib
[ "$calib" -nt "$here/calib.c" ] || gcc -O1 -o "$calib" "$here/calib.c"
mhz() { CTK_UU_TIMING=1 taskset -c "$cpu" "$calib"; }
(while :; do sleep 5; repin; done) &
m0=$(mhz)
snap > "$tmp/s0"; t0=$(date +%s)
echo "before: load $(cut -d' ' -f1-3 /proc/loadavg); cpu $cpu at $m0 MHz; $(date -Is)" | tee "$stem.state.txt"
set +e
CTK_UU_TIMING=1 CTK_TIMING_LOCK_HELD=1 CTK_UU_CPU=$cpu CTK_UU_RESERVED="$reserved" CTK_UU_CALIB=$calib \
  taskset -c "$cpu" "$@"
rc=$?
set -e
snap > "$tmp/s1"; t1=$(date +%s)
{
  echo "after: load $(cut -d' ' -f1-3 /proc/loadavg); $(date -Is); $((t1 - t0)) s; exit $rc"
  echo "other reserved CPUs during the run: $(busy "$tmp/s0" "$tmp/s1")"
  echo "cpu $cpu clock: $m0 MHz before, $(mhz) MHz after"
} | tee -a "$stem.state.txt"
exit $rc
