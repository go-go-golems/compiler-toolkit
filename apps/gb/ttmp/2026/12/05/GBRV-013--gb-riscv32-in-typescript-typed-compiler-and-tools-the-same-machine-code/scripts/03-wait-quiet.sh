#!/bin/sh
# 03-wait-quiet.sh — waits until no benchmark timing is going on, then prints the time and exits 0. Run it right in
# front of every heavy command (`03-wait-quiet.sh && npm run golden`), not once for a series.
# Timing is going on while ~/.cache/ctk-timing.active exists (the timing agent marks each whole session with it) or a
# timing process runs (bench/run.ts, bench-native, bench-wazero; the shells of agents whose command line merely
# contains those words are not counted). QUIET: seconds without either, in a row, before going ahead (default 20).
QUIET=${1:-20}
busy() {
  [ -e "$HOME/.cache/ctk-timing.active" ] && return 0
  ps -eo args | grep -E 'bench/run.ts|bench-native|bench-wazero' | grep -v -E 'zsh -c|bash -c|grep|wait-quiet' >/dev/null
}
quiet=0
while [ "$quiet" -lt "$QUIET" ]; do
  if busy; then quiet=0; sleep 15; else quiet=$((quiet + 5)); sleep 5; fi
done
echo "no timing for ${QUIET} s: $(date +%T)"
