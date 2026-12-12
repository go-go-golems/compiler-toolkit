#!/bin/bash
# Would a smaller first matcher stack be enough without compiled literals? The baseline runtime (work/apps, see the
# report) with 4 frames instead of 64 in RegExpExecRaw, which already doubles the stack and retries. From the root.
set -eu
s=$(dirname "$0")
rm -rf "$s/work/apps-stack"; cp -r "$s/work/apps" "$s/work/apps-stack"
sed -i 's/r + 64 \* (r + 2)/r + 4 * (r + 2)/' "$s/work/apps-stack/js/runtime/regexp.rtq"
grep -n 'r + 4 \* (r + 2)' "$s/work/apps-stack/js/runtime/regexp.rtq"
sed "s#version === 'before' ? await import('./work/apps/#version === 'stack' ? await import('./work/apps-stack/#" "$s/04-build.mts" > "$s/07-build-small-stack.mts"
grep -c apps-stack "$s/07-build-small-stack.mts"
for p in semver picomatch; do
  TMPDIR=$PWD/$s/work node --stack-size=4000 --max-old-space-size=8192 --conditions=ctk-source "$s/07-build-small-stack.mts" $p stack
  bash "$s/05-count.sh" $p stack
  grep -E '^(summary|totals):' "$s/work/$p.stack.cg"
done
