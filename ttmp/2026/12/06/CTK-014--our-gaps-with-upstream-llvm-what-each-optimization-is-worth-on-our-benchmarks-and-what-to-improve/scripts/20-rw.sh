#!/usr/bin/env bash
# 20-rw.sh — CTK-014's real-world workloads in four builds, profiled (callgrind) and timed (19-uu-timed.sh):
#   gcc    gcc -O2, native              clang  clang-18 -O2, native
#   ref    clang-18 --target=wasm32 -O2 with ctk-c's C library (the harness's reference build), compiled to x86-64 by
#          apps/wasm's backend, run by ctk-c's WASI host
#   ctkc   ctk-c (the harness's build), the same backend and host
# Workloads: CoreMark (2K performance run, ITERATIONS from CM_ITER), Lua 5.4.9 (fib, spectral, tables, strings; the
# wasm builds are lua-nothrow, as in CTK-011's 55-native-perf.sh), SQLite's speedtest1 (--memdb), QuickJS (the
# toolkit's test bundles, as in CTK-011's 62-quickjs-timing.sh) and zlib (roundtrip.c on zlib's README and deflate.c).
# Same sources in every build; the pinned releases are built natively only in WORK (allowed: vetted sources).
# QuickJS natively uses computed goto (DIRECT_DISPATCH 1, set by quickjs.c for the platform); the wasm builds use the
# switch (quickjs-wasm32.c): part of ref's gap to native there is dispatch, not the backend.
# Run on uu from the root of a synced worktree (17-uu.sh), with node_modules (npm ci):
#   bash SCRIPTS/20-rw.sh build WORK               the builds (WORK/bin, WORK/rw, WORK/so), the commands
#   bash SCRIPTS/20-rw.sh check WORK               every command once; each build's output must equal gcc's
#   bash SCRIPTS/20-rw.sh prof WORK [WORKLOAD…]    callgrind of the small commands: WORK/prof/W.B.{cg,txt}
#   bash SCRIPTS/20-rw.sh time WORK OUT_STEM [REPS]  the large commands under 19-uu-timed.sh; OUT_STEM.{tsv,json}
#   PROF_BUILDS (prof: only these builds), CLANG (default clang-18), CM_ITER (default 20000), KO_PIPELINE_FILE (clang and ref through 10-ko-cc.py; WORK must
#   be its own then), JOBS (default 8)
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
repo=$(cd "$here/../../../../../.." && pwd)
tp=${CTK_THIRD_PARTY:-$repo/../_third_party}
CLANG=${CLANG:-clang-18}
CM_ITER=${CM_ITER:-20000}
JOBS=${JOBS:-8}
VALGRIND=${VALGRIND:-$HOME/ctk-uu/bin/valgrind}
n="node --conditions=ctk-source --stack-size=4000"
cmd=${1:?build|check|prof|time}; W=$(mkdir -p "${2:?WORK}" && cd "$2" && pwd)
cd "$repo"

cm=$tp/coremark-1.01/coremark-1.01
zl=$tp/zlib-1.3.1/zlib-1.3.1
luasrc=$tp/lua-5.4.9/0/lua-5.4.9/src
sq=$tp/sqlite-3.54.1
amal=$sq/0/sqlite-amalgamation-3540100
qj=$tp/quickjs-2026-06-04/quickjs-2026-06-04
RW=apps/c/realworld
cc_for() { # the compiler of a native build: gcc, or clang (through 10-ko-cc.py with KO_PIPELINE_FILE)
  if [ "$1" = gcc ]; then echo gcc
  elif [ -n "${KO_PIPELINE_FILE:-}" ]; then echo "$here/10-ko-cc.py"  # one word: QuickJS puts $(CC) in a string
  else echo "$CLANG"; fi
}

build() {
  mkdir -p "$W/bin" "$W/so" "$W/run" "$W/manifests"
  [ -d node_modules ] || npm ci --no-audit --no-fund --loglevel=error > /dev/null  # (parallel builds share one copy)
  # the harness's builds; CoreMark with CM_ITER iterations (a copy of the manifests, the rest unchanged)
  cp -r $RW/. "$W/manifests/"
  python3 -I - "$W/manifests/coremark/manifest.json" "$CM_ITER" <<'EOF'
import json, sys
p, it = sys.argv[1], sys.argv[2]
m = json.load(open(p))
for prog in m['programs']:
    if prog['name'] == 'coremark-2k-performance': prog['defines']['ITERATIONS'] = it
json.dump(m, open(p, 'w'), indent=1)
EOF
  export KO_CLANG=$CLANG
  if [ -n "${KO_PIPELINE_FILE:-}" ]; then
    # the reference build through the knockout pipeline; ctk-c's C library stays at -O2 (as glibc does natively)
    export CLANG="$here/10-ko-cc.py" KO_SKIP_SRC=apps/c/libc
  fi
  if [ ! -e "$W/rw-build.done" ]; then # (a rerun after a later failure skips this long step)
    (cd apps/c && $n realworld/realworld.ts build --work "$W/rw" --manifests "$W/manifests" \
      --programs coremark-2k-performance,lua-nothrow,speedtest1,qjs,roundtrip coremark lua sqlite quickjs zlib) > "$W/rw-build.log" 2>&1 \
      || { tail -30 "$W/rw-build.log"; exit 1; }
    touch "$W/rw-build.done"
  fi
  CLANG=${KO_CLANG}
  for p in coremark/coremark-2k-performance lua/lua-nothrow sqlite/speedtest1 quickjs/qjs zlib/roundtrip; do
    for b in ctkc ref; do
      [ -n "${KO_PIPELINE_FILE:-}" ] && [ $b = ctkc ] && continue
      w=$W/rw/$p/$b.wasm; so=$W/so/${p#*/}.$b.so
      host=$($n "$here/14-wasm-so.ts" native "$w" "$so" | tail -1)
      python3 -I "$here/21-prof-so.py" "$w" "${so%.so}.s" "${so%.so}.prof.so" apps/c/out/native > /dev/null
    done
  done
  echo "$host" > "$W/host"
  # native builds
  for b in gcc clang; do
    c=$(cc_for $b)
    # the port's header with a 64-bit ee_ptr_int (20-coremark-native/; the port's own is wasm32's, 32 bits)
    $c -O2 -w -DTOTAL_DATA_SIZE=2000 -DPERFORMANCE_RUN=1 -DITERATIONS="$CM_ITER" -I "$here/20-coremark-native" -I "$cm" -I $RW/coremark \
      -o "$W/bin/coremark-$b" "$cm"/core_{list_join,main,matrix,state,util}.c $RW/coremark/core_portme.c
    # shellcheck disable=SC2046
    $c -O2 -w -std=gnu99 -o "$W/bin/lua-$b" $(ls "$luasrc"/*.c | grep -v '/luac\.c$') -lm
    $c -O2 -w -DSQLITE_OS_OTHER=1 -DSQLITE_THREADSAFE=0 -DSQLITE_OMIT_LOAD_EXTENSION=1 -I "$amal" \
      -o "$W/bin/speedtest1-$b" "$sq/1/sqlite-src-3540100/test/speedtest1.c" "$amal/sqlite3.c" $RW/sqlite/vfs.c -lm
    $c -O2 -w -DHAVE_UNISTD_H=1 -DHAVE_STDARG_H=1 -I "$zl" -o "$W/bin/roundtrip-$b" $RW/zlib/roundtrip.c \
      "$zl"/{adler32,compress,crc32,deflate,gzclose,gzlib,gzread,gzwrite,infback,inffast,inflate,inftrees,trees,uncompr,zutil}.c
    rm -rf "$W/qjs-$b"; cp -r "$qj" "$W/qjs-$b"
    if [ $b = gcc ]; then make -C "$W/qjs-$b" -j"$JOBS" qjs > "$W/qjs-$b.log" 2>&1
    else make -C "$W/qjs-$b" -j"$JOBS" CONFIG_CLANG=y CC="$c" HOST_CC="$CLANG" qjs > "$W/qjs-$b.log" 2>&1; fi
    cp "$W/qjs-$b/qjs" "$W/bin/qjs-$b"
  done
  # inputs: Lua's benchmark scripts, the toolkit's bundles (our code, checks off), zlib's README and deflate.c
  cp $RW/lua/bench/*.lua "$W/run/"
  (cd packages/toolkit && OUT="$W/run" QJS=true node scripts/quickjs-check.mjs > /dev/null 2>&1 || true)
  ls "$W"/run/{blocks,examples,more,types}.qjs.js > /dev/null
  cp "$zl/README" "$zl/deflate.c" "$W/run/"
  # the commands: workload, build, size (small: callgrind; large: timed), command line (in WORK/run)
  host=$(cat "$W/host")
  {
    for b in gcc clang ref ctkc; do
      case $b in
      gcc | clang) x() { echo "$W/bin/$1-$b"; } ;;
      ref | ctkc) x() { local so=$W/so/$2.$b.so; [ "${PROF:-}" ] && so=${so%.so}.prof.so; echo "$host --dir . $so $1"; } ;;
      esac
      for size in small large; do
        PROF=$([ $size = small ] && echo 1 || true)
        printf 'coremark\t%s\t%s\t%s\n' $b $size "$(x coremark coremark-2k-performance)"
        if [ $size = small ]; then s=("fib.lua 30" "spectral.lua 200" "tables.lua 100000" "strings.lua 50000"); else s=("fib.lua 35" "spectral.lua 600" "tables.lua 400000" "strings.lua 200000"); fi
        for a in "${s[@]}"; do printf 'lua-%s\t%s\t%s\t%s %s\n' "${a%%.lua*}" $b $size "$(x lua lua-nothrow)" "$a"; done
        printf 'speedtest1\t%s\t%s\t%s --size %s --memdb\n' $b $size "$(x speedtest1 speedtest1)" "$([ $size = small ] && echo 10 || echo 50)"
        if [ $size = small ]; then printf 'quickjs\t%s\t%s\t%s examples.qjs.js\n' $b $size "$(x qjs qjs)"
        else printf 'quickjs\t%s\t%s\t%s\n' $b $size "for f in blocks examples more types; do $(x qjs qjs) \$f.qjs.js || exit 1; done"; fi
        if [ $size = small ]; then printf 'zlib\t%s\t%s\t%s -n 20000 README\n' $b $size "$(x roundtrip roundtrip)"
        else printf 'zlib\t%s\t%s\t%s README deflate.c\n' $b $size "$(x roundtrip roundtrip)"; fi
      done
    done
  } > "$W/commands.tsv"
  echo "built: $(wc -l < "$W/commands.tsv") commands in $W/commands.tsv"
}

# a command's output without the lines that measure time
clean() { grep -vE '^ *[0-9]+ - .*\.\.\. *[0-9.]+s$|^ +TOTAL\.+ *[0-9.]+s$|^Total ticks|^Total time|^Iterations/Sec|^Compiler version|^CoreMark 1.0 :|^ERROR! Must execute|^Errors detected|^Correct operation|^Compiler flags|^Memory location|^Parallel|^zlib [0-9.]*, compile flags' || true; }

check() {
  fail=0
  while IFS=$'\t' read -r w b size c; do
    [ "$size" = small ] || continue
    c=${c/ --size / --verify --size }
    (cd "$W/run" && eval "$c") 2>&1 | clean > "$W/run/$w.$b.out"
    if [ "$b" != gcc ] && ! cmp -s "$W/run/$w.gcc.out" "$W/run/$w.$b.out"; then
      echo "$w: $b's output differs from gcc's"; diff "$W/run/$w.gcc.out" "$W/run/$w.$b.out" | head -5 || true; fail=1
    else echo "checked $w $b ($(wc -l < "$W/run/$w.$b.out") lines)"; fi
  done < "$W/commands.tsv"
  return $fail
}

prof() {
  mkdir -p "$W/prof"
  want=" ${*:-coremark lua-fib lua-spectral lua-tables lua-strings speedtest1 quickjs zlib} "
  awk -F'\t' '$3 == "small"' "$W/commands.tsv" | while IFS=$'\t' read -r w b size c; do
    [[ "$want" == *" $w "* ]] || continue
    [ -z "${PROF_BUILDS:-}" ] || [[ " $PROF_BUILDS " == *" $b "* ]] || continue
    echo "$w	$b	$c"
  done > "$W/prof/jobs.tsv"
  # shellcheck disable=SC2016
  xargs -P "$JOBS" -d '\n' -I{} bash -c '
    IFS=$'"'"'\t'"'"' read -r w b c <<< "$1"
    cd "$2/run" && eval "$3 --tool=callgrind --callgrind-out-file=$2/prof/$w.$b.cg $c" > /dev/null 2>&1
    callgrind_annotate --threshold=99.5 "$2/prof/$w.$b.cg" > "$2/prof/$w.$b.txt" 2>/dev/null
    echo "profiled $w $b: $(grep -m1 -E "PROGRAM TOTALS" "$2/prof/$w.$b.txt")"
  ' _ {} "$W" "$VALGRIND" < "$W/prof/jobs.tsv"
}

timed_part() { # inside 19-uu-timed.sh: timed_part TSV REPS
  tsv=$1; reps=$2; : > "$tsv"
  awk -F'\t' '$3 == "large"' "$W/commands.tsv" | while IFS=$'\t' read -r w b size c; do
    for r in $(seq 1 "$reps"); do
      t0=$(date +%s%N)
      (cd "$W/run" && eval "$c") > /dev/null 2>&1 || { echo "failed: $w $b: $c" >&2; exit 1; }
      t1=$(date +%s%N)
      printf '%s\t%s\t%s\t%d\n' "$w" "$b" "$r" $(((t1 - t0) / 1000)) >> "$tsv"
    done
  done
}

timed() {
  out=${1:?OUT_STEM}; reps=${2:-3}
  mkdir -p "$(dirname "$out")"
  bash "$HOME/ctk-uu/scripts/19-uu-timed.sh" "$out" bash "$here/20-rw.sh" --timed "$W" "$out.tsv" "$reps"
  python3 -I - "$out" <<'EOF'
import json, statistics, sys, collections
out = sys.argv[1]
t = collections.defaultdict(list)
for line in open(out + '.tsv'):
    w, b, r, us = line.split('\t'); t[(w, b)].append(int(us) / 1e6)
ws = list(dict.fromkeys(w for w, _ in t)); bs = list(dict.fromkeys(b for _, b in t))
res = {'protocol': '19-uu-timed.sh, one reserved CPU; wall time of each process; median and minimum in seconds; ratio = median / gcc median',
       'state': open(out + '.state.txt').read(), 'workloads': {}}
for w in ws:
    g = statistics.median(t[(w, 'gcc')])
    res['workloads'][w] = {b: {'median': round(statistics.median(t[(w, b)]), 4), 'min': round(min(t[(w, b)]), 4),
                               'max': round(max(t[(w, b)]), 4), 'runs': len(t[(w, b)]),
                               'ratio': round(statistics.median(t[(w, b)]) / g, 3)} for b in bs if (w, b) in t}
json.dump(res, open(out + '.json', 'w'), indent=1)
print('| workload | ' + ' | '.join(bs) + ' |'); print('|---|' + '---:|' * len(bs))
for w in ws: print(f'| {w} | ' + ' | '.join(f"{res['workloads'][w][b]['ratio']:.2f}" for b in bs) + ' |')
EOF
}

case $cmd in
build) build ;;
check) check ;;
prof) shift 2; prof "$@" ;;
time) timed "${3:-}" "${4:-3}" ;;
--timed) timed_part "$3" "$4" ;;
*) echo "usage: $0 build|check|prof|time WORK …" >&2; exit 2 ;;
esac
