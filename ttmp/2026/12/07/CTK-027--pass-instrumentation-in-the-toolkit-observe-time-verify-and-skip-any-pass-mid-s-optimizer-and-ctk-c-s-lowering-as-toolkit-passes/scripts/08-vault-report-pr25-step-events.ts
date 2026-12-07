// 08-vault-report-pr25-step-events.ts — every step ctk-c's compile of scripts/01's small program runs, as an instrument
// sees it (name, kind, target, depth, parent, changed, ms, self), in the order of the hooks, for the PR #25 vault report's
// nesting figure. Also: the same compile with tk.instruments.time(), printed. Run from the root of a tree with CTK-027:
//   node --conditions=ctk-source ttmp/2026/12/07/CTK-027--*/scripts/08-vault-report-pr25-step-events.ts > events.json
import { tk } from '@go-go-golems/compiler-toolkit';
import type { PassDone, PassEvent } from '@go-go-golems/compiler-toolkit';
import { compile } from '@go-go-golems/ctk-c';

const src = `
static int sq(int x) { return x * x; }
int sum(int *a, int n) { int s = 0; for (int i = 0; i < n; i++) s += sq(a[i]) + a[0]; return s; }
int main(void) { int a[8] = {1,2,3,4,5,6,7,8}; return sum(a, 8); }
`;
compile(src, '/t.c'); // warm up: the times below are of a second compile
type Row = { seq0: number; seq1: number; name: string; kind: string; target: string | null; depth: number; parent: string | null; changed?: boolean; ms?: number; self?: number };
const rows: Row[] = [];
const open = new Map<PassEvent, Row>();
let seq = 0;
const tname = (t: PassEvent['target']) => (t === null ? null : 'blocks' in t ? (t as { name: string }).name : 'module');
const rec = {
  before(e: PassEvent) {
    const r: Row = { seq0: seq++, seq1: -1, name: e.name, kind: e.kind, target: tname(e.target), depth: e.depth, parent: e.parent?.name ?? null };
    rows.push(r);
    open.set(e, r);
  },
  after(e: PassDone) {
    const r = open.get(e)!;
    r.seq1 = seq++;
    r.changed = e.changed;
    r.ms = +e.ms.toFixed(3);
    r.self = +e.self.toFixed(3);
  },
};
const t = tk.instruments.time();
tk.instrument([rec, t], () => compile(src, '/t.c'));
console.log(JSON.stringify({ rows, time: t.report() }, null, 1));
