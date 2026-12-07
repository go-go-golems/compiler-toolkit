#!/usr/bin/env bash
# 01-reproduce.sh — CTK-023's rungs from nothing to the report, downloads included: zstd 1.6.0 and xz 5.8.4 (rung 10),
# chibicc 90d1f7f (rung 7).
#
#   1. the repository's npm packages (npm ci, when node_modules is missing);
#   2. apps/c/realworld/realworld.ts all zstd xz chibicc: each archive downloaded into $CTK_THIRD_PARTY (default:
#      _third_party beside the repository), checked against the sha256 in its manifest (a wrong one is deleted and the
#      run stops), extracted (chibicc's ilp32.patch applied), built by ctk-c and by the reference (clang
#      --target=wasm32 + rust-lld, when there), run on the native engine (the reference too) and judged: the round
#      trips, the projects' own tests and test vectors, and the outputs against the reference's; the report goes to
#      apps/c/out/realworld/report.md;
#   3. 03-native-oracle.ts: every run again from gcc -O2 and clang -O2 builds run natively, compared with ctk-c's runs
#      (exit code, stdout, output files: the compressed bytes, chibicc's assembler text); various/native-oracle.tsv;
#   4. 02-native-tools.sh: the projects' own native builds and tests (xz's configure && make check, chibicc's make
#      test on the patched tree, zstd's CLI compressing what the harness's zstd run compressed, --single-thread).
#
#   scripts/01-reproduce.sh [realworld.ts options, e.g. --engines native,interp]
#
# Needs: node >= 22.18, npm, cc, gcc, clang, make, patch, curl, tar; a rustup toolchain's rust-lld for the reference
# build. The modules of ctk-c and of the reference run only in our engines, each run in a fresh directory it cannot
# leave; the native builds are of the pinned, sha256-checked releases only (CTK-011's rule), in $CTK_THIRD_PARTY/native.
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
repo="$(cd "$here/../../../../../.." && pwd)"
export CTK_THIRD_PARTY="${CTK_THIRD_PARTY:-$(dirname "$repo")/_third_party}"

cd "$repo"
[ -d node_modules ] || npm ci
cd apps/c
# the report on stdout is dropped: realworld.ts writes it to report.md and names the file on stderr
node --conditions=ctk-source --stack-size=4000 realworld/realworld.ts all zstd xz chibicc "$@" > /dev/null
node --conditions=ctk-source --stack-size=4000 "$here/03-native-oracle.ts" zstd xz chibicc
"$here/02-native-tools.sh"
