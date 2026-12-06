#!/usr/bin/env bash
# 27-code-size.sh — code size of the big dispatch functions (sqlite3VdbeExec, luaV_execute, JS_CallInternal) and of
# the whole program, per compiler and target (CTK-014; the coordinator: ctk-c's sqlite3VdbeExec is over 1.1 MB on RV32):
#   wasm body bytes (ctk-c, clang wasm32 -O2), our RV32 backend's instructions (24-code-size.ts), our x86-64 backend's
#   bytes (symbol sizes of 20-rw.sh's profiling .so), clang -O2 and gcc -O2 x86-64 (symbol sizes of the native builds),
#   clang-18 -O2 --target=riscv32 -march=rv32imafc -mabi=ilp32f (the one source file compiled alone, with ctk-c's C
#   library headers, as the reference build compiles it for wasm32).
# Run on uu from the root of a synced worktree, after 20-rw.sh build:
#   bash SCRIPTS/27-code-size.sh RW_WORK OUT_DIR       → OUT_DIR/code-size.json, code-size.md
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd); repo=$(cd "$here/../../../../../.." && pwd)
tp=${CTK_THIRD_PARTY:-$repo/../_third_party}
W=$(cd "${1:?RW_WORK}" && pwd); out=$(mkdir -p "${2:?OUT_DIR}" && cd "$2" && pwd)
n="node --conditions=ctk-source --stack-size=4000"
inc="-nostdlib -nostdinc -isystem $repo/apps/c/libc/include -isystem $repo/apps/c/include -w"
amal=$tp/sqlite-3.54.1/0/sqlite-amalgamation-3540100; luasrc=$tp/lua-5.4.9/0/lua-5.4.9/src; qj=$tp/quickjs-2026-06-04/quickjs-2026-06-04
rv="clang-18 --target=riscv32 -march=rv32imafc -mabi=ilp32f -O2 -c $inc"
$rv -I "$amal" -DSQLITE_OS_OTHER=1 -DSQLITE_THREADSAFE=0 -DSQLITE_OMIT_LOAD_EXTENSION=1 "$amal/sqlite3.c" -o "$out/sqlite3.rv32.o"
$rv -I "$luasrc" "$luasrc/lvm.c" -o "$out/lvm.rv32.o"
$rv -I "$qj" -fwrapv -D_GNU_SOURCE=1 '-DCONFIG_VERSION="2026-06-04"' "$repo/apps/c/realworld/quickjs/quickjs-wasm32.c" -o "$out/quickjs.rv32.o"
sym() { readelf -sW "$1" 2>/dev/null | awk -v f="$2" '$8 == f && $4 == "FUNC" { print $3; exit }'; }
text() { size -A "$1" 2>/dev/null | awk '$1 == ".text" { print $2 }'; }
for p in "speedtest1 sqlite3VdbeExec sqlite/speedtest1 sqlite3.rv32.o" "lua-nothrow luaV_execute lua/lua-nothrow lvm.rv32.o" "qjs JS_CallInternal quickjs/qjs quickjs.rv32.o"; do
  read -r prog fn dir obj <<< "$p"
  bin=${prog/lua-nothrow/lua}
  for b in ctkc ref; do
    $n "$here/24-code-size.ts" "$W/rw/$dir/$b.wasm" --names "$fn" --top 5 --json "$out/$prog.$b.rv32.json" > /dev/null 2> "$out/$prog.$b.rv32.err" || echo "24-code-size failed: $prog $b ($(tail -1 "$out/$prog.$b.rv32.err"))"
  done
  printf '%s\t%s\tx64-ours-ctkc\t%s\n' "$prog" "$fn" "$(sym "$W/so/$prog.ctkc.prof.so" "w.$fn")"
  printf '%s\t%s\tx64-ours-ref\t%s\n' "$prog" "$fn" "$(sym "$W/so/$prog.ref.prof.so" "w.$fn")"
  printf '%s\t%s\tx64-clang\t%s\n' "$prog" "$fn" "$(sym "$W/bin/$bin-clang" "$fn")"
  printf '%s\t%s\tx64-gcc\t%s\n' "$prog" "$fn" "$(sym "$W/bin/$bin-gcc" "$fn")"
  printf '%s\t%s\trv32-clang\t%s\n' "$prog" "$fn" "$(sym "$out/$obj" "$fn")"
  printf '%s\t(text)\tx64-ours-ctkc\t%s\n' "$prog" "$(text "$W/so/$prog.ctkc.so")"
  printf '%s\t(text)\tx64-ours-ref\t%s\n' "$prog" "$(text "$W/so/$prog.ref.so")"
  printf '%s\t(text)\tx64-clang\t%s\n' "$prog" "$(text "$W/bin/$bin-clang")"
done > "$out/code-size.tsv"
python3 -I - "$out" <<'EOF'
import json, os, sys, collections
out = sys.argv[1]
rows = [l.rstrip('\n').split('\t') for l in open(os.path.join(out, 'code-size.tsv'))]
res = collections.OrderedDict()
for prog, fn, k, v in rows:
    res.setdefault(prog, {}).setdefault(fn, {})[k] = int(v) if v else None
for prog in res:
    fn = [f for f in res[prog] if f != '(text)'][0]
    for b in ('ctkc', 'ref'):
        p = os.path.join(out, f'{prog}.{b}.rv32.json')
        if os.path.exists(p) and os.path.getsize(p):
            j = json.load(open(p)); f = (j['named'] or [{}])[0]
            res[prog][fn][f'wasm-{b}'] = f.get('wasmBytes'); res[prog][fn][f'rv32-ours-{b}-insts'] = f.get('rv32Insts')
            res[prog][fn][f'rv32-ours-{b}-bytes'] = f.get('rv32Bytes'); res[prog][fn][f'rv32-ours-{b}-frame'] = f.get('frame')
            res[prog]['(text)'][f'wasm-{b}'] = j['total']['wasmBytes']; res[prog]['(text)'][f'rv32-ours-{b}-insts'] = j['total']['rv32Insts']
json.dump(res, open(os.path.join(out, 'code-size.json'), 'w'), indent=1)
cols = ['wasm-ctkc', 'wasm-ref', 'x64-ours-ctkc', 'x64-ours-ref', 'x64-clang', 'x64-gcc', 'rv32-ours-ctkc-insts', 'rv32-ours-ref-insts', 'rv32-ours-ctkc-bytes', 'rv32-ours-ref-bytes', 'rv32-clang', 'rv32-ours-ctkc-frame', 'rv32-ours-ref-frame']
lines = ['| program | function | ' + ' | '.join(cols) + ' |', '|---|---|' + '---:|' * len(cols)]
for prog, fns in res.items():
    for fn, v in fns.items():
        lines.append(f'| {prog} | {fn} | ' + ' | '.join('' if v.get(c) is None else f'{v[c]:,}' for c in cols) + ' |')
open(os.path.join(out, 'code-size.md'), 'w').write('\n'.join(lines) + '\n')
print('\n'.join(lines))
EOF
