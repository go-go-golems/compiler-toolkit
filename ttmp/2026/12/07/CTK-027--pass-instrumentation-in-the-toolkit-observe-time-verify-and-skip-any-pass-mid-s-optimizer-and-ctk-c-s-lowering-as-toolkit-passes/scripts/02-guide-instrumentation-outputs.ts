// 02-guide-instrumentation-outputs.ts — the outputs packages/toolkit/docs/guide.md §14 (Instrumentation) shows, from
// the guide's own definitions (Mini, sum, licm, peephole). Run from the repo root:
//   node --conditions=ctk-source ttmp/2026/12/07/CTK-027--*/scripts/02-guide-instrumentation-outputs.ts
import { tk } from '@go-go-golems/compiler-toolkit';

const Mini: any = tk.ir('mini')
  .use(tk.frag.cfg, tk.frag.ssa)
  .op('const', { attrs: { value: 'i32' }, eval: (_, { value }) => value })
  .op('add', { args: 2, eval: ([a, b]) => (a + b) | 0 })
  .op('mul', { args: 2, eval: ([a, b]) => Math.imul(a, b) })
  .op('shl', { args: 2, eval: ([a, b]) => a << b })
  .op('lt', { args: 2, eval: ([a, b]) => +(a < b) });
function sum(mod: any) {
  return mod.fn('sum', ['n'], (b: any, n: any) => {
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
}
const licm = tk.pass('licm')
  .needs({ loops: tk.std.loops })
  .run((f, { loops }: any) => {
    for (const loop of loops.innermostFirst())
      if (loop.preheader)
        for (const v of loop.values())
          if (v.pure && v.args.every((a: any) => !loop.contains(a))) v.moveTo(loop.preheader);
  });
const isPow2 = (c: number) => c > 0 && (c & (c - 1)) === 0;
const peep = tk.rules('peephole', Mini)
  .rule('add-zero').match('add(x, const 0)').to(({ x }: any) => x)
  .rule('mul-one').match('mul(x, const 1)').to(({ x }: any) => x)
  .rule('mul-pow2').match('mul(x, const c)').when(({ c }: any) => isPow2(c))
    .to(({ x, c }: any, b: any) => b.shl(x, b.const(Math.log2(c))))
  .rule('const-right').match('add(const c, x)').when(({ x }: any) => !x.is('const'))
    .to(({ c, x }: any, b: any) => b.add(x, b.const(c)));
const peephole = tk.pass('peephole').rules(peep);

// --- the guide's examples
const O1 = tk.seq(tk.std.fold, peephole, tk.std.dce);
const program = () => {
  const mod = Mini.module();
  sum(mod);
  mod.fn('k', ['a'], (b: any, a: any) => b.ret(b.add(b.mul(a, b.const(8)), b.mul(b.const(2), b.const(3)))));
  return mod;
};

console.log('--- log');
const log: string[] = [];
const logger = {
  before: (e: any) => void log.push(`${'  '.repeat(e.depth)}${e.name} on ${e.target.name ?? 'the module'}`),
  after: (e: any) => void (log[log.length - 1] += e.changed ? ': changed' : ''),
};
tk.instrument(logger, () => program().apply(tk.seq(O1, licm)));
console.log(log.join('\n'));

console.log('--- time');
const t = tk.instruments.time();
const once = tk.pass('once').module(m => void m.apply(tk.fixpoint(O1)));
tk.instrument(t, () => program().apply(tk.seq(once, licm)));
console.log([...t.passes.values()].map(p => `${p.name}: runs ${p.runs}, changed ${p.changed}`).join('\n'));

console.log('--- trace');
const tr = tk.instruments.trace({ fns: ['k'] });
tk.instrument(tr, () => program().apply(tk.seq(O1, licm)));
for (const s of tr.steps) console.log(s.pass, s.changed, s.ir === undefined ? '' : '\n' + s.ir);

console.log('--- skip');
const skipped = tk.instrument(tk.instruments.skip(['peephole']), () => program().apply(O1));
console.log(String(skipped.fn('k')));

console.log('--- fuel');
const want = String(program().apply(tk.fixpoint(O1)).fn('k'));
for (let n = 0; ; n++) {
  const f = tk.instruments.fuel(n);
  const m = tk.instrument(f, () => program().apply(tk.fixpoint(O1)));
  console.log(n, f.last, String(m.fn('k')) === want);
  if (String(m.fn('k')) === want) break;
}

console.log('--- verify');
const breaks = tk.pass('breaks').run(f => {
  const c = f.values().find((v: any) => v.is('lt'));
  if (c) c.moveTo(f.entry, { before: f.entry.values()[0] });
});
try {
  tk.instrument(tk.instruments.verify(tk.std.verifySSA), () => program().apply(tk.seq(O1, breaks)));
} catch (e) {
  console.log(String(e));
}

console.log('--- provenance');
const m = program();
tk.instrument([], () => m.apply(O1));
console.log(m.fn('k').values().map((v: any) => `${v}  ${v.history().join('; ')}`).join('\n'));
