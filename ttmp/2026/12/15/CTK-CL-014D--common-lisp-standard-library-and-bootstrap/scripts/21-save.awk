# Extract compact reproducible evidence without copying source into this ticket.
# awk -f scripts/21-save.awk GATE_JOB_LOG > sources/21-results.tsv
BEGIN {
  FS=OFS="\t"
  print "id","chapter","history","fixtures","outcome","detail","expected","vm"
}
$1=="ROW" {
  status=($4=="matched" ? "new" : $4)
  operation=($4=="matched" ? "match" : "*UNIVERSE* unavailable")
  print $2,"structures",status,$3,operation,"form-sha256=" $5,$6,$7
}
