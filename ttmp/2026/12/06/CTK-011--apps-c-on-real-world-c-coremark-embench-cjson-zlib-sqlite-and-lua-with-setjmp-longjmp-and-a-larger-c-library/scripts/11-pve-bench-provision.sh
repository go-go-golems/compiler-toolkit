#!/usr/bin/env bash
# 11-pve-bench-provision.sh — install the benchmark toolchain in the ctk-bench VM (made by 10-pve-bench-vm.sh):
# clang-18 and lld-18 (Ubuntu's; wasm32 target and `lld -flavor wasm`), gcc, rsync, and pinned tarballs of node and Go,
# each checked against its published sha256 before it is unpacked, into ~/opt (no system-wide node or Go).
# The same versions as the laptop's timed runs: node v24.18.0, go1.25.5. Idempotent.
#
# Usage: 11-pve-bench-provision.sh
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
. "$here/12-pve-bench.sh" --lib     # vm_ssh: ssh into the VM through pve
vm_ssh bash -s <<'EOF'
set -euo pipefail
NODE_V=v24.18.0; NODE_SHA=55aa7153f9d88f28d765fcdad5ae6945b5c0f98a36881703817e4c450fa76742
GO_V=go1.25.5;   GO_SHA=9e9b755d63b36acf30c12a9a3fc379243714c1c6d3dd72861da637f336ebb35b
cloud-init status --wait >/dev/null || true
sudo DEBIAN_FRONTEND=noninteractive apt-get update -qq
sudo DEBIAN_FRONTEND=noninteractive apt-get install -y -qq clang-18 lld-18 build-essential rsync git python3 >/dev/null
mkdir -p ~/opt ~/bin
fetch() { # url sha256 → a fresh directory holding the verified file; prints its path
  d=$(mktemp -d); f="$d/$(basename "$1")"
  curl -fsSL --max-time 600 -o "$f" "$1"
  echo "$2  $f" | sha256sum -c --quiet - >&2 || { echo "sha256 mismatch: $1" >&2; exit 1; }
  echo "$f"
}
if [ ! -x ~/opt/node-$NODE_V-linux-x64/bin/node ]; then
  f=$(fetch "https://nodejs.org/dist/$NODE_V/node-$NODE_V-linux-x64.tar.xz" $NODE_SHA)
  tar -C ~/opt --no-same-owner -xJf "$f"; rm -rf "$(dirname "$f")"
fi
if [ ! -x ~/opt/$GO_V/bin/go ]; then
  f=$(fetch "https://go.dev/dl/$GO_V.linux-amd64.tar.gz" $GO_SHA)
  mkdir -p ~/opt/$GO_V.tmp && tar -C ~/opt/$GO_V.tmp --no-same-owner -xzf "$f" && mv ~/opt/$GO_V.tmp/go ~/opt/$GO_V && rmdir ~/opt/$GO_V.tmp
  rm -rf "$(dirname "$f")"
fi
ln -sf ~/opt/node-$NODE_V-linux-x64/bin/node ~/bin/node
ln -sf ~/opt/node-$NODE_V-linux-x64/bin/npm ~/bin/npm
ln -sf ~/opt/$GO_V/bin/go ~/bin/go
ln -sf /usr/bin/clang-18 ~/bin/clang
cat > ~/.ctk-env <<'ENV'
export PATH=$HOME/bin:$PATH RUST_LLD=/usr/lib/llvm-18/bin/lld
export GOMODCACHE=$HOME/ctk/gomod GOCACHE=$HOME/ctk/gocache GOPATH=$HOME/ctk/gopath
ENV
grep -q ctk-env ~/.profile || echo '. ~/.ctk-env' >> ~/.profile
. ~/.ctk-env
echo "node $(node --version); npm $(npm --version); $(go version); $(clang --version | head -1); $($RUST_LLD -flavor wasm --version)"
echo "cpu: $(grep -m1 'model name' /proc/cpuinfo | cut -d: -f2); vCPUs $(nproc); $(free -g | awk '/Mem/{print $2}') GiB"
EOF
