#!/usr/bin/env bash
# fw-build.sh [GAMES] — build the ESP32-P4 firmware with ESP-IDF v5.4.2 into build/fw.
#   GAMES: a ;-separated list of games.json keys (default "metroid2;sml;sml2"), embedded from the ROM directory
#   (tools/roms.ts: $GB_ROMS, $CTK_THIRD_PARTY/gb-roms, …); without one the firmware embeds no games.
set -euo pipefail
cd "$(dirname "$0")/.."
root=$PWD games=${1:-"metroid2;sml;sml2"}
roms=$(node --conditions=ctk-source tools/roms.ts dir 2>/dev/null || true)
source ~/esp/esp-idf-5.4.2/export.sh > /dev/null 2>&1
idf.py -C firmware -B "$root/build/fw" -D SDKCONFIG="$root/build/fw/sdkconfig" -D "GBRV_GAMES=$games" -D "GBRV_ROMS=$roms" build
ls -la build/fw/gbrv-p4.bin
sha256sum build/fw/gbrv-p4.bin build/fw/partition_table/partition-table.bin
