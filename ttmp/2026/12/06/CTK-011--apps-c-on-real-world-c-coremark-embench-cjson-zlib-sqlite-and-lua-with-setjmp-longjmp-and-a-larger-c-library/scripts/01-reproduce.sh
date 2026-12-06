#!/usr/bin/env bash
# 01-reproduce.sh — CTK-011's real-world campaign from nothing to the report, downloads included:
#
#   1. the repository's npm packages (npm ci, when node_modules is missing);
#   2. apps/c/realworld/realworld.ts all: each project's archives downloaded into $CTK_THIRD_PARTY (default:
#      _third_party beside the repository) and checked against the sha256 in its manifest (a wrong one is deleted and
#      the run stops), extracted, built by ctk-c and by the reference (clang --target=wasm32 + rust-lld, when there),
#      and run on interp, native and rv32emu (the reference on native); the report goes to
#      apps/c/out/realworld/report.md.
#
#   scripts/01-reproduce.sh [realworld.ts options and projects, e.g. --engines interp,native coremark zlib]
#
# Needs: node >= 22.18, npm, cc (native engine), curl, tar, unzip; clang and a rustup toolchain's rust-lld for the
# reference build (without them the reference is left out). wazero (go) only for --engines …,wazero. Downloaded code is never built by its own scripts and
# never run natively: ctk-c compiles it, and the modules run only in our engines and wazero, each run in a fresh
# directory it cannot leave.
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
repo="$(cd "$here/../../../../../.." && pwd)"
export CTK_THIRD_PARTY="${CTK_THIRD_PARTY:-$(dirname "$repo")/_third_party}"

cd "$repo"
[ -d node_modules ] || npm ci
cd apps/c
# the report on stdout is dropped: realworld.ts writes it to report.md and names the file on stderr
node --conditions=ctk-source --stack-size=4000 realworld/realworld.ts all "$@" > /dev/null
