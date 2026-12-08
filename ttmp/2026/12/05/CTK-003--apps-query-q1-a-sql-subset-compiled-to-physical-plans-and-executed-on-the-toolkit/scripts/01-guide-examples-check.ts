// 01-guide-examples-check.ts — runs the two docs/guide.md examples CTK-003 added (as-patterns in section 7, tk.choose
// per function in section 8) with the guide's own definitions, and prints what the guide's comments claim.
// Run from the worktree root: node --conditions=ctk-source ttmp/2026/12/05/CTK-003-*/scripts/01-guide-examples-check.ts
import { tk } from '@go-go-golems/compiler-toolkit';

const Mini = tk
  .ir('mini')
  .use(tk.frag.cfg, tk.frag.ssa)
  .op('const', { attrs: { value: 'i32' }, eval: (_, { value }) => value })
  .op('add', { args: 2, eval: ([a, b]) => (a + b) | 0 })
  .op('mul', { args: 2, eval: ([a, b]) => Math.imul(a, b) })
  .op('shl', { args: 2, eval: ([a, b]) => a << b })
  .op('lt', { args: 2, eval: ([a, b]) => +(a < b) });
const sum = (mod: any) =>
  mod.fn('sum', ['n'], (b: any, n: any) => {
    const entry = b.current, head = b.block('head'), body = b.block('body'), exit = b.block('exit');
    const zero = b.const(0);
    b.br(head).at(head);
    const i = b.phi().named('i'), s = b.phi().named('s');
    b.cbr(b.lt(i, n), body, exit).at(body);
    const i1 = b.add(i, b.const(1)).named('i1'), s1 = b.add(s, i).named('s1');
    b.br(head).at(exit).ret(s);
    i.incoming(entry, zero).incoming(body, i1);
    s.incoming(entry, zero).incoming(body, s1);
  });
const isPow2 = (c: number) => c > 0 && (c & (c - 1)) === 0;
const peep = tk.rules('peephole', Mini)
  .rule('add-zero').match('add(x, const 0)').to(({ x }) => x)
  .rule('mul-one').match('mul(x, const 1)').to(({ x }) => x)
  .rule('mul-pow2').match('mul(x, const c)').when(({ c }) => isPow2(c)).to(({ x, c }, b) => b.shl(x, b.const(Math.log2(c))))
  .rule('const-right').match('add(const c, x)').when(({ x }) => !x.is('const')).to(({ c, x }, b) => b.add(x, b.const(c)));
const peephole = tk.pass('peephole').rules(peep);
const licm = tk.pass('licm').needs({ loops: tk.std.loops }).run((f, { loops }) => {
  for (const loop of loops.innermostFirst())
    if (loop.preheader) for (const v of loop.values()) if (v.pure && v.args.every((a: any) => !loop.contains(a))) v.moveTo(loop.preheader);
});
const O1 = tk.seq(tk.std.fold, peephole, tk.std.dce);
const O2 = tk.seq(tk.fixpoint(O1), licm, O1);

// section 7: as-patterns
const mod = Mini.module();
const factor = tk.rules('factor', Mini)
  .rule('twice').match('s@add(m@mul(x, y), n@mul(x, y))').when(({ m, n }) => m !== n)
  .to(({ m }, b) => b.shl(m, b.const(1)));
const t = mod.fn('t', ['a', 'b'], (b, a, x) => b.ret(b.add(b.mul(a, x), b.mul(a, x))));
t.apply(tk.pass('factor').rules(factor)).apply(tk.std.dce);
console.log('run t', mod.run('t', [3, 5]));
try {
  tk.rules('oops', Mini).rule('r').match('add(s@x, y)');
} catch (e) {
  console.log(String(e));
}

// section 8: choose per function
const m4 = Mini.module();
sum(m4);
m4.fn('k', [], b => b.ret(b.mul(b.add(b.const(2), b.const(3)), b.const(4))));
m4.apply(tk.choose([O1, O2], f => f.size, { per: 'fn' }));
console.log(JSON.stringify(m4.choices.map(c => [c.fn, c.picked === O1.name ? 'O1' : 'O2', c.costs.map(k => k.cost)])));
