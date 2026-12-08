#!/usr/bin/env bash
# CTK-007 R0: the engines firmware (WAMR AOT + fast interpreter, wasm3) — modules, build, and optionally app-flash
# (diary 04, Steps 4-6). Run from the repository root. Flashing needs the board lease:
#   /home/manuel/code/wesen/2026-12-04--gb-riscv32/tools/board-lock.sh acquire p4-wasm
#   ttmp/.../scripts/43-engines-firmware.sh [--flash]
set -euo pipefail
FW=apps/wasm/p4/firmware
PORT=/dev/serial/by-id/usb-1a86_USB_Single_Serial_5B61091051-if00
until [ ! -e ~/.cache/ctk-timing.active ] && ! pgrep -f 'bench/[r]un.ts|bench-[n]ative|bench-[w]azero' >/dev/null; do
  echo "timing session active; waiting" >&2; sleep 15
done
node apps/wasm/p4/host/p4.ts wasm-build
source ~/esp/esp-idf-5.4.2/export.sh >/dev/null
args=(-C "$FW" -B "$FW/build-engines" -D P4_ENGINES=ON -D P4_NATIVE_BENCH=OFF -D "SDKCONFIG=$PWD/$FW/build-engines/sdkconfig"
      -D "SDKCONFIG_DEFAULTS=sdkconfig.defaults;sdkconfig.engines")
nice -n 10 idf.py "${args[@]}" build
if [ "${1:-}" = --flash ]; then idf.py "${args[@]}" -p "$PORT" app-flash; fi   # never --force
# then: node apps/wasm/p4/host/p4.ts engines --engine wamr-aot --runs 5 --warmup 1
#       node apps/wasm/p4/host/p4.ts engines --engine wasm3 --runs 1 --warmup 0     (and wamr-interp)
#       node apps/wasm/p4/host/p4.ts engines-report
