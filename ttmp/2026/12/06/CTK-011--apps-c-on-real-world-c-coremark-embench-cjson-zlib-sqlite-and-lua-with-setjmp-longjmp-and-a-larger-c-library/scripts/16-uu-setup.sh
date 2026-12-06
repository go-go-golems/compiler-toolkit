#!/usr/bin/env bash
# 16-uu-setup.sh — user-space toolchain on uu.local (Ryzen 9 3950X, 16 cores / 32 threads, Ubuntu 22.04), the machine
# for throughput work (test suites, spec runs, GCC torture, Csmith campaigns, real-world builds) and, on its reserved
# L3 group, for timed runs (19-uu-timed.sh; since 2026-12-06, instead of pve's bench VM). Installs pinned tarballs of node and Go into ~/ctk-uu/opt (sha256 checked; no sudo, nothing
# system-wide) and writes ~/ctk-uu/env. System packages that need sudo (clang/lld, csmith, cvise) are the owner's to
# install; this script reports which are present. Idempotent.
#   16-uu-setup.sh
set -euo pipefail
UU=${UU:-manuel@uu.local}
ssh -o BatchMode=yes "$UU" bash -s <<'EOF'
set -euo pipefail
NODE_V=v24.18.0; NODE_SHA=55aa7153f9d88f28d765fcdad5ae6945b5c0f98a36881703817e4c450fa76742
GO_V=go1.25.5;   GO_SHA=9e9b755d63b36acf30c12a9a3fc379243714c1c6d3dd72861da637f336ebb35b
mkdir -p ~/ctk-uu/opt ~/ctk-uu/bin
fetch() {
  d=$(mktemp -d); f="$d/$(basename "$1")"
  curl -fsSL --max-time 600 -o "$f" "$1"
  echo "$2  $f" | sha256sum -c --quiet - >&2 || { echo "sha256 mismatch: $1" >&2; exit 1; }
  echo "$f"
}
if [ ! -x ~/ctk-uu/opt/node-$NODE_V-linux-x64/bin/node ]; then
  f=$(fetch "https://nodejs.org/dist/$NODE_V/node-$NODE_V-linux-x64.tar.xz" $NODE_SHA)
  tar -C ~/ctk-uu/opt --no-same-owner -xJf "$f"; rm -rf "$(dirname "$f")"
fi
if [ ! -x ~/ctk-uu/opt/$GO_V/bin/go ]; then
  f=$(fetch "https://go.dev/dl/$GO_V.linux-amd64.tar.gz" $GO_SHA)
  mkdir -p ~/ctk-uu/opt/$GO_V.tmp && tar -C ~/ctk-uu/opt/$GO_V.tmp --no-same-owner -xzf "$f" && mv ~/ctk-uu/opt/$GO_V.tmp/go ~/ctk-uu/opt/$GO_V && rmdir ~/ctk-uu/opt/$GO_V.tmp
  rm -rf "$(dirname "$f")"
fi
ln -sf ~/ctk-uu/opt/node-$NODE_V-linux-x64/bin/node ~/ctk-uu/bin/node
ln -sf ~/ctk-uu/opt/node-$NODE_V-linux-x64/bin/npm ~/ctk-uu/bin/npm
ln -sf ~/ctk-uu/opt/node-$NODE_V-linux-x64/bin/npx ~/ctk-uu/bin/npx
ln -sf ~/ctk-uu/opt/$GO_V/bin/go ~/ctk-uu/bin/go
cat > ~/ctk-uu/env <<'ENV'
export PATH=$HOME/ctk-uu/bin:$PATH
export GOMODCACHE=$HOME/ctk-uu/gomod GOCACHE=$HOME/ctk-uu/gocache GOPATH=$HOME/ctk-uu/gopath
export CTK_THIRD_PARTY=$HOME/ctk-uu/_third_party
if command -v clang-18 >/dev/null; then export CLANG=clang-18; fi
if [ -x /usr/lib/llvm-18/bin/lld ]; then export RUST_LLD=/usr/lib/llvm-18/bin/lld; fi
# The last L3 group (cores 12-15: CPUs 12-15 and 28-31) is reserved for timed runs (19-uu-timed.sh); everything else
# started through this file runs on the other 24 CPUs. A timed run sets CTK_UU_TIMING and pins itself.
if [ -z "${CTK_UU_TIMING:-}" ]; then taskset -cp 0-11,16-27 $$ >/dev/null 2>&1 || true; fi
# the laptop's rule (corpus and real-world runners wait while a bench/run.ts runs) does not apply here: timed runs
# have their own cores. Honoured by apps/c/realworld/run.ts and CTK-008's 11-corpus.ts (CTK-011's QuickJS agent).
export CTK_NO_TIMING_WAIT=1
ENV
if command -v clang-18 >/dev/null; then ln -sf "$(command -v clang-18)" ~/ctk-uu/bin/clang; fi
. ~/ctk-uu/env
echo "node $(node --version); npm $(npm --version); $(go version); gcc $(gcc -dumpversion)"
for t in clang-18 clang csmith cvise cmake; do printf '%s: %s\n' $t "$(command -v $t >/dev/null && echo present || echo missing)"; done
echo "cpus $(nproc); $(free -g | awk '/Mem/{print $2}') GiB; load $(cut -d' ' -f1-3 /proc/loadavg)"
EOF
