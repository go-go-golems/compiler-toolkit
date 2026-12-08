#!/usr/bin/env bash
# 03-wazero-disasm.sh: disassembles what wazero v1.9.0's compiler generates for each function of a module, next to
# clang's wasm (llvm-objdump) and native (objdump) code for the same source.
# Usage: 03-wazero-disasm.sh NAME OUT_DIR   (NAME is a benchmark; run apps/wasm/bench/build.ts first)
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
repo=$(git -C "$here" rev-parse --show-toplevel)
name=${1:?benchmark name}
out=${2:?out dir}
mkdir -p "$out"
bench_out="$repo/apps/wasm/bench/out"
(cd "$here/03-wazero-disasm" && GOFLAGS=-mod=mod GOPROXY=off go build -tags perfmap -o "$out/wazero-disasm" .)
"$out/wazero-disasm" "$bench_out/$name.wasm" "$out/$name" | while read -r fn addr size bin; do
  objdump -D -b binary -m i386:x86-64 --adjust-vma="$addr" "$bin" | sed -n '/<.data>:/,$p' > "${bin%.bin}.wazero.s"
  echo "$fn: $size bytes -> ${bin%.bin}.wazero.s"
done
llvm-objdump -d "$bench_out/$name.wasm" > "$out/$name/$name.wasm.s"
objdump -d --no-show-raw-insn "$bench_out/$name.so" > "$out/$name/$name.native.s"
objdump -d --no-show-raw-insn "$bench_out/$name.novec.so" > "$out/$name/$name.novec.s"
echo "wasm: $out/$name/$name.wasm.s; native: $out/$name/$name.native.s, $name.novec.s"
