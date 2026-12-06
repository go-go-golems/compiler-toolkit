#!/bin/sh
# 41-csmith-runtime.sh — Csmith's runtime headers (csmith.h, random_inc.h, safe_math.h, …), which every generated
# program includes. Ubuntu ships them in libcsmith-dev, apart from the csmith binary; this fetches that package's .deb
# (pinned: version and sha256) with `apt-get download`, which needs no root and installs nothing, and unpacks it with
# `dpkg-deb -x` into $CTK_THIRD_PARTY/csmith-runtime/x (default: _third_party beside the repository). Nothing from the
# package is executed.
#
# The tools themselves are system packages: csmith 2.3.0 and cvise 2.10 (`sudo apt install csmith cvise`).
set -eu
here=$(cd "$(dirname "$0")" && pwd)
repo=$(cd "$here/../../../../../.." && pwd)
tp=${CTK_THIRD_PARTY:-$(cd "$repo/.." && pwd)/_third_party}
dir="$tp/csmith-runtime"
version=2.3.0-7.1build1
deb="libcsmith-dev_${version}_amd64.deb"
sha=a8eb1b98d02fdedbc0aa25325d15b48fbab74be942de7e8ca5acb024b173acb6

for tool in csmith cvise gcc clang; do
  command -v "$tool" >/dev/null || { echo "41-csmith-runtime: $tool is not installed (apt install csmith cvise gcc clang)" >&2; exit 1; }
done
if [ -f "$dir/x/usr/include/csmith/csmith.h" ]; then
  echo "csmith runtime: $dir/x/usr/include/csmith (already there)"
  exit 0
fi
mkdir -p "$dir/deb"
if [ ! -f "$dir/deb/$deb" ]; then
  (cd "$dir/deb" && apt-get download "libcsmith-dev=$version")
fi
echo "$sha  $dir/deb/$deb" | sha256sum -c - >/dev/null || { echo "41-csmith-runtime: $deb: sha256 differs from $sha" >&2; exit 1; }
rm -rf "$dir/x.tmp"
mkdir -p "$dir/x.tmp"
dpkg-deb -x "$dir/deb/$deb" "$dir/x.tmp"
rm -rf "$dir/x"
mv "$dir/x.tmp" "$dir/x"
echo "csmith runtime: $dir/x/usr/include/csmith"
