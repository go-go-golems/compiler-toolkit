#!/usr/bin/env bash
# 02-native-tools.sh — the projects' own native builds and test suites (vetted, pinned releases: CTK-011's rule), each
# from a fresh extraction of the cached archive in $CTK_THIRD_PARTY/native/ctk023-tools/, as a baseline for what the
# harness runs on ctk-c's builds:
#
#   xz       ./configure --disable-threads (as config.h of ours) && make && make check: the counts of PASS and SKIP,
#            and the config.h it writes, diffed (names only) with apps/c/realworld/xz/config.h;
#   chibicc  the patched tree (apps/c/realworld/chibicc/ilp32.patch) built by gcc with its Makefile, `make test`: its
#            own tests pass on x86-64 with the patch (the patch keeps chibicc's behaviour where long is 64 bits);
#   zstd     the CLI built by its Makefile (multithreaded, with its assembly), run with --single-thread on what the
#            harness's `zstd/compress` run compressed: the .zst files must equal ctk-c's (apps/c/out/realworld/zstd/
#            zstd/compress/native/root, from realworld.ts run).
#
#   02-native-tools.sh [xz] [chibicc] [zstd]     (default: all three; -j4)
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
repo="$(cd "$here/../../../../../.." && pwd)"
tp="${CTK_THIRD_PARTY:-$(dirname "$repo")/_third_party}"
out="$tp/native/ctk023-tools"
rw="$repo/apps/c/realworld"
what=("$@")
[ ${#what[@]} -gt 0 ] || what=(xz chibicc zstd)
mkdir -p "$out"

fresh() { # fresh NAME ARCHIVE: a new extraction in $out/NAME
  rm -rf "$out/$1" && mkdir -p "$out/$1" && tar -xzf "$tp/archives/$2" -C "$out/$1" --no-same-owner --no-same-permissions
}

for w in "${what[@]}"; do
  case $w in
  xz)
    fresh xz xz-5.8.4.tar.gz
    (cd "$out/xz/xz-5.8.4" && CC=gcc CFLAGS=-O2 ./configure --disable-threads --disable-shared --disable-nls --disable-doc >../configure.log 2>&1 &&
      make -j4 >../make.log 2>&1 && make -j4 check >../check.log 2>&1) || { echo "xz: native build or check failed, see $out/xz/*.log"; exit 1; }
    echo "xz: make check: $(grep -E '^# (PASS|SKIP|FAIL|ERROR):' "$out/xz/check.log" | tr -s ' ' | tr '\n' ' ')"
    echo "xz: config.h names only in configure's (-) or only in ours (+):"
    diff <(grep '^#define' "$out/xz/xz-5.8.4/config.h" | awk '{print $2}' | sort) <(grep '^#define' "$rw/xz/config.h" | awk '{print $2}' | sort) | grep '^[<>]' | sed 's/^</  -/; s/^>/  +/' || true
    ;;
  chibicc)
    fresh chibicc chibicc-90d1f7f.tar.gz
    d="$out/chibicc/chibicc-90d1f7f199cc55b13c7fdb5839d1409806633fdb"
    patch -p1 --batch --forward -d "$d" -i "$rw/chibicc/ilp32.patch" >/dev/null
    (cd "$d" && make -j4 test >../test.log 2>&1) || { echo "chibicc: make test failed, see $out/chibicc/test.log"; exit 1; }
    echo "chibicc: make test on the patched tree: $(grep -c '^test/.*\.exe$' "$out/chibicc/test.log") test programs, $(tail -n 1 "$out/chibicc/test.log")"
    ;;
  zstd)
    fresh zstd zstd-1.6.0.tar.gz
    d="$out/zstd/zstd-1.6.0"
    make -j4 -C "$d/programs" zstd >"$out/zstd/make.log" 2>&1 || { echo "zstd: make failed, see $out/zstd/make.log"; exit 1; }
    ours="$repo/apps/c/out/realworld/zstd/zstd/compress/native/root"
    [ -d "$ours" ] || { echo "zstd: no ctk-c run in $ours (realworld.ts run zstd first)"; exit 1; }
    rm -rf "$out/zstd/run" && mkdir -p "$out/zstd/run/tests/golden-compression"
    cp "$d/README.md" "$out/zstd/run/" && cp "$d/lib/zstd.h" "$out/zstd/run/"
    gc=(http huffman-compressed-larger large-literal-and-match-lengths PR-3517-block-splitter-corruption-test)
    for f in "${gc[@]}"; do cp "$d/tests/golden-compression/$f" "$out/zstd/run/tests/golden-compression/"; done
    (cd "$out/zstd/run" && "$d/programs/zstd" --single-thread -q -19 README.md zstd.h "${gc[@]/#/tests/golden-compression/}")
    same=0 n=0
    for f in README.md.zst zstd.h.zst "${gc[@]/#/tests/golden-compression/}"; do
      f=${f%.zst}.zst
      n=$((n + 1))
      if cmp -s "$out/zstd/run/$f" "$ours/$f"; then same=$((same + 1)); else echo "zstd: $f differs from ctk-c's"; fi
    done
    echo "zstd: the native CLI (--single-thread -19): $same/$n compressed files equal ctk-c's"
    [ "$same" = "$n" ]
    ;;
  *) echo "unknown: $w" >&2; exit 2 ;;
  esac
done
