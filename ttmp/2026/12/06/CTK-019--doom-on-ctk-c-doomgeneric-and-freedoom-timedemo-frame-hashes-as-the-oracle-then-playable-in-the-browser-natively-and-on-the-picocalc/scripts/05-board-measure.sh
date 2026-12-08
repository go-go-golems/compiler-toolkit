#!/usr/bin/env bash
# 05-board-measure.sh — timedemo measurements of Doom on the PicoCalc (CTK-019 D5), one line per configuration:
#   05-board-measure.sh CONFIG…     CONFIG: IMAGE:MODE[:HZ] (IMAGE doom, doom-noopt, or gcc for the gcc reference;
#                                   MODE off, on, async; HZ the panel's SPI clock, default the firmware's 60 MHz)
# e.g. 05-board-measure.sh doom-noopt:off doom-noopt:on gcc:off gcc:on doom:async doom:on:80000000
# Hold the board lease (gb-riscv32 tools/board-lock.sh acquire <role>) and flash the Doom firmware first. Each line
# goes to stdout and to apps/c/out/doom/logs/measure.log; the counter's 5-second lines go to stderr.
set -euo pipefail
repo=$(cd "$(dirname "$0")/../../../../../.." && pwd)
log=$repo/apps/c/out/doom/logs/measure.log
mkdir -p "$(dirname "$log")"
for c in "$@"; do
  IFS=: read -r image mode hz <<< "$c"
  args=()
  case $mode in off) args+=(--no-lcd) ;; async) args+=(--async) ;; on) ;; *) echo "bad mode in $c" >&2; exit 2 ;; esac
  [[ -n ${hz:-} ]] && args+=(--lcd-hz "$hz")
  if [[ $image == gcc ]]; then cmd=(gcc-timedemo); else cmd=(timedemo --image "$image"); fi
  line=$(cd "$repo" && node --conditions=ctk-source --stack-size=4000 apps/c/realworld/doom/p4.ts "${cmd[@]}" \
    --iwad freedoom2.wad --demo demo1 "${args[@]}" | tail -1)
  echo "$(date +%T) $c: $line" | tee -a "$log"
done
