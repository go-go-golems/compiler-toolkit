#!/usr/bin/env bash
# Reuse the unmodified APPS-001 runner, keeping the original receipts intact.
set -eu
s=$(realpath "$(dirname "$0")")
p=$(realpath ttmp/2026/12/12/CTK-JS-APPS-001--*/scripts)
name=$1
case "$name" in preact|markdown) ;; *) exit 2 ;; esac
mkdir -p "$s/work/scripts/work" "$s/work/sources"
cp "$p/00-run.sh" "$p/02-compare.mjs" "$s/work/scripts/"
cp "$p/work/$name.js" "$s/work/scripts/work/"
cp "$p/../sources/$name.node.json" "$s/work/sources/"
bash "$s/work/scripts/00-run.sh" 02-compare.mjs "$name" source
cp "$s/work/sources/$name.source.json" "$s/../sources/"
