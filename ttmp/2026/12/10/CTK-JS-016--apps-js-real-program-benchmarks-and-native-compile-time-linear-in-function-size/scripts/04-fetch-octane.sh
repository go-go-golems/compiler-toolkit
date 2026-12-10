#!/usr/bin/env bash
# 04-fetch-octane.sh — CTK-JS-016: the Octane benchmark files the design's feasibility run uses, from the archived
# chromium/octane repository at a pinned commit, each checked against its sha256 (computed when pinned, 2026-12-10).
# A file whose sha256 differs is deleted and the script fails. Nothing downloaded is run by this script.
#
#   04-fetch-octane.sh [DIR]     DIR defaults to $CTK_THIRD_PARTY (else ../_third_party next to the repository)/ctk-js-016-octane-570ad1c
#
# Licences (from the files' headers; see the design doc §2): richards, splay: BSD-3 (V8 project); navier-stokes: MIT
# (Oliver Hunt) and BSD (V8); crypto: BSD-style (Tom Wu); deltablue: GPL-2.0-or-later (V8 project, after Maloney and
# Wolczko). LICENSE is the repository's BSD-3 licence.
set -euo pipefail
COMMIT=570ad1ccfe86e3eecba0636c8f932ac08edec517
HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$HERE/../../../../../.." && pwd)
DIR=${1:-${CTK_THIRD_PARTY:-$REPO/../_third_party}/ctk-js-016-octane-${COMMIT:0:7}}
mkdir -p "$DIR"
while read -r sum file; do
  out="$DIR/$file"
  if [ ! -f "$out" ] || [ "$(sha256sum "$out" | cut -d' ' -f1)" != "$sum" ]; then
    curl -sSfL -o "$out.part" "https://raw.githubusercontent.com/chromium/octane/$COMMIT/$file"
    got=$(sha256sum "$out.part" | cut -d' ' -f1)
    if [ "$got" != "$sum" ]; then rm -f "$out.part"; echo "$file: sha256 $got, expected $sum" >&2; exit 1; fi
    mv "$out.part" "$out"
  fi
done <<'SUMS'
cf853177951c6de1b17c029b66edf71f8b194cca1722339a7b5def4e8165aaaa LICENSE
1246a64a24b931158bf01c24640343259fa74b0226e73bad630bd1f686aa0fa7 richards.js
6c4784e82f3e8f5c18306d289653d08b17b38838f1bac16b38611d7318fa5a36 deltablue.js
27926de809451c60b0c49a4185c08f97081310d0db166a30c1d202fb656556a2 navier-stokes.js
f9a6a60d8f205908f5542ad1180abc1902dcdab3dcb4278017c5ce179ee123f7 splay.js
b01b6b3fe534327fdef05131162927bc5508f100a3208e185d0c5a4efb200a39 crypto.js
SUMS
echo "$DIR"
