#!/bin/bash
# 08-counts-snapshot.sh DIR — 06-track1-counts.sh on a copy of the worktree as it is now (uncommitted changes included),
# so that the sources can change while the six native builds run: the worktree (without .git) copied to DIR/tree with
# rsync, a git repository made there (06's scripts find the root with git), then 06 run with DIR/out.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd); root=$(git -C "$here" rev-parse --show-toplevel)
dir=${1:?DIR}; mkdir -p "$dir"; dir=$(cd "$dir" && pwd)
rsync -a --delete --exclude .git "$root/" "$dir/tree/"
git -C "$dir/tree" init -q
rel=${here#$root/}
"$dir/tree/$rel/06-track1-counts.sh" "$dir/out"
