#!/bin/sh
# Optional independent oracles. Run in apps/shader with the SDK, cc and IGA on PATH.
set -eu
d=$(mktemp -d)
trap 'rm -rf "$d"' EXIT
cc -std=c11 -Wall -Wextra -Werror examples/vulkan.c -lvulkan -o "$d/verify"
glslangValidator -V --target-env vulkan1.1 -Os examples/map.comp -o "$d/glslang.spv"
spirv-val --target-env vulkan1.1 "$d/glslang.spv"
"$d/verify" "$d/glslang.spv"
for path in examples/map.comp "$d/glslang.spv" "$d/direct/map.wgsl"; do
  out="$d/$(basename "$path")-out"
  if [ "$path" = examples/map.comp ]; then out="$d/direct"; fi
  node --conditions=ctk-source src/cli.ts "$out" "$path"
  spirv-val --target-env vulkan1.1 "$out/map.spv"
  "$d/verify" "$out/map.spv"
  iga64 -p=12p1 -d "$out/map.xelp" -o "$out/map.asm"
  iga64 -p=12p1 -a "$out/map.asm" -o "$out/reassembled.bin"
  iga64 -p=12p1 -d "$out/map.lanes.xelp" -o "$out/lanes.asm"
  iga64 -p=12p1 -a "$out/lanes.asm" -o "$out/lanes.bin"
  cat "$out/map.asm"
done
