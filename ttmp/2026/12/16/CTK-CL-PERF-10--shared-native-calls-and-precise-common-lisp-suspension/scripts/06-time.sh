#!/usr/bin/env bash
set -euo pipefail
here=$(dirname "$0")
case "$1" in
  clperf10-app*) exec bash "$here"/../../CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/52-time.sh "$1" "$2" "$3" "$here/06-app.py" ;;
  clperf10-returns*) exec bash "$here/05-time.sh" "$1" "$2" ;;
  *) echo 'Use clperf10-app or clperf10-returns with an optional suffix' >&2; exit 1 ;;
esac
