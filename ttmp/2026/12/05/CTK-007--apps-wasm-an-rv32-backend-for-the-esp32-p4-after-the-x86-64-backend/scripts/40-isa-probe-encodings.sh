#!/bin/bash
# 40-isa-probe-encodings.sh — the machine encodings of the instructions the ISA probe executes
# (apps/wasm/p4/firmware/main/isa_probe.S emits them with .insn, so the firmware's -march does not matter).
# Assembles each mnemonic with the IDF toolchain and a -march that has every probed extension, and prints
# "hex  mnemonic". binutils 2.43 knows neither Zcmt nor cm.mva01s/cm.mvsa01: the probe hand-encodes those
# (cm.mva01s s0,s1 = 0xac66, cm.mvsa01 s0,s1 = 0xac26; Zc spec 1.0, funct6 101011, funct2 11/01). Run after `source ~/esp/esp-idf-5.4.2/export.sh`.
set -euo pipefail
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
MARCH=rv32imafc_zicsr_zifencei_zba_zbb_zbs_zbc_zbkb_zicond_zca_zcb_zcmp_zfa_xesppie
cat > "$tmp/m.s" <<'ASM'
.text
.option norelax
sh1add a0, a0, a1
sh2add a0, a0, a1
sh3add a0, a0, a1
andn a0, a0, a1
orn a0, a0, a1
xnor a0, a0, a1
clz a0, a0
ctz a0, a0
cpop a0, a0
max a0, a0, a1
maxu a0, a0, a1
min a0, a0, a1
minu a0, a0, a1
sext.b a0, a0
sext.h a0, a0
zext.h a0, a0
rol a0, a0, a1
ror a0, a0, a1
rori a0, a0, 8
orc.b a0, a0
rev8 a0, a0
bclr a0, a0, a1
bclri a0, a0, 5
bext a0, a0, a1
bexti a0, a0, 5
binv a0, a0, a1
binvi a0, a0, 5
bset a0, a0, a1
bseti a0, a0, 5
clmul a0, a0, a1
clmulh a0, a0, a1
clmulr a0, a0, a1
pack a0, a0, a1
packh a0, a0, a1
brev8 a0, a0
zip a0, a0
unzip a0, a0
czero.eqz a0, a0, a1
czero.nez a0, a0, a1
c.zext.b a0
c.sext.b a0
c.zext.h a0
c.sext.h a0
c.not a0
c.mul a0, a1
c.lbu a0, 1(a0)
c.lhu a0, 2(a0)
c.lh a0, 2(a0)
c.sb a1, 3(a0)
c.sh a1, 2(a0)
cm.push {ra}, -16
cm.pop {ra}, 16
cm.push {ra, s0-s1}, -32
cm.popret {ra, s0-s1}, 32
csrr a0, 0x017
fli.s fa0, 1.0
fli.s fa0, 0.25
fli.s fa0, inf
fminm.s fa0, fa1, fa2
fmaxm.s fa0, fa1, fa2
fround.s fa0, fa1, rup
froundnx.s fa0, fa1, rdn
fleq.s a0, fa1, fa2
fltq.s a0, fa1, fa2
esp.lp.counti 0, 10
esp.lp.count 0, a1
c.unimp
ASM
riscv32-esp-elf-as -march=$MARCH "$tmp/m.s" -o "$tmp/m.o"
riscv32-esp-elf-objdump -d -M no-aliases "$tmp/m.o" | awk -F'\t' '/^ +[0-9a-f]+:/ { gsub(/ /, "", $2); printf "%-10s %s %s\n", $2, $3, $4 }'
