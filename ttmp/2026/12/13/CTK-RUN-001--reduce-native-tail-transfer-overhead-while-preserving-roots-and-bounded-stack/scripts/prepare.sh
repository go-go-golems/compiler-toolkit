#!/usr/bin/env bash
# The timing worker gets an input tree without git history. Prepare the control
# locally. Remove the temporary source again after the snapshot has uploaded.
set -eu
here=$(dirname "$0")
mkdir -p "$here/variants"
git show d13863c:packages/run/src/native/runtime.c > "$here/base.c"
sed -e "s|from '\./|from '../../../../../../../apps/scheme/src/|g" \
    -e "s/const transferred = invoke(/const transferred = invoke(target === caller \&\& /" \
    apps/scheme/src/lower.ts > "$here/variants/ordinary.ts"
grep -Fq 'const transferred = invoke(target === caller &&' "$here/variants/ordinary.ts"
