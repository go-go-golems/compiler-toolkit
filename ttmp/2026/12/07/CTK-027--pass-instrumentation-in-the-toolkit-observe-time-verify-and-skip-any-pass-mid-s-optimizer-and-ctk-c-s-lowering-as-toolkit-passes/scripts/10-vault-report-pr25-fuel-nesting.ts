// 10-vault-report-pr25-fuel-nesting.ts — how tk.instruments.fuel(n) counts when steps nest: ctk-c compiles scripts/01's
// program under fuel(n) for a few n, and a second instrument lists the changing pass steps that ran (indented by depth).
// mid's inliner is a module pass that runs simplify and tre on each caller inside itself: those nested steps use fuel
// before the inliner's own after() does, so `used` can exceed n and `last` names the inliner. Run from the repo root:
//   node --conditions=ctk-source ttmp/2026/12/07/CTK-027--*/scripts/10-vault-report-pr25-fuel-nesting.ts
import { tk } from '@go-go-golems/compiler-toolkit';
import type { PassDone } from '@go-go-golems/compiler-toolkit';
import { compile } from '@go-go-golems/ctk-c';

const src = `
static int sq(int x) { return x * x; }
int sum(int *a, int n) { int s = 0; for (int i = 0; i < n; i++) s += sq(a[i]) + a[0]; return s; }
int main(void) { int a[8] = {1,2,3,4,5,6,7,8}; return sum(a, 8); }
`;
for (const n of [0, 1, 2, 3, 5, 8]) {
  const f = tk.instruments.fuel(n);
  const log: string[] = [];
  const spy = {
    after: (e: PassDone) => {
      if ((e.kind === 'pass' || e.kind === 'module' || e.kind === 'rules') && e.changed)
        log.push(`${'  '.repeat(e.depth)}${e.name}${e.target && 'blocks' in e.target ? ' on ' + (e.target as { name: string }).name : ''}`);
    },
  };
  tk.instrument([f, spy], () => compile(src, '/t.c'));
  console.log(`n=${n}: used=${f.used} last=${JSON.stringify(f.last)} changing steps that ran: ${log.join(' | ')}`);
}
