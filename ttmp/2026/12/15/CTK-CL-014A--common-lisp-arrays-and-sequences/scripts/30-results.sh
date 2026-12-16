# Postprocess a completed cl/ansi-sequences Gate job. No Lisp is evaluated.
set -eu
out=$(dirname "$0")/../sources
{
  printf 'id\tchapter\thistory\tfixtures\toutcome\tdetail\tsbcl\tvm\n'
  grep '^RESULT' "$1" | cut -f2-
} > "$out/30-results.tsv"
{
  printf 'id\tchapter\torigin\tfile\thelper_names\tfirst_dependency\n'
  grep '^OUTSIDE' "$1" | cut -f2-
} > "$out/30-outside.tsv"
grep -E '^(CHAPTER |PROBE |WIRE |TYPES |REFERENCE |SUMMARY |CONTROLS )' "$1" > "$out/30-summary.txt"
awk -F '\t' '
  FNR == 1 {next}
  seen[$1]++ {print "Duplicate identity", $1; exit 1}
  {counts[$2]++}
  END {
    if (counts["arrays"] != 1356 || counts["sequences"] != 3287) {
      print "Incomplete registration evidence", counts["arrays"], counts["sequences"]
      exit 1
    }
  }
' "$out/30-results.tsv" "$out/30-outside.tsv"
