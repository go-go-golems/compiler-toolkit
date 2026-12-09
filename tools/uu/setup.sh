#!/usr/bin/env bash
# tools/uu/setup.sh — the user-space toolchain on uu (README.md): a pinned node release in ~/ctk-uu/opt (sha256 checked;
# no sudo, nothing system-wide) and the environment file ~/ctk-uu/env that every command on uu sources. clang-18,
# lld-18, gcc, cmake, csmith and cvise are system packages, the owner's to install; this script reports which are
# there. Idempotent; run from the laptop:
#   tools/uu/setup.sh
#   CTK_UU_ENV=ctk-uu/env.test tools/uu/setup.sh     write the environment file elsewhere (to compare before replacing)
set -euo pipefail
UU=${UU:-manuel@uu.local}
ssh -o BatchMode=yes "$UU" "ENV_FILE=\$HOME/${CTK_UU_ENV:-ctk-uu/env}" bash -s <<'EOF'
set -euo pipefail
NODE_V=v24.18.0; NODE_SHA=55aa7153f9d88f28d765fcdad5ae6945b5c0f98a36881703817e4c450fa76742
root=$HOME/ctk-uu
mkdir -p "$root/opt" "$root/bin" "$root/tools" "$root/_third_party"
if [ ! -x "$root/opt/node-$NODE_V-linux-x64/bin/node" ]; then
  d=$(mktemp -d); f="$d/node.tar.xz"
  curl -fsSL --proto '=https' --max-time 600 -o "$f" "https://nodejs.org/dist/$NODE_V/node-$NODE_V-linux-x64.tar.xz"
  echo "$NODE_SHA  $f" | sha256sum -c --quiet - || { echo "sha256 mismatch: node $NODE_V" >&2; exit 1; }
  tar -C "$root/opt" --no-same-owner -xJf "$f"; rm -rf "$d"
fi
# links replaced only when they change: other agents' commands use them while this runs
link() { [ "$(readlink "$2" 2> /dev/null)" = "$1" ] || ln -sfn "$1" "$2"; }
for t in node npm npx; do link "$root/opt/node-$NODE_V-linux-x64/bin/$t" "$root/bin/$t"; done
if command -v clang-18 > /dev/null; then link "$(command -v clang-18)" "$root/bin/clang"; fi
# the environment file: must stay safe to source under `set -e` (every line succeeds)
cat > "$ENV_FILE.tmp" <<'ENV'
export PATH=$HOME/ctk-uu/bin:$PATH
export CTK_THIRD_PARTY=$HOME/ctk-uu/_third_party
if command -v clang-18 >/dev/null; then export CLANG=clang-18; fi
if [ -x /usr/lib/llvm-18/bin/lld ]; then export RUST_LLD=/usr/lib/llvm-18/bin/lld; fi
# Two L3 groups are reserved for timed runs (tools/uu/timed.sh, CTK-042): cores 12-15 (CPUs 12-15, 28-31) for CPU 15
# and cores 8-11 (CPUs 8-11, 24-27) for CPU 11. Everything else started through this file runs on the other 16 CPUs.
# A timed run sets CTK_UU_TIMING and pins itself.
export CTK_UU_TIMING_CPUS="15 11"
if [ -z "${CTK_UU_TIMING:-}" ]; then taskset -cp 0-7,16-23 $$ >/dev/null 2>&1 || true; fi
# timed runs have CPUs of their own here, so the harnesses need not wait for them (apps/c/realworld/run.ts)
export CTK_NO_TIMING_WAIT=1
ENV
mv "$ENV_FILE.tmp" "$ENV_FILE"
. "$ENV_FILE"
echo "env: $ENV_FILE; node $(node --version); npm $(npm --version); gcc $(gcc -dumpversion)"
for t in clang-18 gcc cmake csmith cvise; do printf '%s: %s\n' "$t" "$(command -v "$t" > /dev/null && echo present || echo missing)"; done
echo "cpus $(nproc --all), $(nproc) for throughput work; $(free -g | awk '/Mem/{print $2}') GiB; load $(cut -d' ' -f1-3 /proc/loadavg)"
EOF
