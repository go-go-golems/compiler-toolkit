#!/usr/bin/env bash
set -euo pipefail
case "${4-service}" in
  service) driver=05-study.py ;;
  setup) driver=08-cost.py ;;
  *) printf 'expected service or setup\n' >&2; exit 1 ;;
esac
here=$(dirname "$0")
exec bash "$here/../../CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/52-time.sh" \
  "$1" "$2" "$3" "$here/$driver"
