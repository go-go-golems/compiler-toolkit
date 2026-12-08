#!/usr/bin/env bash
# 03-host-hashes.sh OUTDIR — what the host emulator computes, for comparing two builds (GBRV-012 Step 8, the
# clean-up): per game the frame hashes (with cycle count, PC, bank) and sound hashes of a seeded run with the default
# renderer, and for one game each: the reference renderer, the reference machine (--step), the firmware's sound split
# with its check. Timing fields are dropped. Run from the repository root after `make host`; needs roms/.
set -euo pipefail
out=$1; mkdir -p "$out"
host=build/host/gbrv-host
start() { node -e "console.log(require('./games.json')['$1'].start)"; }
rom() { node -e "console.log('roms/' + require('./games.json')['$1'].rom)"; }
strip() { grep -v '"stats"' | sed 's/"rom":"[^"]*",//'; }
for g in sml metroid2 sml2; do
  $host "$(rom $g)" --frames 3000 --keys "$(start $g)" --monkey 77:500 --hash-every 50 --sound-hash | strip > "$out/$g.txt"
done
$host "$(rom sml)" --frames 1000 --keys "$(start sml)" --monkey 77:500 --hash-every 50 --renderer ref | strip > "$out/sml-ref.txt"
$host "$(rom metroid2)" --frames 600 --keys "$(start metroid2)" --monkey 77:500 --hash-every 50 --step | strip > "$out/metroid2-step.txt"
$host "$(rom sml2)" --frames 1500 --keys "$(start sml2)" --monkey 77:500 --hash-every 50 --sound-hash --sound-split 127 \
  --sound-split-check | strip > "$out/sml2-split.txt"
wc -l "$out"/*.txt
