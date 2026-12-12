#!/bin/bash
# Bound stages JSON to selected roots. recordStages still compiles the entire program.
case "$*" in
  *stages*react-ssr*) set -- "$@" flushSubtree retryNode pushAttribute pushStartGenericElement renderElement Row ;;
  *stages*acorn-parse*) set -- "$@" readWord1 nextToken skipSpace finishToken visit parseExprAtom Node ;;
esac
exec node --max-old-space-size=8192 --stack-size=4000 "$@"
