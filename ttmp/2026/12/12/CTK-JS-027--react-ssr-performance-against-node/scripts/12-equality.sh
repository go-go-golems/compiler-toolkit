#!/bin/bash
# Run on d7af2a9 or 200f4d0. Only the private runtime is changed.
set -eu
s=$(realpath "$(dirname "$0")")
old=$(realpath ttmp/2026/12/11/CTK-JS-023--*/scripts)
w=$s/work/equality
mkdir -p "$w/copy"
cp -R apps/js/{src,runtime,package.json} "$w/copy/"
sed -i '/^builtin GenericStrictEqual(a: Object, b: Object): bool {/a\  if (Is<InternalizedOneByteString>(a) || Is<InternalizedTwoByteString>(a)) {\n    if (Is<InternalizedOneByteString>(b) || Is<InternalizedTwoByteString>(b)) {\n      return a == b;\n    }\n  }' "$w/copy/runtime/generic.rtq"
diff -u apps/js/runtime/generic.rtq "$w/copy/runtime/generic.rtq" || test $? = 1
source "$s/08-build.sh"
