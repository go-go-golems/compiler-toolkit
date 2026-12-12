#!/bin/bash
set -eu
s=$PWD/$(dirname "$0")
export CTK_THIRD_PARTY=$s/work
for label in "$@"; do
 dir=$s/work/$label
 rev=08bafb2
 case $label in before) rev=9931fdd;; after) rev=6584582;; fixed) dir=$PWD;; esac
 if [[ $dir != "$PWD" ]]; then
 mkdir -p "$dir/node_modules/@go-go-golems"
 git archive "$rev" apps/js packages/mid packages/backend apps/wasm | tar xf - -C "$dir"
 ln -sfn "$dir/packages/mid" "$dir/node_modules/@go-go-golems/ctk-mid"
 ln -sfn "$dir/packages/backend" "$dir/node_modules/@go-go-golems/ctk-backend"
 ln -sfn "$dir/apps/wasm" "$dir/node_modules/@go-go-golems/ctk-wasm"
 case $label in
 noinline) sed -i 's/MAX_CALLEE = 460/MAX_CALLEE = 0/' "$dir/apps/js/src/inline.ts";;
 nopoly) sed -i 's/MAX_TARGETS = 4/MAX_TARGETS = 1/' "$dir/apps/js/src/narrow.ts";;
 novirtual) sed -i 's/? virtualizeAll(spec.tjs) : null/? null : null/' "$dir/apps/js/src/whole.ts";;
 esac
 fi
 for name in ${PROGRAMS:-acorn-parse}; do
 out=$s/work/$name-$label
 echo "$out"
 node --conditions=ctk-source --stack-size=4000 --max-old-space-size=8192 "$s/01-build.ts" "$dir" "$label" "$name"
 valgrind --tool=callgrind --callgrind-out-file="$out.cg" "$s/work/native/ctkc-wasi" "$out.so" program >"$out.stdout"
 cmp "$s/work/$name.stdout" "$out.stdout"
 callgrind_annotate --threshold=100 "$out.cg" >"$out.txt"
 done
done
