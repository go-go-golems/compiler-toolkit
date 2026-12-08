#!/usr/bin/env bash
# 55-native-perf.sh — SQLite's speedtest1 and four Lua scripts in four builds, timed on uu (CTK-011 P5/P6, the user:
# "we do want native performance measurements"):
#   gcc      gcc -O2, native
#   clang    clang -O2, native
#   wasm-clang  clang --target=wasm32 -O2 with ctk-c's C library (the harness's reference build), compiled to x86-64 by
#            apps/wasm's backend and run by ctk-c's native WASI host
#   ctk-c    ctk-c -O1, the same backend and host
# For Lua, wasm-clang is a different build of Lua: the program lua-nothrow (apps/c/realworld/lua/nothrow.h: a Lua error
# aborts instead of unwinding), because clang has no setjmp for wasm32 without exception handling. A fifth column,
# ctk-c-nothrow, is ctk-c's build of that same source: compare wasm-clang with ctk-c-nothrow; ctk-c (Lua's setjmp) is
# the build that runs the test suite. The JSON says so in "notes".
# The same sources in all four otherwise: SQLite's amalgamation + test/speedtest1.c + our VFS (apps/c/realworld/sqlite/vfs.c,
# SQLITE_OS_OTHER, no threads, no extension loading), Lua 5.4.9's interpreter without luac.c and without
# LUA_USE_LINUX. Only the pinned official releases are built natively (allowed since the user's "you can build and run
# it, it's vetted source"), in their own directory under the third-party directory, never in the repository.
#
# Correctness first: every workload runs once in every build, untimed, and the outputs must agree (speedtest1 with
# --verify, its timing lines dropped); the harness also checks the wasm builds' runs (realworld.ts run). Then one timed
# run of everything under 19-uu-timed.sh (one lock, one reserved CPU): each command REPS times (default 3), the median
# and the minimum wall time, and the ratio of the medians to gcc's.
#
#   on the laptop:  17-uu.sh WORKTREE NAME bash ttmp/2026/12/06/CTK-011--*/scripts/55-native-perf.sh [OUT_STEM [LABEL]]
#   (17-uu.sh from the coordinator's worktree; NAME's copy needs node_modules: run `npm ci` there first)
# OUT_STEM defaults to ~/ctk-uu/results/perf-sqlite-lua: OUT_STEM.json (the results), .tsv (every run), .state.txt.
# LABEL (say, the commit: the copy on uu has no .git) goes into the JSON. REPS, SQ_SIZE (default 50) and CLANG override.
set -euo pipefail

if [ "${1:-}" = --timed ]; then # the timed part, inside 19-uu-timed.sh: --timed BUILD_DIR TSV REPS
  W=$2; tsv=$3; reps=$4
  : > "$tsv"
  while IFS=$'\t' read -r work build cmd; do
    for r in $(seq 1 "$reps"); do
      t0=$(date +%s%N)
      (cd "$W/run" && eval "$cmd") > /dev/null 2>&1 || { echo "failed: $work $build: $cmd" >&2; exit 1; }
      t1=$(date +%s%N)
      printf '%s\t%s\t%s\t%d\n' "$work" "$build" "$r" $(((t1 - t0) / 1000)) >> "$tsv"
    done
  done < "$W/commands.tsv"
  exit 0
fi

here=$(cd "$(dirname "$0")" && pwd)
repo=$(cd "$here/../../../../../.." && pwd)
tp=${CTK_THIRD_PARTY:-$repo/../_third_party}
out=${1:-$HOME/ctk-uu/results/perf-sqlite-lua}
reps=${REPS:-3}
CLANG=${CLANG:-clang}
SQ_SIZE=${SQ_SIZE:-50}
W=$tp/perf-sqlite-lua
n="node --conditions=ctk-source --stack-size=4000"
mkdir -p "$W/run" "$(dirname "$out")"
cd "$repo"

# 1. the archives (sha256 from the manifests) and the two wasm builds, checked by the harness on the native engine
# (it builds the native runtime and the WASI host too, since 50d64e8)
$n apps/c/realworld/realworld.ts run --engines native --programs speedtest1,lua,lua-nothrow --work "$W/rw" sqlite lua
host=$repo/apps/c/out/native/ctkc-wasi
for so in "$W/rw/sqlite/speedtest1/ctkc.so" "$W/rw/sqlite/speedtest1/ref.so" "$W/rw/lua/lua/ctkc.so" \
  "$W/rw/lua/lua-nothrow/ctkc.so" "$W/rw/lua/lua-nothrow/ref.so" "$host"; do
  [ -e "$so" ] || { echo "missing: $so" >&2; exit 1; }
done

# 2. the native builds
sq=$tp/sqlite-3.54.1
amal=$sq/0/sqlite-amalgamation-3540100
luasrc=$tp/lua-5.4.9/0/lua-5.4.9/src
for cc in gcc "$CLANG"; do
  name=${cc%%-*}
  echo "building with $cc ($($cc --version | head -1))"
  $cc -O2 -w -DSQLITE_OS_OTHER=1 -DSQLITE_THREADSAFE=0 -DSQLITE_OMIT_LOAD_EXTENSION=1 -I "$amal" \
    -o "$W/speedtest1-$name" "$sq/1/sqlite-src-3540100/test/speedtest1.c" "$amal/sqlite3.c" apps/c/realworld/sqlite/vfs.c -lm
  # shellcheck disable=SC2046
  $cc -O2 -w -std=gnu99 -o "$W/lua-$name" $(ls "$luasrc"/*.c | grep -v '/luac\.c$') -lm
done
cp apps/c/realworld/lua/bench/*.lua "$W/run/"

# 3. the commands: workload, build, command (run in $W/run; the wasm builds see it as their "/")
{
  for b in gcc clang; do printf 'speedtest1\t%s\t%s\n' "$b" "$W/speedtest1-$b --size $SQ_SIZE --memdb"; done
  printf 'speedtest1\twasm-clang\t%s\n' "$host --dir . $W/rw/sqlite/speedtest1/ref.so speedtest1 --size $SQ_SIZE --memdb"
  printf 'speedtest1\tctk-c\t%s\n' "$host --dir . $W/rw/sqlite/speedtest1/ctkc.so speedtest1 --size $SQ_SIZE --memdb"
  for s in "fib.lua 35" "spectral.lua 600" "tables.lua 400000" "strings.lua 200000"; do
    w=lua-${s%%.lua*}
    for b in gcc clang; do printf '%s\t%s\t%s\n' "$w" "$b" "$W/lua-$b $s"; done
    printf '%s\t%s\t%s\n' "$w" wasm-clang "$host --dir . $W/rw/lua/lua-nothrow/ref.so lua $s"
    printf '%s\t%s\t%s\n' "$w" ctk-c "$host --dir . $W/rw/lua/lua/ctkc.so lua $s"
    printf '%s\t%s\t%s\n' "$w" ctk-c-nothrow "$host --dir . $W/rw/lua/lua-nothrow/ctkc.so lua $s"
  done
} > "$W/commands.tsv"

# 4. correctness: one untimed run of each command; every build's output must equal gcc's
while IFS=$'\t' read -r work build cmd; do
  c=${cmd/ --size / --verify --size }
  (cd "$W/run" && eval "$c") 2>&1 | grep -vE '^ *[0-9]+ - .*\.\.\. *[0-9.]+s$|^ +TOTAL\.+ *[0-9.]+s$' > "$W/$work.$build.out" || true
  if [ "$build" != gcc ] && ! cmp -s "$W/$work.gcc.out" "$W/$work.$build.out"; then
    echo "$work: $build's output differs from gcc's" >&2
    diff "$W/$work.gcc.out" "$W/$work.$build.out" | head -5 >&2
    exit 1
  fi
  echo "checked $work $build: $(tail -1 "$W/$work.$build.out")"
done < "$W/commands.tsv"

# 5. the timed runs, all under one lock
bash "$HOME/ctk-uu/scripts/19-uu-timed.sh" "$out" bash "$here/55-native-perf.sh" --timed "$W" "$out.tsv" "$reps"

# 6. medians, minima and ratios to gcc as JSON
awk -F'\t' -v date="$(date -Is)" -v host="$(hostname)" -v label="${2:-}" \
  -v state="$(tr '\n' ' ' < "$out.state.txt" | sed 's/"/\\"/g')" -v gccv="$(gcc --version | head -1)" -v clangv="$($CLANG --version | head -1)" '
  { k = $1 SUBSEP $2; t[k, ++n[k]] = $4 / 1e6; if (!($1 in seenw)) { seenw[$1] = 1; ws[++nw] = $1 } if (!($2 in seenb)) { seenb[$2] = 1; bs[++nb] = $2 } }
  function med(k,   i, j, m, a, x) { m = n[k]; for (i = 1; i <= m; i++) a[i] = t[k, i]
    for (i = 2; i <= m; i++) { x = a[i]; for (j = i - 1; j >= 1 && a[j] > x; j--) a[j + 1] = a[j]; a[j + 1] = x }
    return m % 2 ? a[(m + 1) / 2] : (a[m / 2] + a[m / 2 + 1]) / 2 }
  function mn(k,   i, m) { m = t[k, 1]; for (i = 2; i <= n[k]; i++) if (t[k, i] < m) m = t[k, i]; return m }
  END {
    printf "{\n \"label\": \"%s\", \"date\": \"%s\", \"host\": \"%s\", \"gcc\": \"%s\", \"clang\": \"%s\",\n \"protocol\": \"19-uu-timed.sh, one reserved CPU; wall time of each process, %d runs each; median and minimum in seconds; ratio = median / gcc median\",\n \"state\": \"%s\",\n \"notes\": \"Lua: wasm-clang is lua-nothrow, a different build of Lua (nothrow.h: a Lua error aborts, no setjmp), because clang has no setjmp for wasm32 without exception handling; ctk-c-nothrow is the ctk-c build of the same source and is the one to compare with wasm-clang; ctk-c is Lua with its setjmp, as the test suite runs it. SQLite: the same source in all four builds (our VFS, SQLITE_OS_OTHER).\",\n \"workloads\": {\n", label, date, host, gccv, clangv, n[ws[1] SUBSEP bs[1]], state
    for (i = 1; i <= nw; i++) {
      g = med(ws[i] SUBSEP "gcc")
      printf "  \"%s\": {", ws[i]
      sep = ""
      for (j = 1; j <= nb; j++) { k = ws[i] SUBSEP bs[j]; if (!n[k]) continue
        printf "%s\"%s\": {\"median\": %.4f, \"min\": %.4f, \"ratio\": %.2f}", sep, bs[j], med(k), mn(k), med(k) / g; sep = ", " }
      printf "}%s\n", (i < nw ? "," : "")
    }
    printf " }\n}\n"
  }' "$out.tsv" > "$out.json"
cat "$out.json"
