#!/usr/bin/env bash
# CTK-007 R3: build (and optionally app-flash) the p4wasm firmware at the P4 sizes, with at most 4 build jobs.
# Run from the repository root.
#   scripts/72-r3-firmware.sh native|engines [--flash]
# native:  the native benchmarks (bench.c) + the RV32 runtime (wasmrt.c), firmware/build
# engines: WAMR (AOT, interpreter), wasm3 + the RV32 runtime, no native benchmarks, firmware/build-engines; runs
#          `p4.ts wasm-build` first (the modules at the P4 sizes, embedded by the firmware)
# idf.py build runs ninja with its default parallelism (cores + 2), so the build is configured with
# `idf.py reconfigure` and built with `ninja -j4`. Flashing needs the board lease
# (/home/manuel/code/wesen/2026-12-04--gb-riscv32/tools/board-lock.sh acquire rv32-board); app-flash only, never --force.
set -euo pipefail
which=${1:?native|engines}
FW=apps/wasm/p4/firmware
PORT=/dev/serial/by-id/usb-1a86_USB_Single_Serial_5B61091051-if00
until [ ! -e ~/.cache/ctk-timing.active ] && ! pgrep -f '^(node [^ ]*bench/run\.ts|[^ ]*/bench-(native|wazero)( |$))' >/dev/null; do
  echo "timing session active; waiting" >&2; sleep 15
done
node --conditions=ctk-source apps/wasm/p4/host/p4.ts sizes --check
case "$which" in
  native)
    args=(-C "$FW" -B "$FW/build") ;;
  engines)
    nice -n 10 node --conditions=ctk-source apps/wasm/p4/host/p4.ts wasm-build >/dev/null
    args=(-C "$FW" -B "$FW/build-engines" -D P4_ENGINES=ON -D P4_NATIVE_BENCH=OFF -D "SDKCONFIG=$PWD/$FW/build-engines/sdkconfig"
          -D "SDKCONFIG_DEFAULTS=sdkconfig.defaults;sdkconfig.engines") ;;
  *) echo "native|engines" >&2; exit 2 ;;
esac
source ~/esp/esp-idf-5.4.2/export.sh >/dev/null
idf.py "${args[@]}" reconfigure >/dev/null
nice -n 10 ninja -C "${args[3]}" -j4 all
if [ "${2:-}" = --flash ]; then idf.py "${args[@]}" -p "$PORT" app-flash; fi   # never --force
