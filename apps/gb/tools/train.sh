#!/usr/bin/env bash
# train.sh GAME [FRAMES] [SEEDS] — the training runs the compiler's discovery starts from: the profiling build of the
# host emulator plays GAME (games.json) with seeded random input and writes what executed to
# build/games/GAME/prof/monkeySEED.txt. Existing profiles are kept. Defaults: 20,000 frames, seeds 1-6.
set -euo pipefail
cd "$(dirname "$0")/.."
game=$1 frames=${2:-20000} seeds=${3:-"1 2 3 4 5 6"}
rom=$(node --conditions=ctk-source tools/roms.ts "$game")   # $GB_ROMS, $CTK_THIRD_PARTY/gb-roms, …: tools/roms.ts
start=$(node -p "require('./games.json')['$game'].start")
out=build/games/$game/prof
mkdir -p "$out"
make -s build/host/gbrv-host-profile
for s in $seeds; do
  [[ -f $out/monkey$s.txt ]] && continue
  ./build/host/gbrv-host-profile "$rom" --frames "$frames" --keys "$start" --monkey "$s:500" --hash-every 0 \
    --profile "$out/monkey$s.txt" > /dev/null
done
echo "$game: $(ls "$out"/*.txt | wc -l) profiles in $out"
