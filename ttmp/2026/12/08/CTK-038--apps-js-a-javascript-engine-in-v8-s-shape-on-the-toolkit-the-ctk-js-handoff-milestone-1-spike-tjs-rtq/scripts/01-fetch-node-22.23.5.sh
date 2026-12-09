#!/usr/bin/env bash
# 01-fetch-node-22.23.5.sh — the node whose V8 (12.4.254.21) apps/js's bytecode table is for, the only node that can
# capture corpus listings (apps/js/src/capture.ts refuses any other). Downloads nodejs.org's official build into a cache
# outside the repository, checks it against the sha256 pinned here, and prints the bin directory to put first on PATH:
#
#   NODE22=$(ttmp/.../scripts/01-fetch-node-22.23.5.sh) && PATH=$NODE22:$PATH npm run corpus -w apps/js
#
# The sha256s are nodejs.org's SHASUMS256.txt for v22.23.5, read on 2026-12-08.
set -euo pipefail
VERSION=v22.23.5
case "$(uname -m)" in
  x86_64) ARCH=x64; SHA=cdeb8670a0c81f51b4dc4ac61919f9b1ad917b304bf8221eb939570663d240f8 ;;
  aarch64) ARCH=arm64; SHA=2babb9eb5264860d540849f4b064a6fbdebcdc323657d9d382ce23d313fd5e09 ;;
  *) echo "no pinned build for $(uname -m)" >&2; exit 1 ;;
esac
CACHE=${CTK_JS_NODE_CACHE:-$HOME/.cache/ctk-js}
NAME=node-$VERSION-linux-$ARCH
if [ ! -x "$CACHE/$NAME/bin/node" ]; then
  mkdir -p "$CACHE"
  curl -sfL -o "$CACHE/$NAME.tar.xz" "https://nodejs.org/dist/$VERSION/$NAME.tar.xz"
  echo "$SHA  $CACHE/$NAME.tar.xz" | sha256sum -c --quiet - >&2
  tar -xJf "$CACHE/$NAME.tar.xz" -C "$CACHE"
  rm "$CACHE/$NAME.tar.xz"
fi
"$CACHE/$NAME/bin/node" -e 'if (process.versions.v8 !== "12.4.254.21-node.57") { console.error("unexpected V8 " + process.versions.v8); process.exit(1) }'
echo "$CACHE/$NAME/bin"
