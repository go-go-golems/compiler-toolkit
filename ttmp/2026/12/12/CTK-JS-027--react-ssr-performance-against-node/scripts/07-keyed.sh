#!/bin/bash
# Independent experiment. Route trained string keys on reads to the
# existing generic lookup, before assigning an element bailout state.
set -eu
s=$(realpath "$(dirname "$0")")
old=$(realpath ttmp/2026/12/11/CTK-JS-023--*/scripts)
w=$s/work/keyed
mkdir -p "$w/copy"
cp -R apps/js/{src,runtime,package.json} "$w/copy/"
sed -i "/if (!s || s.count === 0 || s.megamorphic) return null;/a\  if (k === 'get_keyed' && s.keys?.length === 1 && s.keys[0] === 'string') return null;" "$w/copy/src/whole.ts"
diff -u apps/js/src/whole.ts "$w/copy/src/whole.ts" || test $? = 1
source "$s/08-build.sh"
