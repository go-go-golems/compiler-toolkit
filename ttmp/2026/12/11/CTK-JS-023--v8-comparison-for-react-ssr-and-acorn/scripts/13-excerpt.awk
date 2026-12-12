{ sub(/[[:space:]]+$/, "") }
/Scavenge / { if (!gc++) print NR, $0 }
/^\[bailout / { deopts++ }
/completed optimizing|^\[bailout / {
  if (/JSFunction (Row|pushStartGenericElement|pushStartInstance|pp.next|pp.readWord1|pp.skipSpace|visit) /) print NR, $0
}
END { print "Scavenge lines",gc,"bailout lines",deopts }
