#!/bin/sh
# Run from repo root. This analyzes old evidence, without executing a compiler.
set -eu
awk -F '\t' 'NR>1 { rows++; if ($7 ~ /^reader:/) {counts[$7]++; total++} }
  END { for (key in counts) print key, counts[key]; print "reader-related", total; print "registry", rows }' \
  ttmp/2026/12/13/CTK-CL-006--compile-common-lisp-strings-and-characters/sources/inventory.tsv | sort
