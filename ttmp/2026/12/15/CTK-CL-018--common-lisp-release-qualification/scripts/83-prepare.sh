#!/bin/sh
# Run in the candidate checkout, targeting a clean detached 5ba799b worktree.
set -eu
old=${1:?pass the directory of a detached 5ba799b worktree}
revision=5ba799ba60f330abedc09da7461226276cb8c810
[ "$(git -C "$old" rev-parse HEAD)" = "$revision" ]
git -C "$old" diff --exit-code HEAD --
ticket=ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification
for path in apps/common-lisp/scripts/stage.ts apps/common-lisp/docs/install.md \
            "$ticket"/gate/81-install.ts "$ticket"/gate/83-compatibility.ts \
            "$ticket"/scripts/81-roots.mjs "$ticket"/scripts/83-* \
            "$ticket"/sources/83-before.txt "$ticket"/sources/83-after.txt
do
  if [ -f "$path" ]; then
    mkdir -p "$old/$(dirname "$path")"
    cp "$path" "$old/$path"
  fi
done
mkdir -p "$old/$ticket/sources"
printf '%s\n' "$revision" > "$old/$ticket/sources/83-legacy.marker"
git -C "$old" diff --exit-code HEAD --
git -C "$old" status --porcelain --untracked-files=all
