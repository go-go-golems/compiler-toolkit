#!/bin/bash
# A private compiler copy, a single change to the last holder's key filter.
set -eu
s=$(realpath "$(dirname "$0")")
old=$(realpath ttmp/2026/12/11/CTK-JS-023--*/scripts)
w=$s/work
mkdir -p "$w/copy"
cp -R apps/js/{src,runtime,package.json} "$w/copy/"
sed -i '/const own: JSArray = OwnPropertyKeys(h, KeysStrings());/c\    let filter: int32 = KeysStrings();\n    if (PrototypeOf(h) == NullConstant()) {\n      filter = filter | KeysEnumerableOnly();\n    }\n    const own: JSArray = OwnPropertyKeys(h, filter);' "$w/copy/runtime/keys.rtq"
diff -u apps/js/runtime/keys.rtq "$w/copy/runtime/keys.rtq" || test $? = 1
source "$s/08-build.sh"
