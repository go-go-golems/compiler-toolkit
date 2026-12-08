#!/usr/bin/env bash
# 03-oracle.sh — CTK-019's oracle for rung 12, for each Freedoom demo:
#   1. the frames drawn from memory Doom never defined (02-overread-probe.sh: reads past a texture's or a sprite's data,
#      indexes out of bounds, composite holes whose bytes change with the zone's fill), written to
#      apps/c/realworld/doom/undefined/IWAD-DEMO.txt (frame numbers, one per line);
#   2. the gcc -O2 reference (01-reference.sh) run with -ctkskip on that list: its `final` digest and its `timed` line,
#      what the manifest's checks look for;
#   3. a second compiler as a sanity check: clang -O2 natively must give the same digest.
# Prints one line per demo: IWAD DEMO frames skipped final-digest timed-line; and writes them to $SUMMARY.
#   03-oracle.sh [IWAD:DEMO ...]   (default: the eight demos of freedoom1.wad and freedoom2.wad)
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
repo=$(git -C "$here" rev-parse --show-toplevel)
tp=${CTK_THIRD_PARTY:-$repo/../_third_party}
und=$repo/apps/c/realworld/doom/undefined
SUMMARY=${SUMMARY:-$here/../various/oracle.tsv}
mkdir -p "$und" "$(dirname "$SUMMARY")"
demos=("$@")
[ ${#demos[@]} -gt 0 ] || demos=(freedoom1:demo1 freedoom1:demo2 freedoom1:demo3 freedoom1:demo4 freedoom2:demo1 freedoom2:demo2 freedoom2:demo3 freedoom2:demo4)
"$here/02-overread-probe.sh" build >/dev/null
"$here/01-reference.sh" build >/dev/null
OUT=$tp/native/doom/clang CC=clang NOFLAGS=1 CFLAGS="-O2 -fwrapv" "$here/01-reference.sh" build >/dev/null
printf 'iwad\tdemo\tframes\tskipped\tfinal\ttimed\n' >"$SUMMARY"
for d in "${demos[@]}"; do
  iwad=${d%%:*} demo=${d##*:} name=${d/:/-}
  CTK_FILL=0 "$here/02-overread-probe.sh" run "$name-f0" "$iwad.wad" "$demo" >/dev/null
  CTK_FILL=255 "$here/02-overread-probe.sh" run "$name-f255" "$iwad.wad" "$demo" >/dev/null
  p=$tp/native/doom/probe
  { cat "$p/run-$name-f0/overreads.txt" "$p/run-$name-f255/overreads.txt"
    { diff <(grep "^frame " "$p/run-$name-f0/stdout") <(grep "^frame " "$p/run-$name-f255/stdout") || true; } | awk '/^</ { print $3 }'
  } | sort -n | uniq >"$und/$name.txt"
  "$here/01-reference.sh" run "$name-skip" "$iwad.wad" "$demo" -ctkskip "$und/$name.txt" >/dev/null
  OUT=$tp/native/doom/clang "$here/01-reference.sh" run "$name-skip" "$iwad.wad" "$demo" -ctkskip "$und/$name.txt" >/dev/null
  g=$tp/native/doom/gcc/run-$name-skip c=$tp/native/doom/clang/run-$name-skip
  final=$(grep '^final' "$g/stdout") timed=$(grep '^timed' "$g/stderr")
  [ "$final" = "$(grep '^final' "$c/stdout")" ] || { echo "$name: clang's digest $(grep '^final' "$c/stdout") differs from gcc's $final" >&2; exit 1; }
  printf '%s\t%s\t%s\t%s\t%s\t%s\n' "$iwad" "$demo" "$(echo "$final" | awk '{print $2}')" "$(wc -l <"$und/$name.txt")" "$final" "$timed" | tee -a "$SUMMARY"
done
