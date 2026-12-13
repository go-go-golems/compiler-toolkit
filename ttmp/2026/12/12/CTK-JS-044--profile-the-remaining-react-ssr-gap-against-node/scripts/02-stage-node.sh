#!/usr/bin/env bash
# Collect the largest bodies from JS-041 plus representative element creation and output functions.
exec node --max-old-space-size=8192 --stack-size=4000 "$@" \
  flushSubtree retryNode renderElement renderNode renderWithHooks exports.createElement \
  Row pushStartGenericElement renderNodeDestructive
