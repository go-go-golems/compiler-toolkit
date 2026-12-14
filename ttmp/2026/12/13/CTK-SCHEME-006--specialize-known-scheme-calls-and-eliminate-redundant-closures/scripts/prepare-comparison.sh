#!/usr/bin/env bash
# From the root of a disposable worktree, before submitting the timing job.
# These generated sources travel with the snapshot. Never commit them.
set -euo pipefail
out="$(dirname "$0")/variants"
mkdir -p "$out"
for part in expand lower; do
  git show "802c1f9:apps/scheme/src/$part.ts" |
    sed "s|from '\./|from '../../../../../../../apps/scheme/src/|g" > "$out/$part.ts"
done
# Only for the four finite benchmark inputs. Keeping self loops but changing
# the remaining tail transfers to calls can exhaust stack on deep recursion.
sed -e "s|from '\./|from '../../../../../../../apps/scheme/src/|g" \
    -e "s/const transferred = invoke(/const transferred = invoke(target === caller \&\& /" \
    apps/scheme/src/lower.ts > "$out/ordinary.ts"
grep -Fq 'const transferred = invoke(target === caller &&' "$out/ordinary.ts"
