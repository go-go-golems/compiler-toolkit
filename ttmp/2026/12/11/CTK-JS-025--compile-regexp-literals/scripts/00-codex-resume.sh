#!/bin/bash
# resume.sh ID SESSION WORKTREE : resumes one Codex agent under a hard memory cap (14 GB, no swap).
# Exceeding the cap kills the offending command, not the agent. TMUX_TMPDIR keeps any tmux it starts inside the cap.
set -eu
id=$1 sid=$2 wt=$3
C=$(cd "$(dirname "$0")" && pwd)
mkdir -p "$C/tmux/$id"; cd "$wt"
export TMUX_TMPDIR="$C/tmux/$id"
exec systemd-run --user --scope -q --unit="codex-js-$id-$(date +%s)" -p MemoryMax=14G -p MemorySwapMax=0 -p OOMPolicy=continue \
  timeout 10800 codex exec resume "$sid" -m gpt-6.3-astra -c model_reasoning_effort=medium \
  -c sandbox_mode=workspace-write -c sandbox_workspace_write.network_access=true \
  -c 'sandbox_workspace_write.writable_roots=["/home/manuel/code/wesen/go-go-golems/compiler-toolkit/.git"]' \
  -o "$C/logs/$id.last-message.md" "$(cat "$C/$id.md" "$C/rules.md")" < /dev/null > "$C/logs/$id.log" 2>&1
