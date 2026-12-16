# Run from the repository root. Arguments are the two successful Gate job logs.
set -eu
out=$(dirname "$0")/../sources
awk -F '\t' 'BEGIN {print "id\tpacket"} $1=="VM-PACKET"{print $2 "\t" $3}' "$1" > "$out/ansi-vm-cl011.tsv"
awk -F '\t' '
  BEGIN {print "id\tgroup\trequested\tsetup\toutcome\tdetail\tpacket"}
  $1=="PACKET" {packet[$2]=$3}
  $1=="RESULT" {print $2 "\t" $3 "\t" $4 "\t" $5 "\t" $6 "\t" $7 "\t" packet[$2]}
' "$2" > "$out/ansi-vm-cl013.tsv"
grep -hE '^(CONTROLS |SUMMARY |VM-SUMMARY )' "$1" "$2" > "$out/ansi-summary.txt"
