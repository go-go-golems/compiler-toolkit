// 03-rule-sets.ts: the rule sets in this repository, checked. The ops of apps/typed and apps/egraph get meanings here;
// the test apps/typed/test/meanings.test.ts keeps the first of them.
// From the root: node --conditions=ctk-source ttmp/2026/12/22/CTK-MEANING-001*/scripts/03-rule-sets.ts
import { checkOps, checkPass, checkRules } from '@go-go-golems/ctk-meaning';
import { Expr } from '../../../../../../apps/egraph/src/expr.ts';
import { equations } from '../../../../../../apps/egraph/src/rules.ts';
import { Typed } from '../../../../../../apps/typed/src/ir.ts';
import { divToShift, foldRules, simplifyRules } from '../../../../../../apps/typed/src/passes/basic.ts';

const two = (name: string) => ({ means: ({ i32 }: any, [x, y]: any) => i32[name](x, y) }), constant = { means: (_: any, __: any, { value }: any) => value };
const typed = {
  add: 'add', sub: 'sub', mul: 'mul', and: 'and', or: 'or', xor: 'xor', shl: 'shl', shr: 'shr_s', shru: 'shr_u',
  div: 'div_s', rem: 'rem_s', divu: 'div_u', remu: 'rem_u', eq: 'eq', ne: 'ne', lt: 'lt_s', gt: 'gt_s', le: 'le_s', ge: 'ge_s',
  ltu: 'lt_u', gtu: 'gt_u', leu: 'le_u', geu: 'ge_u',
};
for (const [op, name] of Object.entries(typed)) (Typed as any).extend(op, two(name));
(Typed as any).extend('eqz', { means: ({ i32 }: any, [x]: any) => i32.eqz(x) }).extend('const', constant);
(Expr as any).extend('const', constant).extend('add', two('add')).extend('mul', two('mul'));
(Expr as any).extend('twice', { means: ({ i32 }: any, [x]: any) => i32.mul(x, 2) }).extend('shift', { means: ({ i32 }: any, [x]: any) => i32.shl(x, 1) });

for (const set of [simplifyRules, foldRules, ...equations.map((e: any) => e.rules)]) {
  const start = performance.now(), report = checkRules(set as any), programs = report.results.reduce((n: number, r: any) => n + r.cases, 0);
  console.log(`${set.name}: ${report.results.length} rules, ${programs} programs, ${report.wrong.length} wrong, ${report.open.length} open, ${((performance.now() - start) / 1000).toFixed(1)} s`);
}
console.log(String(checkOps(Typed as any)));
const eighth = (Typed as any).module();
eighth.fn('eighth', ['x'], (b: any, x: any) => b.ret(b.div(x, b.const(8))));
console.log(String(checkPass(divToShift as any, eighth)));
