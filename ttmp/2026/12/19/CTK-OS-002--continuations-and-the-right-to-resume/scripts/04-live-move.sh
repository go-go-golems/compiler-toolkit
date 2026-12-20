#!/usr/bin/env bash
# One process that moves between uu (x86-64) and bling (AArch64) while it runs natively on both. The home runs here; each
# node is this checkout's `courier node` on its machine, over ssh. The staged copies go away at the end.
#   bash 04-live-move.sh [run options…]      from the repository root; the transcript is what it prints
#   BLING_LIFE=1.2 bash 04-live-move.sh …    bling's node is killed after that many seconds
set -euo pipefail
uu=manuel@uu bling=manuel@bling.local
uu_dir=ctk-uu/courier-demo bling_dir=ctk-arm64/courier-demo
stage() { # what a node needs: the sources, the workspace links, and wabt, which the examples import
  rsync -a --delete --delete-excluded --exclude node_modules --exclude dist --exclude test --exclude corpus --exclude bench \
    package.json packages apps/wasm os/courier node_modules/wabt --relative "$1:$2/"
  rsync -a --links node_modules/@go-go-golems --relative "$1:$2/"
}
cleanup() { ssh -o BatchMode=yes $uu "rm -rf ~/$uu_dir" & ssh -o BatchMode=yes $bling "rm -rf ~/$bling_dir" & wait; }
trap cleanup EXIT
[ -z "$(git status --porcelain -- package.json packages apps/wasm os/courier)" ] || { echo "uncommitted sources: the transcript would name a commit that did not run" >&2; exit 1; }
ssh -o BatchMode=yes $uu "mkdir -p ~/$uu_dir" & ssh -o BatchMode=yes $bling "mkdir -p ~/$bling_dir" & wait
stage $uu $uu_dir & stage $bling $bling_dir & wait
node='node --conditions=ctk-source os/courier/src/cli.ts node --engine native'
echo "home: $(uname -m) $(hostname), courier at $(git rev-parse --short HEAD)"
node --conditions=ctk-source os/courier/src/cli.ts run os/courier/examples/wc.wat \
  --file /home/ada/log.txt=os/courier/examples/log.txt \
  --node uu="ssh -o BatchMode=yes $uu '. ~/ctk-uu/env && cd ~/$uu_dir && exec $node'" \
  --node bling="ssh -o BatchMode=yes $bling 'cd ~/$bling_dir && ${BLING_LIFE:+timeout -s KILL $BLING_LIFE} $node'" "$@" 2>&1
