#!/usr/bin/env bash
# 10-pve-bench-vm.sh — create the benchmark VM "ctk-bench" (VMID 9420) on the Proxmox host pve, if it does not exist,
# start it, and print its IPv4 address.
#
# Why a VM on pve: timed runs on the laptop compete with the agents' builds and tests. pve is a separate x86-64
# machine (Xeon E-2224, 4 cores, no SMT). The VM has one vCPU pinned to host core 3 (affinity 3), so the timing has a
# core of its own once the production VMs are kept on cores 0-2 (see 13-pve-bench-isolate.sh; that is a separate,
# confirmed step). The recipe is the one the vault records for VM 301 (k3s) and 9410 (locki-host): Ubuntu noble's
# cloud image, q35 + OVMF, virtio on vmbr0 (DHCP from the modem), cloud-init with our ssh key. A vendor snippet installs
# qemu-guest-agent so the host can report the VM's address.
#
# Never touches VMs 105 (Home Assistant), 106 (TrueNAS), 301 (k3s) or any other VM.
#
# Usage: 10-pve-bench-vm.sh            (idempotent; safe to run again)
set -euo pipefail
PVE=${PVE:-root@pve}
VMID=${VMID:-9420}
KEY=${KEY:-$HOME/.ssh/id_ed25519.pub}
[ -r "$KEY" ] || { echo "no public key at $KEY" >&2; exit 1; }

ssh -o BatchMode=yes "$PVE" VMID="$VMID" PUBKEY="'$(cat "$KEY")'" bash -s <<'EOF'
set -euo pipefail
img=/var/lib/vz/template/iso/noble-server-cloudimg-amd64.img
snip=/var/lib/vz/snippets/ctk-bench-vendor.yaml
if ! qm status "$VMID" >/dev/null 2>&1; then
  [ -r "$img" ] || { echo "missing $img" >&2; exit 1; }
  cat > "$snip" <<'YAML'
#cloud-config
package_update: true
packages: [qemu-guest-agent]
runcmd:
  - [systemctl, enable, --now, qemu-guest-agent]
YAML
  keys=$(mktemp); trap 'rm -f "$keys"' EXIT
  echo "$PUBKEY" > "$keys"
  qm create "$VMID" --name ctk-bench --memory 8192 --cores 1 --sockets 1 --cpu host --affinity 3 \
    --net0 virtio,bridge=vmbr0 --bios ovmf --machine q35 --agent enabled=1 --ostype l26 \
    --description "compiler-toolkit benchmark VM (CTK-011 scripts/10-pve-bench-vm.sh): 1 vCPU pinned to core 3"
  qm importdisk "$VMID" "$img" local-lvm >/dev/null
  qm set "$VMID" --scsihw virtio-scsi-pci --scsi0 "local-lvm:vm-$VMID-disk-0" \
    --efidisk0 local-lvm:1,efitype=4m,pre-enrolled-keys=0 \
    --ide2 local-lvm:cloudinit --boot order=scsi0 --serial0 socket --vga serial0 \
    --ciuser bench --sshkeys "$keys" --ipconfig0 ip=dhcp \
    --cicustom "vendor=local:snippets/ctk-bench-vendor.yaml" \
    --onboot 1 --startup order=30,up=30 >/dev/null
  qm resize "$VMID" scsi0 40G >/dev/null
  echo "created VM $VMID"
fi
[ "$(qm status "$VMID" | awk '{print $2}')" = running ] || qm start "$VMID"
for i in $(seq 1 90); do
  ip=$(qm guest cmd "$VMID" network-get-interfaces 2>/dev/null \
    | python3 -c 'import json,sys
for i in json.load(sys.stdin):
    for a in i.get("ip-addresses", []):
        if a["ip-address-type"] == "ipv4" and not a["ip-address"].startswith("127."): print(a["ip-address"]); raise SystemExit' 2>/dev/null || true)
  [ -n "$ip" ] && { echo "ip $ip"; exit 0; }
  sleep 5
done
echo "no address from the guest agent after 450 s" >&2; exit 1
EOF
