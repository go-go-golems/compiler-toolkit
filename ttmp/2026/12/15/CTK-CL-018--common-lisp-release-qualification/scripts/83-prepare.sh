#!/bin/sh
# Supply only the deployment recipe and the ticket harness. Keep the actual
# execution library, Lisp runtime, application, manifests and lock at HEAD.
set -eu
old=${1:?pass the directory of a detached 5ba799b or 8a0833b worktree}
case "$(git -C "$old" rev-parse HEAD)" in
  5ba799ba60f330abedc09da7461226276cb8c810) reader=1 ;;
  8a0833b0fab9805ca2916cb4534aefd2835c41c2) reader=2 ;;
  *) echo 'expected the exact historical compiler revision' >&2; exit 1 ;;
esac
ticket=ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification
git -C "$old" diff --exit-code HEAD -- . ":(exclude)$ticket"
for path in apps/common-lisp/scripts/stage.ts apps/common-lisp/docs/install.md
do
  if [ ! -f "$old/$path" ]; then
    mkdir -p "$old/$(dirname "$path")"
    cp "$path" "$old/$path"
  fi
done
for path in "$ticket"/gate/81-install.ts "$ticket"/gate/83-compatibility.ts \
            "$ticket"/gate/capture/83-capture.ts "$ticket"/scripts/81-roots.mjs \
            "$ticket"/scripts/83-* "$ticket"/sources/83-before.txt \
            "$ticket"/sources/83-after.txt "$ticket"/sources/83-current-x64.txt \
            "$ticket"/sources/83-current-arm64.txt
do
  mkdir -p "$old/$(dirname "$path")"
  cp "$path" "$old/$path"
done
printf '%s\n' "$reader" > "$old/$ticket/sources/83-reader"
git -C "$old" diff --exit-code HEAD -- . ":(exclude)$ticket"
git -C "$old" status --porcelain --untracked-files=all
