#!/bin/bash
# Bound stages JSON to selected roots. recordStages still compiles the entire program.
case "$*" in
  *stages*react-ssr*) set -- "$@" flushSubtree retryNode pushAttribute pushStartGenericElement renderElement Row ;;
  *stages*acorn-parse*) set -- "$@" pp.fullCharCodeAtPos 'pp$9.eat' pp.readWord pp.readWord1 pp.next pp.nextToken pp.skipSpace pp.finishToken visit 'pp$5.parseExprAtom' ;;
esac
exec node --max-old-space-size=8192 --stack-size=4000 "$@"
