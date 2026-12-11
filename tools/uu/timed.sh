#!/usr/bin/env bash
# tools/uu/timed.sh — one timed command on uu, on a CPU of an L3 group reserved for timing (README.md, "Timed runs").
# Runs on uu, in a copy of a worktree (gated's `timing` request, tools/bench/uu.sh, runs it):
#   bash tools/uu/timed.sh OUT_STEM CMD…
#   e.g. … timed.sh ~/ctk-uu/results/x node tools/bench/bench.ts run --out ~/ctk-uu/results/x.json …
#
# uu is shared with throughput work, so the protocol keeps that work away from the timed process rather than waiting
# for a quiet machine:
#   - the Ryzen 9 3950X has four L3 groups of 4 cores. The timing CPUs (CTK_UU_TIMING_CPUS, from the gate's host
#     configuration: `15 11 7`; `15` when unset) each reserve their group while they measure: CPU 15 cores 12-15 (CPUs
#     12-15, 28-31), CPU 11 cores 8-11 (CPUs 8-11, 24-27), CPU 7 cores 4-7 (CPUs 4-7, 20-23), read from sysfs (the CPUs
#     that share the CPU's L3): the rest of the time the groups are the gate's. ~/ctk-uu/env pins what is started by
#     hand to 0-7,16-23. A timed command runs pinned to one timing CPU, its SMT sibling and the other cores of its
#     group idle, so it has a core, its L2 and a 16 MB L3 to itself. Memory bandwidth and the chip's power budget stay
#     shared (CTK-042, CTK-043: a timed item in each group at once);
#   - one lock per timing CPU: the first CPU's is ~/ctk-uu/.timing.lock (every timed run's before CTK-042, so a tree's
#     older script, which knows only CPU 15 and that lock, never times on it beside this one), another's
#     ~/ctk-uu/.timing.CPU.lock. gated gives each timed item a slot, CTK_UU_TIMING_CPU (CTK-043): the run takes that
#     CPU's lock, waiting for it if a run outside gated holds it. Without CTK_UU_TIMING_CPU (by hand, or an older
#     gate) it takes the first lock that is free, and with none free it waits for the first. The locks cover a timed
#     run started outside gated, and gated's executor reads them (/proc/locks) to know a run measures;
#   - every process of this user that is not a timed one (CTK_UU_TIMING in its environment) is re-pinned, before the
#     run and every 5 s during it, to the CPUs outside the groups whose timing lock is held then (this run's
#     included): gate work that started on the group while it was the gate's moves off it, and so do jobs started
#     without the env file. gated's executor starts a new job on its CPUs less those groups;
#   - before the run, wait until the run's group (its CPU's L3 group, the timing CPUs left out: another slot of the
#     group may measure) is idle (under 3 % busy over 2 s), at most 2 minutes;
#   - OUT_STEM.state.txt records the CPU, the load, how busy the group's other CPUs were during the run (interference),
#     and the timed CPU's effective clock before and after (calib.c; acpi-cpufreq reports only P-states, and the 3950X
#     boosts per core with the chip's load and temperature: the clock is the number to look at when two runs differ).
# The command sees CTK_UU_TIMING=1, CTK_UU_CPU, CTK_UU_RESERVED (its group's CPUs) and CTK_UU_CALIB (the clock probe),
# so it can record clock and interference per round itself (tools/bench does).
set -euo pipefail
stem=${1:?usage: $0 OUT_STEM CMD…}; shift
here=$(cd "$(dirname "$0")" && pwd)
read -ra timing <<< "${CTK_UU_TIMING_CPUS:-15}"
mkdir -p "$(dirname "$stem")" "$HOME/ctk-uu/tools"

# a CPU list (0-3,16) as words (0 1 2 3 16)
words() { tr ',' '\n' <<< "$1" | awk -F- 'NF { for (c = $1; c <= ($2 == "" ? $1 : $2); c++) printf "%d ", c }'; }
# the CPUs that share CPU $1's L3
group() { words "$(cat "/sys/devices/system/cpu/cpu$1/cache/index3/shared_cpu_list")"; }
online=$(words "$(cat /sys/devices/system/cpu/online)")
groups=()
for k in "${!timing[@]}"; do groups[k]=$(group "${timing[$k]}"); done
# the online CPUs outside the given CPUs, as a list (0,1,16)
outside() { for c in $online; do case " $1 " in *" $c "*) ;; *) printf '%s,' "$c" ;; esac; done; }
all=$(outside "${groups[*]}")
[ -n "$all" ] || { echo "timed.sh: no CPU is left for other work (CTK_UU_TIMING_CPUS=${timing[*]})" >&2; exit 2; }

# the first timing CPU whose lock is free; with none free, wait for the first one's
lockfile() { if [ "$1" = 0 ]; then echo "$HOME/ctk-uu/.timing.lock"; else echo "$HOME/ctk-uu/.timing.${timing[$1]}.lock"; fi; }
# where other work goes now: outside the groups whose lock is held (/proc/locks: "N: FLOCK ADVISORY WRITE PID
# MAJ:MIN:INODE 0 EOF"; a waiter's line has "->" in the second field)
away() {
  local held="" k ino locks
  locks=" $(awk '$2 == "FLOCK" { n = split($6, f, ":"); printf "%s ", f[n] }' /proc/locks) "
  for k in "${!timing[@]}"; do
    ino=$(stat -c %i "$(lockfile "$k")" 2> /dev/null) || continue
    case "$locks" in *" $ino "*) held+="${groups[$k]} " ;; esac
  done
  local out
  out=$(outside "$held")
  echo "${out%,}"
}
cpu=""
if [ -n "${CTK_UU_TIMING_CPU:-}" ]; then
  # the slot gated gave this item (CTK-043)
  for k in "${!timing[@]}"; do [ "${timing[$k]}" = "$CTK_UU_TIMING_CPU" ] && slot=$k; done
  [ -n "${slot:-}" ] || { echo "timed.sh: CPU $CTK_UU_TIMING_CPU is not a timing CPU (${timing[*]})" >&2; exit 2; }
  exec {fd}> "$(lockfile "$slot")"
  if ! flock -n "$fd"; then
    echo "waiting for $(lockfile "$slot"): CPU $CTK_UU_TIMING_CPU is timing a run outside gated"
    flock "$fd"
  fi
  cpu=$CTK_UU_TIMING_CPU
fi
for k in "${!timing[@]}"; do
  [ -z "$cpu" ] || break
  exec {fd}> "$(lockfile "$k")"
  if flock -n "$fd"; then cpu=${timing[$k]}; break; fi
  exec {fd}>&-
done
if [ -z "$cpu" ]; then
  echo "waiting for $(lockfile 0): every timing CPU (${timing[*]}) is timing a run"
  exec {fd}> "$(lockfile 0)"
  flock "$fd"
  cpu=${timing[0]}
fi
reserved=$(group "$cpu")
reserved=${reserved% }

# busy and total jiffies of one CPU
jif() { awk -v c="cpu$1" '$1 == c { b = $2 + $3 + $4 + $7 + $8 + $9; print b, b + $5 + $6 }' /proc/stat; }
snap() { for c in $reserved; do echo "$c $(jif "$c")"; done; }
busy() { # busy % per CPU between two snapshots (files), the timed CPU left out
  join <(sort "$1") <(sort "$2") | awk -v x="$cpu" '$1 != x { db = $4 - $2; dt = $5 - $3; printf "cpu%s %.1f%% ", $1, dt ? 100 * db / dt : 0 }'
}
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"; kill $(jobs -p) 2> /dev/null || true' EXIT
# every process of this user except timed ones off the groups timed runs hold now
repin() {
  local to
  to=$(away)
  for d in /proc/[0-9]*; do
    [ -O "$d" ] || continue
    grep -qz '^CTK_UU_TIMING=' "$d/environ" 2> /dev/null && continue
    taskset -apc "$to" "${d#/proc/}" > /dev/null 2>&1 || true
  done
}
repin
for i in $(seq 1 60); do
  snap > "$tmp/a"; sleep 2; snap > "$tmp/b"
  # the timing CPUs left out: this one, and another slot of the group that may be measuring
  max=$(join <(sort "$tmp/a") <(sort "$tmp/b") | awk -v t=" ${timing[*]} " 'index(t, " " $1 " ") == 0 { dt = $5 - $3; p = dt ? 100 * ($4 - $2) / dt : 0; if (p > m) m = p } END { print m + 0 }')
  awk -v m="$max" 'BEGIN { exit !(m < 3) }' && break
  echo "waiting: CPU $cpu's group is busy ($(busy "$tmp/a" "$tmp/b"))"
  ps -eo pid,psr,stat,pcpu,comm --no-headers | awk -v r=" $reserved " 'index(r, " " $2 " ") && $3 ~ /R/' | head -5
  [ "$i" = 60 ] && echo "CPU $cpu's group stayed busy for 2 minutes: timing anyway, see the state file"
done
# the clock probe, built once (to a name of its own first: two runs may build it at once)
calib=$HOME/ctk-uu/tools/calib
if [ ! "$calib" -nt "$here/calib.c" ]; then gcc -O1 -o "$calib.$$" "$here/calib.c" && mv "$calib.$$" "$calib"; fi
mhz() { CTK_UU_TIMING=1 taskset -c "$cpu" "$calib"; }
(while :; do sleep 5; repin; done) &
m0=$(mhz)
snap > "$tmp/s0"; t0=$(date +%s)
echo "before: load $(cut -d' ' -f1-3 /proc/loadavg); cpu $cpu at $m0 MHz (its group $reserved; other work on CPUs $(away)); $(date -Is)" | tee "$stem.state.txt"
set +e
CTK_UU_TIMING=1 CTK_TIMING_LOCK_HELD=1 CTK_UU_CPU=$cpu CTK_UU_RESERVED="$reserved" CTK_UU_CALIB=$calib \
  taskset -c "$cpu" "$@"
rc=$?
set -e
snap > "$tmp/s1"; t1=$(date +%s)
{
  echo "after: load $(cut -d' ' -f1-3 /proc/loadavg); $(date -Is); $((t1 - t0)) s; exit $rc"
  echo "other CPUs of CPU $cpu's group during the run: $(busy "$tmp/s0" "$tmp/s1")"
  echo "cpu $cpu clock: $m0 MHz before, $(mhz) MHz after"
} | tee -a "$stem.state.txt"
exit $rc
