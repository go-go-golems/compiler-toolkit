#!/usr/bin/env bash
# From the repository root, run with the usual ticket client. Collect the
# application counters behind the one-item Gate summaries. The suffix makes
# it possible to compare multiple independently submitted snapshots.
set -euo pipefail
gate=$1
request=$2
what=$3
dest=${4:-$(dirname "$0")/../sources}
[[ $request =~ ^r[0-9]+$ ]] || exit 2
record() {
  local arch=$1 suite=$2 lines=$3 file
  file="$dest/$request-$suite-$arch.txt"
  "$gate" log "$request" "cl/$suite@$arch" --tail "$lines" > "$file.partial"
  grep -q 'its items passed' "$file.partial"
  mv "$file.partial" "$file"
}
for arch in x64 arm64; do
  case $what in
    combined)
      for suite in asdf-ppcre-upstream asdf-native-ppcre-upstream asdf-native-ppcre-preload; do
        record "$arch" "$suite" 200
      done;;
    deploy)
      for suite in asdf-native-alexandria asdf-native-cl-ppcre asdf-native-events install-clean install-systems; do
        record "$arch" "$suite" 200
      done;;
    pressure)
      for suite in deployment churn-vm-cohort churn-native-cohort fault-native; do
        record "$arch" "$suite" 200
      done
      if [[ $arch == x64 ]]; then record "$arch" format 200; fi;;
    *) exit 2;;
  esac
done
