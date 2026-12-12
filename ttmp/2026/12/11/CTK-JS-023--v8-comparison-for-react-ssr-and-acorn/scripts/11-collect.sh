#!/bin/bash
set -eu
s=$(realpath "$(dirname "$0")")
for name in r a; do
  until grep -q 'trace REPL ready' "$s/pinned/$name.join"; do sleep 2; done
  if [[ $name == r ]]; then
    bash "$s/09-query.sh" 39233 Row flushSubtree retryNode pushAttribute pushStartGenericElement renderElement
  else
    bash "$s/09-query.sh" 39234 pp.readWord1 pp.readWord pp.next pp.nextToken pp.skipSpace pp.finishToken visit
  fi
done
