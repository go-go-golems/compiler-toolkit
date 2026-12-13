#!/bin/bash
set -euo pipefail
data=$1
ticket=$(dirname "$0")
out=$(mktemp -d)
trap 'rm -rf "$out"' EXIT
mkdir -p "$out"/root/{dev,sys,proc}
kernel=$data/vmlinuz
echo "ef9494908532987be2e4089ea53cc3ab754e2f42fd2f079a7f265a7df551e128  $kernel" | sha256sum -c -
echo "6781f95439bbf52a2e888f9f182cea4d093950fb24442faac53b3dc52dbf5f5d  $data/vmlinux" | sha256sum -c -
bpftool btf dump file "$data/vmlinux" format c > "$out/vmlinux.h"
policy=(node --conditions=ctk-source apps/scx/src/cli.ts apps/scx/examples/weighted.js)
"${policy[@]}" --mid
"${policy[@]}" --weights 33,100,305
"${policy[@]}" --headers "$out" -o "$out/root/policy.bpf.o"
llvm-objdump -hdr "$out/root/policy.bpf.o"
cc -O2 -static -pthread "$ticket/guest.c" -lbpf -lelf -lz -lzstd -o "$out/root/init"
(cd "$out/root" && find . -print0 | cpio --null -o -H newc > "$out/initrd")
qemu-system-x86_64 -machine accel=tcg -cpu max -smp 1 -m 512M -no-reboot -display none -serial stdio -nic none \
  -kernel "$kernel" -initrd "$out/initrd" -append 'console=ttyS0 quiet panic=1 ctk_scx_guest=1' | tee "$out/serial"
grep -q '^SCX_MINIMAL detached' "$out/serial"
grep -q '^SCX_RELOAD attached=' "$out/serial"
grep -q '^SCX_PASS detached' "$out/serial"
