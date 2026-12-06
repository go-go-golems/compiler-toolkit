#!/usr/bin/env bash
# 01-uu-valgrind.sh — build valgrind 3.22.0 from its release tarball into ~/ctk-uu/opt/valgrind on uu.local (user
# space, nothing system-wide), for deterministic instruction counts (callgrind's Ir) and per-function profiles.
# uu has no perf and kernel.perf_event_paranoid is 4 (no unprivileged hardware counters), so valgrind is the
# instruction counter of CTK-014. The tarball's sha256 is the one Ubuntu noble's source package records for
# valgrind_3.22.0.orig.tar.bz2 (launchpad.net …/valgrind_3.22.0-0ubuntu3.dsc), the same version as the laptop's.
# The tarball is untrusted data until its sha256 matches; it is unpacked in its own directory. Idempotent.
#   01-uu-valgrind.sh            (from the laptop; runs on uu over ssh)
set -euo pipefail
UU=${UU:-manuel@uu.local}
ssh -o BatchMode=yes "$UU" bash -s <<'EOF'
set -euo pipefail
. ~/ctk-uu/env
V=3.22.0; SHA=c811db5add2c5f729944caf47c4e7a65dcaabb9461e472b578765dd7bf6d2d4c
P=$HOME/ctk-uu/opt/valgrind-$V
if [ ! -x "$P/bin/valgrind" ]; then
  d=$(mktemp -d); f=$d/valgrind-$V.tar.bz2
  curl -fsSL --max-time 600 -o "$f" "https://sourceware.org/pub/valgrind/valgrind-$V.tar.bz2"
  echo "$SHA  $f" | sha256sum -c --quiet - || { echo "sha256 mismatch" >&2; exit 1; }
  mkdir -p "$d/src" && tar -C "$d/src" --no-same-owner -xjf "$f"
  cd "$d/src/valgrind-$V"
  ./configure --prefix="$P" > "$d/configure.log" 2>&1 || { tail -20 "$d/configure.log"; exit 1; }
  make -j8 > "$d/make.log" 2>&1 || { tail -30 "$d/make.log"; exit 1; }
  make install > "$d/install.log" 2>&1
  cd ~ && rm -rf "$d"
fi
ln -sf "$P/bin/valgrind" ~/ctk-uu/bin/valgrind
ln -sf "$P/bin/callgrind_annotate" ~/ctk-uu/bin/callgrind_annotate
~/ctk-uu/bin/valgrind --version
EOF
