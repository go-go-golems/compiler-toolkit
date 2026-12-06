#!/bin/bash
# 41-isa-probe-verify.sh — check that every .insn in apps/wasm/p4/firmware/main/isa_probe.S is the instruction its probe
# is named after: assemble the file with a -march that has every probed extension, disassemble, and print each probe's
# instructions. (binutils 2.43 has no Zcmt and no cm.mva01s/cm.mvsa01: those show as raw halfwords.)
# Run after `source ~/esp/esp-idf-5.4.2/export.sh`.
set -euo pipefail
root=$(git -C "$(dirname "$0")" rev-parse --show-toplevel)
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
MARCH=rv32imafc_zicsr_zifencei_zba_zbb_zbs_zbc_zbkb_zicond_zca_zcb_zcmp_zfa_zfhmin_xesppie
riscv32-esp-elf-gcc -march=$MARCH -mabi=ilp32f -c "$root/apps/wasm/p4/firmware/main/isa_probe.S" -o "$tmp/p.o"
riscv32-esp-elf-objdump -d -M no-aliases "$tmp/p.o" | awk '/^[0-9a-f]+ <(probe_|isa_)/ { name=$2 } /^ +[0-9a-f]+:/ { sub(/^ +/, ""); print name "\t" $0 }' | grep -v -E '\t[0-9a-f]+:\s+[0-9a-f]+\s+(c\.)?jalr\s+zero,0\(ra\)|ret$'
