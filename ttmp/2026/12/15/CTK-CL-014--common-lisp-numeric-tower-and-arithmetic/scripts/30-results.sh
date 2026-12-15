# Postprocess a completed cl/numbers Gate job. No Lisp is evaluated here.
set -eu
out=$(dirname "$0")/../sources
{
  printf 'id\tgroup\thelpers\toutcome\tdetail\tsbcl\tvm\n'
  grep '^RESULT' "$1" | cut -f2-
} > "$out/numbers-results.tsv"
{
  printf 'id\torigin\tfile\thelper_names\tdependency\n'
  grep '^OUTSIDE' "$1" | cut -f2-
} > "$out/numbers-outside.tsv"
grep -E '^(TRAPS | +DIVIDE-BY-ZERO\)|WIRE |REFERENCE |SUMMARY |VM-WIRE |DIVISION )' "$1" > "$out/numbers-summary.txt"
awk -F '\t' '
  FNR == 1 {next}
  seen[$1]++ {print "Duplicate identity", $1; exit 1}
  {n++}
  END {if (n != 1443) {print "Incomplete inventory", n; exit 1}}
' "$out/numbers-results.tsv" "$out/numbers-outside.tsv"
