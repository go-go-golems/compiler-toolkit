#!/usr/bin/env bash
# 09-cmake-for-the-reference.sh — CMake 3.28.3 built from its pinned source into $CTK_THIRD_PARTY/cmake-3.28.3 on a
# host whose cmake is older than wasi-libc's build asks for (3.26; uu has Ubuntu 22.04's 3.22.1, no sudo). The clang
# reference (apps/c/libc/reference.ts) uses $CMAKE, else the PATH's cmake when new enough, else this build.
#
# The archive is pinned by sha256, which Kitware's cmake-3.28.3-SHA-256.txt lists; that list's signature was checked
# on 2026-12-07: "Good signature from Brad King <brad.king@kitware.com>", primary key
# CBA2 3971 357C 2E65 90D9 EFD3 EC8F EF3A 7BFB 4EDA (subkey C6C2 6532 4BBE BDC3 50B5 13D0 2D2C EF10 3492 1684).
# Building a well-known tool from pinned source under ~/ctk-uu is allowed on uu (tools/uu/README.md; the user,
# 2026-12-06). Nothing system-wide; ~/ctk-uu/env and ~/ctk-uu/bin are not changed.
#
#   scripts/09-cmake-for-the-reference.sh [HOST] [JOBS]      default manuel@uu.local, 8 jobs; idempotent
set -euo pipefail
HOST=${1:-manuel@uu.local}
JOBS=${2:-8}
ssh -o BatchMode=yes "$HOST" "JOBS=$JOBS" bash -s <<'REMOTE'
set -euo pipefail
. "$HOME/ctk-uu/env"
V=3.28.3; SHA=72b7570e5c8593de6ac4ab433b73eab18c5fb328880460c86ce32608141ad5c1
tp=$CTK_THIRD_PARTY; dest=$tp/cmake-$V
if [ -x "$dest/bin/cmake" ]; then "$dest/bin/cmake" --version | head -1; exit 0; fi
mkdir -p "$tp/archives"
a=$tp/archives/cmake-$V.tar.gz
if [ ! -f "$a" ]; then
  curl -fsSL --proto '=https' --max-time 600 -o "$a.tmp" "https://github.com/Kitware/CMake/releases/download/v$V/cmake-$V.tar.gz"
  mv "$a.tmp" "$a"
fi
echo "$SHA  $a" | sha256sum -c --quiet - || { echo "sha256 mismatch: $a" >&2; exit 1; }
work=$(mktemp -d "$tp/cmake-$V.build-XXXXXX")
trap 'rm -rf "$work"' EXIT
mkdir "$work/src" "$work/build"
tar -C "$work/src" --no-same-owner -xzf "$a"
cd "$work/build"
"$work/src/cmake-$V/bootstrap" --prefix="$work/install" --parallel="$JOBS" --no-qt-gui -- \
  -DCMAKE_USE_OPENSSL=OFF -DBUILD_TESTING=OFF -DCMAKE_BUILD_TYPE=Release > "$work/bootstrap.log" 2>&1 \
  || { tail -30 "$work/bootstrap.log" >&2; exit 1; }
make -j"$JOBS" > "$work/make.log" 2>&1 || { tail -30 "$work/make.log" >&2; exit 1; }
make install > /dev/null
mv "$work/install" "$dest"
"$dest/bin/cmake" --version | head -1
REMOTE
