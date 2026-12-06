#!/usr/bin/env bash
# 14-pve-bench-isolate.sh — give the benchmark VM's host core (3) to the benchmark VM alone, by keeping every other
# running VM on cores 0-2. Only with the owner's agreement: it changes the production VMs (105 Home Assistant,
# 106 TrueNAS, 301 k3s). Nothing restarts: `apply` sets the CPU affinity of each running VM's QEMU process (all its
# threads) at once with taskset, and records it in the VM's config (`qm set --affinity 0-2`) so it holds after the next
# start; `undo` removes both. On 2026-12-06 the three used about half a core together (k3s 40 %, TrueNAS and HA 7 %
# each of one core), spread over all four cores.
#
#   14-pve-bench-isolate.sh status | apply | undo
set -euo pipefail
PVE=${PVE:-root@pve}
BENCH=${VMID:-9420}
ssh -o BatchMode=yes "$PVE" BENCH="$BENCH" MODE="${1:-status}" bash -s <<'EOF'
set -euo pipefail
running=$(qm list | awk 'NR > 1 && $3 == "running" {print $1}')
for id in $running; do
  [ "$id" = "$BENCH" ] && continue
  pid=$(cat /var/run/qemu-server/$id.pid)
  case "$MODE" in
    apply) taskset -a -p -c 0-2 "$pid" >/dev/null; qm set "$id" --affinity 0-2 >/dev/null ;;
    undo)  taskset -a -p -c 0-3 "$pid" >/dev/null; qm set "$id" --delete affinity >/dev/null ;;
    status) ;;
    *) echo "usage: status | apply | undo" >&2; exit 2 ;;
  esac
  echo "vm $id ($(qm config "$id" | awk '/^name:/{print $2}')): process affinity $(taskset -p -c "$pid" | cut -d: -f2 | tr -d ' '), config affinity $(qm config "$id" | awk '/^affinity:/{print $2}')"
done
if qm status "$BENCH" >/dev/null 2>&1 && [ -r /var/run/qemu-server/$BENCH.pid ]; then
  echo "bench vm $BENCH: process affinity $(taskset -p -c "$(cat /var/run/qemu-server/$BENCH.pid)" | cut -d: -f2 | tr -d ' ')"
fi
EOF
