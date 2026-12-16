#!/usr/bin/env bash
# Use from the worktree root. The checkpoint separately owns the shared
# compiler and application verdict. Select every planned Common Lisp study.
set -euo pipefail
ticket=ttmp/2026/12/15/CTK-CL-RET5--review-native-runtime-and-compiler-toolkit-reuse
client=ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate
base=${1:-ff32cdc}
link=87-review.local.ts
if [[ -L ".gate.d/$link" || -e ".gate.d/$link" ]]; then
  echo "Configuration already present: $link" >&2
  exit 1
fi
npm run -s gate -- link "$ticket/gate/87-review.ts"
trap 'npm run -s gate -- unlink "$link"' EXIT
plan=$(npm run -s gate -- plan test --base "$base" --also cl/flow-probe)
printf '%s\n' "$plan"
suites=$(printf '%s\n' "$plan" | awk '$1 == "required" && $2 ~ /^cl\// {print $2}' | sort -u | paste -sd, -)
for name in cl/ansi-control cl/native-application cl/scheme-roots-direct cl/visitor-resume cl/tail-programs; do
  if [[ ",$suites," != *",$name,"* ]]; then echo "Missing $name from the plan" >&2; exit 1; fi
done
"$client" test --base "$base" --no-supersede --suites "$suites" --also cl/flow-probe
