# for each timed job dir since 2026-12-10: the label, when it started (status.json), when timed.sh measured ('before:'), and its end
cd ~/ctk-uu/gated/jobs
since=$(date -d 2026-12-10 +%s)
for d in *; do
  [ -f $d/job.json ] && [ -f $d/end.json ] && [ -f $d/status.json ] || continue
  grep -q 'timed.sh' $d/job.json || continue
  s=$(date -d "$(sed 's/.*"started":"\([^"]*\)".*/\1/' $d/status.json)" +%s)
  [ $s -gt $since ] || continue
  label=$(grep -o '"timed","[^"]*"' $d/job.json | cut -d'"' -f4)
  b=$(grep -m1 -o 'before: load.*' $d/log | grep -o '20[0-9][0-9]-[0-9-]*T[0-9:]*[-+][0-9:]*$')
  e=$(stat -c %Y $d/end.json)
  if [ -n "$b" ]; then bs=$(date -d "$b" +%s); echo "$d $label total=$((e-s)) build=$((bs-s)) measure=$((e-bs))"; else echo "$d $label total=$((e-s)) build=? measure=?"; fi
done
