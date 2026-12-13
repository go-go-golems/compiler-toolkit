#!/usr/bin/env bash
# From the repository root via batch. The kernel convention prepends const N to the bundle.
set -euo pipefail
s=$(realpath "$(dirname "$0")")
name=${1:?mustache or preact-ssr}
label=${2:?fresh label}
case "$name" in mustache|preact-ssr) ;; *) exit 2 ;; esac
export OUT="$s/../sources" TMPDIR="$PWD" # SSH forwarding needs a short local socket path.
test ! -e "$OUT/$label.json"
file="apps/js/bench/$name.js"
git diff --quiet HEAD -- tools/bench-js/js.ts
git apply --check "$s/05-bench.patch"
node "$s/04-bundle.mjs" "$name" ttmp/2026/12/12/CTK-JS-APPS-001--*/scripts "$file"
trap 'rm -f "$file"' EXIT
git apply "$s/05-bench.patch"
trap 'git apply -R "$s/05-bench.patch"; rm -f "$file"' EXIT
tools/bench-js/uu.sh "$label" --workloads "$name" --builds node,ours-front,ours-pgo --rounds 3
