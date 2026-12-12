#!/bin/bash
set -eu
cd "$(dirname "$0")/work"
base=$1.$2
# Distinguish the entry points by callers, including the split or replace above exec.
flags=$(node -e 'JSON.parse(require("fs").readFileSync(process.argv[1])).forEach((f,i)=>{if(/^(RegExp(Compile|ExecRaw|PrototypeSplit|PrototypeReplace)|StringPrototype(Split|Replace))$/.test(f))console.log("--separate-callers12=__ctkw_f"+i)})' "$base.names")
valgrind --tool=callgrind --compress-strings=no $flags --callgrind-out-file="$base.cg" native/ctkc-wasi "./$base.so" program > "$base.out"
diff "$base.expected" "$base.out"
