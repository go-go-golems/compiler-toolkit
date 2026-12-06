#!/usr/bin/env bash
# 40-rw-ko.sh — LLVM -O2 pass knockouts on the real-world workloads (CTK-014): for each knockout (11-ko-pipeline.py
# names, plus `base`, the unedited pipeline through the same wrapper), 20-rw.sh builds the reference (clang wasm32 →
# our x86-64 backend; ctk-c's C library stays at -O2) and the native clang build through 10-ko-cc.py, then profiles
# both with callgrind on the small commands (CoreMark at CM_ITER=4000). The knockout's worth is its Ir over base's.
# Run on uu from the root of a synced worktree:
#   bash SCRIPTS/40-rw-ko.sh PIPES_DIR WORK_ROOT KO…      (PAR variants at a time, default 3)
#   bash SCRIPTS/40-rw-ko.sh --report WORK_ROOT           → WORK_ROOT/rw-ko.json, rw-ko.md
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
if [ "$1" = --report ]; then
  python3 -I - "$2" <<'PY'
import json, os, re, sys, math
root = sys.argv[1]
def total(p):
    try:
        for l in open(p):
            m = re.match(r'^\s*([\d,]+) \(100\.0%\)\s+PROGRAM TOTALS', l)
            if m: return int(m.group(1).replace(',', ''))
    except FileNotFoundError: return None
kos = sorted(d for d in os.listdir(root) if os.path.isdir(os.path.join(root, d, 'prof')))
ws = ['coremark', 'lua-fib', 'lua-spectral', 'lua-tables', 'lua-strings', 'speedtest1', 'quickjs', 'zlib']
res = {}
for e in ('ref', 'clang'):
    for k in kos:
        for w in ws:
            t, b = total(f'{root}/{k}/prof/{w}.{e}.txt'), total(f'{root}/base/prof/{w}.{e}.txt')
            res.setdefault(e, {}).setdefault(k, {})[w] = {'ir': t, 'ratio': round(t / b, 3) if t and b else None}
json.dump(res, open(f'{root}/rw-ko.json', 'w'), indent=1)
out = []
for e, title in (('ref', 'clang wasm32 → our x86-64 backend'), ('clang', 'clang native')):
    out += [f'### {title}: instructions relative to the full pipeline (callgrind Ir, whole run)', '', '| knockout | ' + ' | '.join(ws) + ' | geomean |', '|---|' + '---:|' * (len(ws) + 1)]
    rows = []
    for k in kos:
        rs = [res[e][k][w]['ratio'] for w in ws]
        ok = [r for r in rs if r]
        g = math.exp(sum(math.log(r) for r in ok) / len(ok)) if ok else 0
        rows.append((g, k, rs))
    for g, k, rs in sorted(rows, reverse=True):
        out.append(f'| {k} | ' + ' | '.join(f'{r:.3f}' if r else '–' for r in rs) + f' | **{g:.3f}** |')
    out.append('')
open(f'{root}/rw-ko.md', 'w').write('\n'.join(out) + '\n'); print('\n'.join(out))
PY
  exit 0
fi
pipes=$(cd "${1:?PIPES_DIR}" && pwd); root=$(mkdir -p "${2:?WORK_ROOT}" && cd "$2" && pwd); shift 2
one() {
  k=$1; w=$root/$k
  [ -e "$w/prof.done" ] && { echo "$k: done already"; return; }
  if KO_PIPELINE_FILE=$pipes/$k.txt CM_ITER=4000 JOBS=2 bash "$here/20-rw.sh" build "$w" > "$w.log" 2>&1 &&
     PROF_BUILDS="ref clang" JOBS=2 bash "$here/20-rw.sh" prof "$w" >> "$w.log" 2>&1; then touch "$w/prof.done"; echo "$k: ok"
  else echo "$k: FAILED (see $w.log)"; fi
}
export -f one; export here pipes root
printf '%s\n' "$@" | xargs -P "${PAR:-3}" -I{} bash -c 'one {}'
