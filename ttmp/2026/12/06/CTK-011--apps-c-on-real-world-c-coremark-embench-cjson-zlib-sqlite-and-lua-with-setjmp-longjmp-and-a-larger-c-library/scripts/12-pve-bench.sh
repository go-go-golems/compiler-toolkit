#!/usr/bin/env bash
# 12-pve-bench.sh — run a command in a worktree's copy on the ctk-bench VM (pve, VMID 9420), after syncing the
# worktree there (rsync to ~/ctk/<NAME>; node_modules, .git, outputs and ttmp stay out; node_modules there comes from
# its own `npm ci`). The VM is reached through pve as a jump host; its address comes from pve's guest agent.
#
#   scripts/12-pve-bench.sh WORKTREE NAME CMD…     e.g. 12-pve-bench.sh ~/…/compiler-toolkit-wt/simd simd npm ci
#   NO_SYNC=1 …                                    skip the rsync
#   sourced with --lib: defines vm_ip and vm_ssh only
# Timed runs go through 13-pve-bench-timed.sh (lock, quiet check, state recorded); never time anything by hand here.
# The VM has one vCPU, so every command runs under the VM's one lock (~/ctk/.timing.lock): a build or a test never
# overlaps someone's timed run. Use a NAME of your own (your worktree's), since the sync deletes what is not in it.
set -euo pipefail
PVE=${PVE:-root@pve}
VMID=${VMID:-9420}
vm_ip() {
  ssh -o BatchMode=yes "$PVE" "qm guest cmd $VMID network-get-interfaces" | python3 -I -c 'import json,sys
for i in json.load(sys.stdin):
    for a in i.get("ip-addresses", []):
        if a["ip-address-type"] == "ipv4" and not a["ip-address"].startswith("127."): print(a["ip-address"]); raise SystemExit
raise SystemExit("no IPv4 address from the guest agent")'
}
VM_IP=${VM_IP:-$(vm_ip)}
SSH_OPTS=(-o BatchMode=yes -o StrictHostKeyChecking=accept-new -o "ProxyJump=$PVE")
vm_ssh() { ssh "${SSH_OPTS[@]}" "bench@$VM_IP" "$@"; }
[ "${1:-}" = --lib ] && return 0
wt=${1:?usage: $0 WORKTREE NAME CMD…}; name=${2:?NAME}; shift 2
if [ -z "${NO_SYNC:-}" ]; then
  vm_ssh "mkdir -p ~/ctk/$name"
  rsync -a --delete -e "ssh ${SSH_OPTS[*]}" --exclude node_modules --exclude .git --exclude 'apps/*/out' \
    --exclude 'apps/wasm/bench/out' --exclude ttmp "$wt/" "bench@$VM_IP:ctk/$name/"
  rsync -a -e "ssh ${SSH_OPTS[*]}" "$(cd "$(dirname "$0")" && pwd)/" "bench@$VM_IP:ctk/scripts/"
fi
cmd=$(printf '%q ' "$@")
vm_ssh ". ~/.ctk-env; cd ~/ctk/$name && flock ~/ctk/.timing.lock env CTK_TIMING_LOCK_HELD=1 $cmd"
