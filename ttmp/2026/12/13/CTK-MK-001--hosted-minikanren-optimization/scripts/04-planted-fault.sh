#!/bin/sh
# Disable right-hand ground proofs locally. Restore the private worktree on exit.
set -eu
file=apps/minikanren/src/ground.ts
copy=$(mktemp)
cp "$file" "$copy"
trap 'cp "$copy" "$file"; rm -f "$copy"' EXIT
sed -i "/if (\[...use.right\]/d" "$file"
grep -q "return 'right'" "$file" && exit 1
npm run -s gate -- test --here --base 532e962 --suites test/apps/minikanren
