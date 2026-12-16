#!/usr/bin/env bash
# These are ASDF action counts, not timings. A success line from the
# upstream Lisp code and a completed ASDF TEST-OP are separate evidence.
set -euo pipefail
cd "$(dirname "$0")/../sources"
for log in 25-eager-*.txt.gz 28-native-full.txt 28-direct-*.txt.gz; do
  echo "$log"
  case "$log" in
    *.gz) gzip -dc "$log" ;;
    *) cat "$log" ;;
  esac | awk '
    /^r[0-9]+ cl\/asdf-/ { print $0 }
    /ASDF compile-op [^ ]+ done / { compiled++ }
    /ASDF load-op [^ ]+ done / { loaded++ }
    /Test: Running tests in file "perltestdata"/ { perl++ }
    /Test: Optimized test functions/ { character++ }
    /Test: Simple tests from file "simple"/ { simple++ }
    /All tests passed\./ { summaries++ }
    /ASDF test-op cl-ppcre\/test done / { child++ }
    /ASDF test-op cl-ppcre done / { parent++; report() }
    /FATAL ERROR:/ { report(); print $0 }
    /Post-load native invocations/ { print "Native invocation delta", $NF }
    function report() {
      print "Pass attempt", ++attempt, "compile", compiled+0, "load", loaded+0, \
            "Perl/character/simple starts", perl+0, character+0, simple+0, \
            "success summaries", summaries+0, "test/parent completions", child+0, parent+0
      compiled=loaded=perl=character=simple=summaries=child=parent=0
    }
  '
done
