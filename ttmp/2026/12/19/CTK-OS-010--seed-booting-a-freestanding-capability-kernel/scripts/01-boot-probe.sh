#!/bin/sh
# Exercise the loader and the QEMU exit device before bringing in C.
set -eu
mkdir -p os/seed/dist
as --32 -o os/seed/dist/probe.o - <<'ASM'
.section .text
.balign 4
.long 0x1badb002,0,-0x1badb002
.global _start
_start:
  cmpl $0x2badb002,%eax
  jne fail
  xorl %eax,%eax
  outl %eax,$0xf4
fail: hlt
ASM
ld -m elf_i386 -Ttext 0x100000 -o os/seed/dist/probe.elf os/seed/dist/probe.o
grub-file --is-x86-multiboot os/seed/dist/probe.elf
rc=0
timeout 10s qemu-system-x86_64 -display none -no-reboot -nic none -monitor none -device isa-debug-exit,iobase=0xf4,iosize=4 -kernel os/seed/dist/probe.elf || rc=$?
echo "QEMU probe exit $rc"
test "$rc" = 1
