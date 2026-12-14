#!/usr/bin/env bash
# Narrow a local Gate job log or "npm run -s gate -- log" output on stdin to
# the two applications of the whole-file oracle. Keep the checks mode.
set -eu
awk '
  /node-tests: checks-(on|off):/ {
    relevant = /test\/(chibi|nanopass)\.test\.ts/
    if (relevant) print
    next
  }
  relevant && (/Nanopass L[0-3] / || /events: .*midValues:/ || /Nanopass runs every/ || /#gate batch [0-9]/) {print}
'
