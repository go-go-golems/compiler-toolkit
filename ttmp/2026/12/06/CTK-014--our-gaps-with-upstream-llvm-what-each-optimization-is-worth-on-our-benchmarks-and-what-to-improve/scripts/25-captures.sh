#!/usr/bin/env bash
# 25-captures.sh — trace-repl captures (go-go-golems/trace-repl, `trace-repl capture`) of the hot functions of the
# real-world workloads, compiled for wasm32 as the harness's reference build compiles them (ctk-c's C library headers,
# the manifests' defines), at -O2, every pass printing when it changed the function (--print changed), with remarks.
# These are the functions ctk-c loses most on (20-rw.sh prof); the captures show what LLVM's passes did to them.
# Run on uu from the root of a synced worktree, with trace-repl at $TRACE_REPL (default ~/ctk-uu/bin/trace-repl):
#   bash SCRIPTS/25-captures.sh OUTDIR [NAME…]      NAME: lua sqlite quickjs coremark zlib (default: all)
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
repo=$(cd "$here/../../../../../.." && pwd)
tp=${CTK_THIRD_PARTY:-$repo/../_third_party}
TR=${TRACE_REPL:-$HOME/ctk-uu/bin/trace-repl}
out=$(mkdir -p "${1:?OUTDIR}" && cd "$1" && pwd); shift
cd "$repo"
base="-mbulk-memory -nostdlib -nostdinc -isystem $repo/apps/c/libc/include -isystem $repo/apps/c/include -w"
cap() { # cap NAME SOURCE FUNCTIONS CFLAGS
  [ -e "$out/$1/manifest.json" ] && { echo "$1: exists"; return; }
  "$TR" capture "$2" -f "$3" -t wasm32 --print changed --cflags "$base $4" -o "$out/$1" --quiet --force > "$out/$1.log" 2>&1 \
    && echo "$1: $(du -sh "$out/$1" | cut -f1)" || { echo "$1: FAILED"; tail -5 "$out/$1.log"; }
}
want=" ${*:-lua sqlite quickjs coremark zlib} "
luasrc=$tp/lua-5.4.9/0/lua-5.4.9/src
[[ $want == *" lua "* ]] && cap lua "$luasrc/lvm.c" luaV_execute "-I $luasrc"
amal=$tp/sqlite-3.54.1/0/sqlite-amalgamation-3540100
[[ $want == *" sqlite "* ]] && cap sqlite "$amal/sqlite3.c" sqlite3VdbeExec "-I $amal -DSQLITE_OS_OTHER=1 -DSQLITE_THREADSAFE=0 -DSQLITE_OMIT_LOAD_EXTENSION=1"
qj=$tp/quickjs-2026-06-04/quickjs-2026-06-04
[[ $want == *" quickjs "* ]] && cap quickjs "$repo/apps/c/realworld/quickjs/quickjs-wasm32.c" JS_CallInternal "-I $qj -fwrapv -D_GNU_SOURCE=1 -DCONFIG_VERSION='\"2026-06-04\"'"
cm=$tp/coremark-1.01/coremark-1.01
[[ $want == *" coremark "* ]] && for f in core_state core_list_join core_matrix core_util; do
  fns=$(case $f in core_state) echo core_state_transition,core_bench_state ;; core_list_join) echo core_list_find,core_list_reverse,core_list_mergesort,cmp_idx,cmp_complex,core_bench_list ;;
        core_matrix) echo matrix_mul_matrix_bitextract,matrix_mul_matrix,matrix_mul_vect,matrix_add_const,matrix_sum,core_bench_matrix ;; core_util) echo crcu8,crcu16,crcu32,crc16 ;; esac)
  cap "coremark-$f" "$cm/$f.c" "$fns" "-I $cm -I $repo/apps/c/realworld/coremark -DTOTAL_DATA_SIZE=2000 -DPERFORMANCE_RUN=1 -DITERATIONS=20000"
done
zl=$tp/zlib-1.3.1/zlib-1.3.1
[[ $want == *" zlib "* ]] && cap zlib-deflate "$zl/deflate.c" longest_match,deflate_slow,fill_window "-I $zl -DHAVE_UNISTD_H=1 -DHAVE_STDARG_H=1" \
  && cap zlib-inflate "$zl/inffast.c" inflate_fast "-I $zl -DHAVE_UNISTD_H=1 -DHAVE_STDARG_H=1"
echo done
