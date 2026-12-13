#!/bin/bash
# gated supplies the same third-party directory to the fetch and the suite.
set -euo pipefail
root=${CTK_THIRD_PARTY:-../_third_party}
mkdir -p "$root"
root=$(realpath "$root")
target=$root/scx-linux-6.17.0-42
[ ! -d "$target" ] || exit 0
tmp=$(mktemp -d "$root/scx.XXXXXXXX")
trap 'rm -rf "$tmp"' EXIT
cd "$tmp"
if [ -f "$root/scx.deb" ]; then
  cp "$root/scx.deb" kernel.deb
else
  curl -fsSL 'https://archive.ubuntu.com/ubuntu/pool/main/l/linux-signed-hwe-6.17/linux-image-6.17.0-42-generic_6.17.0-42.42+1_amd64.deb' -o kernel.deb
fi
echo 'f8d0827ec4b65c5ced46a02d13912346779744d29ff2b4d3ff7636bd7cdec717  kernel.deb' | sha256sum -c -
dpkg-deb -x kernel.deb kernel
mkdir ready
cp kernel/boot/vmlinuz-6.17.0-42-generic ready/vmlinuz
extract=(/usr/src/linux-headers-*/scripts/extract-vmlinux)
bash "${extract[0]}" ready/vmlinuz > ready/vmlinux
echo '6781f95439bbf52a2e888f9f182cea4d093950fb24442faac53b3dc52dbf5f5d  ready/vmlinux' | sha256sum -c -
mv -T ready "$target" || test -d "$target"
