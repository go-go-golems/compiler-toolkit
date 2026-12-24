// Beyond the design doc's examples: the errors a pass author meets, and random programs that must compute the same
// before and after optimizing and lowering.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tk } from '@go-go-golems/compiler-toolkit';
import type { ModuleOf, ValueOf, ValueOfOp } from '@go-go-golems/compiler-toolkit';

const Mini = tk
  .ir('mini')
  .use(tk.frag.cfg, tk.frag.ssa)
  .op('const', { attrs: { value: 'i32' }, eval: (_, { value }) => value })
  .op('add', { args: 2, eval: ([a, b]) => (a + b) | 0 })
  .op('mul', { args: 2, eval: ([a, b]) => Math.imul(a, b) })
  .op('shl', { args: 2, eval: ([a, b]) => a << b })
  .op('lt', { args: 2, eval: ([a, b]) => +(a < b) });

const RV = tk
  .ir('rv32')
  .use(tk.frag.cfg, tk.frag.ssa, tk.frag.machine)
  .op('li', { attrs: { imm: 'i32' }, asm: 'li {d}, {imm}', eval: (_, { imm }) => imm })
  .op('addi', {
    args: 1,
    attrs: { imm: 'i12' },
    asm: 'addi {d}, {0}, {imm}',
    eval: ([a], { imm }) => (a + imm) | 0,
  })
  .op('add', { args: 2, asm: 'add {d}, {0}, {1}', eval: ([a, b]) => (a + b) | 0 })
  .op('mul', { args: 2, asm: 'mul {d}, {0}, {1}', eval: ([a, b]) => Math.imul(a, b) })
  .op('sll', { args: 2, asm: 'sll {d}, {0}, {1}', eval: ([a, b]) => a << b })
  .op('slli', {
    args: 1,
    attrs: { imm: 'u5' },
    asm: 'slli {d}, {0}, {imm}',
    eval: ([a], { imm }) => a << imm,
  })
  .op('slt', { args: 2, asm: 'slt {d}, {0}, {1}', eval: ([a, b]) => +(a < b) });

type MiniValue = ValueOf<typeof Mini>;
const constIn = (v: MiniValue, lo: number, hi: number): v is ValueOfOp<typeof Mini, 'const'> =>
  v.is('const') && v.value >= lo && v.value < hi;
const select = tk
  .lower(Mini, RV, 'select')
  .op('const', (v, b) => b.li(v.value))
  .op('add', (v, b, [x, y]) => {
    const k = v.arg(1);
    return constIn(k, -2048, 2048) ? b.addi(x, k.value) : b.add(x, y);
  })
  .op('mul', (v, b, [x, y]) => b.mul(x, y))
  .op('shl', (v, b, [x, y]) => {
    const k = v.arg(1);
    return constIn(k, 0, 32) ? b.slli(x, k.value) : b.sll(x, y);
  })
  .op('lt', (v, b, [x, y]) => b.slt(x, y));

const isPow2 = (c: number) => c > 0 && (c & (c - 1)) === 0;
const peephole = tk.pass('peephole').rules(
  tk
    .rules('peephole', Mini)
    .rule('add-zero')
    .match('add(x, const 0)')
    .to(({ x }) => x)
    .rule('mul-one')
    .match('mul(x, const 1)')
    .to(({ x }) => x)
    .rule('mul-pow2')
    .match('mul(x, const c)')
    .when(({ c }) => isPow2(c))
    .to(({ x, c }, b) => b.shl(x, b.const(Math.log2(c))))
    .rule('const-right')
    .match('add(const c, x)')
    .when(({ x }) => !x.is('const'))
    .to(({ c, x }, b) => b.add(x, b.const(c))),
);
const licm = tk
  .pass('licm')
  .needs({ loops: tk.std.loops })
  .run((f, { loops }) => {
    for (const loop of loops.innermostFirst())
      if (loop.preheader)
        for (const v of loop.values())
          if (v.pure && v.args.every(a => !loop.contains(a))) v.moveTo(loop.preheader);
  });
const O1 = tk.seq(tk.std.fold, peephole, tk.std.dce);
const O2 = tk.seq(tk.fixpoint(O1), licm, O1, tk.std.verifySSA);

function sum(mod: ModuleOf<typeof Mini>) {
  return mod.fn('sum', ['n'], (b, n) => {
    const entry = b.current,
      head = b.block('head'),
      body = b.block('body'),
      exit = b.block('exit');
    const zero = b.const(0);
    b.br(head).at(head);
    const i = b.phi().named('i'),
      s = b.phi().named('s');
    b.cbr(b.lt(i, n), body, exit).at(body);
    const i1 = b.add(i, b.const(1)).named('i1'),
      s1 = b.add(s, i).named('s1');
    b.br(head).at(exit).ret(s);
    i.incoming(entry, zero).incoming(body, i1);
    s.incoming(entry, zero).incoming(body, s1);
  });
}

test('verifySSA names what is wrong', () => {
  const mod = Mini.module();
  const f = sum(mod);
  f.apply(tk.std.verifySSA); // well formed
  f.values()
    .find(v => v.name === 'i1')!
    .moveTo(f.entry);
  assert.throws(() => f.apply(tk.std.verifySSA), {
    message:
      'verify-ssa: sum: 2 problems\n' +
      '  %i1 (add) in entry uses %i, which does not dominate it\n' +
      '  %i1 (add) in entry uses %5, which does not dominate it',
  });
});

test('a pass reads only the analyses it asked for', () => {
  const mod = Mini.module();
  sum(mod);
  // (in TypeScript the types refuse both: a pass's lambdas see only the analyses it asked for)
  // @ts-expect-error p asked for nothing
  const p = tk.pass('p').run((f, { loops }) => assert.equal(loops, undefined));
  const q = tk
    .pass('q')
    .needs({ loops: tk.std.loops })
    // @ts-expect-error q asked for loops, not lops
    .run((f, { lops, loops }) => {
      assert.equal(lops, undefined);
      assert.equal(loops, f.get(tk.std.loops)); // computed when read
    });
  if (!tk.checks()) {
    mod.apply(p).apply(q); // without checks, an analysis not asked for is undefined
    return;
  }
  assert.throws(() => mod.apply(p), {
    message: "pass p did not ask for 'loops': add it to .needs({ … }) (it needs: nothing)",
  });
  assert.throws(() => mod.apply(q), {
    message:
      "pass q did not ask for 'lops': did you mean 'loops'?: add it to .needs({ … }) (it needs: loops)",
  });
});

test('fixpoint stops a pass that never settles', () => {
  const mod = Mini.module();
  sum(mod);
  const flip = tk.pass('flip').each(v => v.is('add') && v.swapArgs());
  assert.throws(() => mod.apply(tk.fixpoint(flip, { max: 5 })), {
    message: 'fixpoint(flip) still changes the module after 5 rounds',
  });
});

test('the greedy driver stops rules that never settle', () => {
  const mod = Mini.module();
  sum(mod);
  const algebra = tk
    .rules('algebra', Mini)
    .rule('add-comm')
    .match('add(x, y)')
    .to(({ x, y }, b) => b.add(y, x));
  assert.throws(() => mod.apply(tk.pass('greedy').rules(algebra)), {
    message: 'greedy: the rules fired 10000 times in sum (the last was add-comm): they may not terminate',
  });
});

test("a rule's condition and replacement receive the matched value, whose attributes the bindings lack", () => {
  // an op with two attributes: a pattern can bind neither, so the rule reads them from the matched value
  const R = tk
    .ir('r')
    .use(tk.frag.cfg)
    .op('const', { attrs: { value: 'i32' }, eval: (_, { value }) => value })
    .op('clamp', { args: 1, attrs: { lo: 'i32', hi: 'i32' }, eval: ([x], { lo, hi }) => Math.max(lo, Math.min(x, hi)) });
  const seen: string[] = [];
  const narrow = tk
    .rules('narrow', R)
    .rule('clamp-clamp')
    .match('clamp(clamp(x))')
    .when((_, v) => (seen.push(v.kind), v.is('clamp')))
    .to(({ x }, b, v) => {
      const inner = v.arg(0);
      if (!v.is('clamp') || !inner.is('clamp')) return null;
      const outer = (n: number) => Math.max(v.lo, Math.min(n, v.hi));
      return b.clamp(x, { lo: outer(inner.lo), hi: outer(inner.hi) });
    });
  const mod = R.module();
  mod.fn('f', ['x'], (b, x) => b.ret(b.clamp(b.clamp(x, { lo: 0, hi: 10 }), { lo: 5, hi: 20 })));
  mod.apply(tk.seq(tk.pass('narrow').rules(narrow), tk.std.dce));
  assert.deepEqual(seen, ['clamp']);
  assert.equal(String(mod.fn('f').values('clamp')[0]), '%3 = clamp %x, lo=5, hi=10');
  assert.deepEqual([0, 7, 30].map(x => mod.run('f', [x])), [5, 7, 10]);
  // one clamp computes what the two did wherever their ranges lie: inside, across, below or above each other
  const limits = [0, 5, 10, 20, 30];
  const ranges = limits.flatMap(lo => limits.filter(hi => lo <= hi).map(hi => ({ lo, hi })));
  const inputs = limits.flatMap(n => [n - 1, n, n + 1]);
  for (const inner of ranges)
    for (const outer of ranges) {
      const two = R.module();
      two.fn('f', ['x'], (b, x) => b.ret(b.clamp(b.clamp(x, inner), outer)));
      const before = inputs.map(x => two.run('f', [x]));
      two.apply(tk.seq(tk.pass('narrow').rules(narrow), tk.std.dce));
      const where = `${inner.lo}..${inner.hi} inside ${outer.lo}..${outer.hi}`;
      assert.equal(two.fn('f').values('clamp').length, 1, where);
      assert.deepEqual(inputs.map(x => two.run('f', [x])), before, where);
    }
});

test('b.origin(...values): block parameters made next name them too', () => {
  const ir = tk.ir('p').use(tk.frag.edges).op('const', { attrs: { value: 'i32' } });
  const mod = ir.module();
  mod.fn('f', [], b => {
    const next = b.block('next');
    const one = b.const(1);
    b.jump(next.to(one, one)).at(next);
    const [x, y] = b.origin(one).params(next, 2);
    const [z] = b.origin().params(next, 1);
    b.ret(x);
    for (const p of [x, y]) assert.deepEqual(p.origin(), [one]);
    assert.deepEqual(z.origin(), []);
  });
});

test('b.origin(...values): a rebuilt value names the values it stands for, and its trace reaches the source', () => {
  const mod = Mini.module();
  const f = mod.fn('f', ['a', 'b'], (b, a, x) => {
    b.loc('f.js:1', 'return a * b + a');
    b.ret(b.add(b.mul(a, x), a));
  });
  // a pass rebuilds a + a*b as a*b + a (operands swapped): the new add stands for the old one
  const rebuild = tk.pass('swap').run(fn => {
    const add = fn.values('add')[0];
    const b = fn.builder(add).origin(add);
    const swapped = b.add(add.args[1], add.args[0]);
    b.origin();
    const fresh = b.const({ value: 0 });
    add.replaceWith(swapped);
    void fresh;
  });
  mod.apply(rebuild).apply(tk.std.dce);
  const swapped = f.values('add')[0];
  assert.equal(swapped.origin().length, 1);
  assert.equal(swapped.origin()[0].kind, 'add');
  // the rebuilt add (made by the pass), the add it stands for (built by the frontend), the source position
  assert.deepEqual(
    swapped.trace().rows.map(r => [r.ir, r.text, r.how]),
    [
      ['mini', '%4 = add %a, %2', 'swap'],
      ['mini', '%3 = add %2, %a', ''],
      ['source', 'return a * b + a', 'f.js:1'],
    ],
  );
  assert.equal(mod.run('f', [3, 4]), 15);
  // origin() forgets: a value built after it has no origin
  const other = mod.fn('g', ['a'], (b, a) => b.ret(b.origin(a).origin().add(a, a)));
  assert.equal(other.values('add')[0].origin().length, 0);
  assert.throws(() => f.builder().origin(1 as never), /origin\(…\) takes values, got number 1/);
});

test('as-patterns bind the values a pattern matches, inner ones included', () => {
  const mod = Mini.module();
  const g = mod.fn('g', ['a', 'b'], (b, a, x) => b.ret(b.add(b.mul(a, x), b.mul(a, x))));
  const seen: string[][] = [];
  const factor = tk
    .rules('factor', Mini)
    .rule('twice')
    .match('s@add(m@mul(x, y), n@mul(x, y))')
    .when(({ s, m, n }) => (seen.push([s.kind, m.kind, n.kind, `${m !== n}`]), m !== n))
    .to(({ m }, b) => b.shl(m, b.const(1)));
  g.apply(tk.pass('factor').rules(factor)).apply(tk.std.dce);
  assert.deepEqual(seen, [['add', 'mul', 'mul', 'true']]);
  assert.deepEqual([g.values('mul').length, g.values('add').length, g.values('shl').length], [1, 0, 1]);
  assert.equal(mod.run('g', [3, 5]), 30);

  // the same name twice is the same value
  const same = tk.rules('same', Mini).rule('r').match('s@add(m@mul, m@mul)').to(({ m }) => m);
  assert.deepEqual([...same.list[0].vars], ['s', 'm']);
  const h = mod.fn('h', ['a'], (b, a) => {
    const m = b.mul(a, a).named('m');
    b.ret(b.add(m, m));
  });
  const k = mod.fn('k', ['a'], (b, a) => b.ret(b.add(b.mul(a, a), b.mul(a, a))));
  mod.apply(tk.pass('same').rules(same));
  assert.equal(String(h.entry.terminator), 'ret %m');
  assert.equal(k.values('add').length, 1); // two muls, two values: no match

  // an as-name is a name, and an op pattern follows its @
  assert.throws(() => tk.rules('bad', Mini).rule('r').match('add@mul(x, y)'), {
    message: "pattern 'add@mul(x, y)': 'add@…' binds a name: 'add' is not one",
  });
  assert.throws(() => tk.rules('bad', Mini).rule('r').match('add(s@x, y)'), {
    message: "pattern 'add(s@x, y)': 's@…' needs an op pattern after the @",
  });
  assert.throws(() => tk.rules('bad', Mini).rule('r').match('a@b@add(x, y)'), {
    message: "pattern 'a@b@add(x, y)': 'a@b@…' binds two names to one value",
  });
});

test('a lowering refuses to be applied in place', () => {
  const mod = Mini.module();
  sum(mod);
  assert.throws(() => mod.apply(select), {
    message: 'select makes a new rv32 module: call .run(module), not apply',
  });
});

test('blocks with parameters (tk.frag.edges); values without a result take no id', () => {
  const H = tk
    .ir('h')
    .use(tk.frag.edges)
    .op('const', { attrs: { k: 'i32' }, eval: (_, { k }) => k })
    .op('add', { args: 2, eval: ([a, b]) => (a + b) | 0 })
    .op('lt', { args: 2, eval: ([a, b]) => +(a < b) })
    .op('store', {
      args: 2,
      attrs: { off: 'int' },
      effect: 'write',
      result: false,
      eval: (_, __, ctx) => void (ctx.stores = (ctx.stores ?? 0) + 1),
    })
    .op('call', {
      args: '*',
      attrs: { f: 'str', void: 'bool?' },
      effect: 'call',
      result: a => !a.void,
      eval: () => 0,
    });
  const mod = H.module();
  const f = mod.fn('sum', ['n'], (b, n) => {
    const head = b.block('head'),
      body = b.block('body'),
      exit = b.block('exit');
    const [i, s] = b.params(head, 2);
    const [r] = b.params(exit, 1);
    const zero = b.const(0);
    b.jump(head.to(zero, zero)).at(head);
    b.br(b.lt(i, n), body.to(), exit.to(s)).at(body);
    b.store(n, s, { off: 4 });
    b.jump(head.to(b.add(i, b.const(1)), b.add(s, i))).at(exit);
    b.ret(r);
  });
  const ctx: { stores?: number } = {};
  assert.equal(mod.run('sum', [10], ctx), 45);
  assert.equal(ctx.stores, 10);
  assert.equal(
    String(f),
    [
      'fn sum(%n) {',
      '  entry:',
      '    %4 = const 0',
      '    jump head(%4, %4)',
      '  head:',
      '    %1 = arg',
      '    %2 = arg',
      '    %5 = lt %1, %n',
      '    br %5, body(), exit(%2)',
      '  body:',
      '    store %n, %2, 4',
      '    %6 = const 1',
      '    %7 = add %1, %6',
      '    %8 = add %2, %1',
      '    jump head(%7, %8)',
      '  exit:',
      '    %3 = arg',
      '    ret %3',
      '}',
    ].join('\n'),
  );

  const g = mod.fn('pick', ['x'], (b, x) => {
    const a = b.block('a'),
      c = b.block('c'),
      d = b.block('d');
    b.switch(
      x,
      [
        [0, a.to()],
        [1, c.to(x)],
      ],
      d.to(),
    ).at(a);
    b.call(x, { f: 'log', void: true });
    b.ret(b.const(7)).at(c);
    const [y] = b.params(c, 1);
    b.ret(y).at(d);
    b.trap();
  });
  assert.equal(String(g.entry.terminator), 'switch %x [0 -> a(), 1 -> c(%x)], d()');
  assert.equal(String(g.block('a').values()[0]), 'call %x, f="log", void=true');
  assert.deepEqual([mod.run('pick', [0]), mod.run('pick', [1])], [7, 1]);
  assert.throws(() => mod.run('pick', [5]), { message: 'trap' });

  // a terminator of the IR's own, with two operands of its own and an edge per target: b.branch(kind, own, edges, attrs)
  const C = tk
    .ir('c')
    .use(tk.frag.edges)
    .op('const', { attrs: { value: 'i32' }, eval: (_, { value }) => value })
    .op('add', { args: 2, eval: ([a, b]) => (a + b) | 0 })
    .op('blt', { args: '*', attrs: { neg: 'bool?' }, terminator: true, control: ([a, b], _, __, v) => (a < b !== !!v.attrs.neg ? 0 : 1) });
  const cm = C.module();
  const loop = cm.fn('count', ['n'], (b, n) => {
    const head = b.block('head'),
      exit = b.block('exit');
    const [i] = b.params(head, 1);
    b.jump(head.to(b.const(0))).at(head);
    const i1 = b.add(i, b.const(1));
    b.branch('blt', [i1, n], [head.to(i1), exit.to()]).at(exit);
    b.ret(i1);
  });
  const blt = loop.block('head').terminator!;
  assert.deepEqual(blt.own.map(v => v.ref), ['%4', '%n']);
  assert.deepEqual(blt.edges.map(e => `${e.block.name}(${e.args.map(a => a.ref).join(', ')})`), ['head(%4)', 'exit()']);
  assert.equal(cm.run('count', [5]), 5);
  blt.setEdge(1, loop.block('exit').to());
  assert.deepEqual(blt.own.map(v => v.ref), ['%4', '%n']);
  cm.fn('neg', ['n'], (b, n) => {
    const t = b.block('t'),
      e = b.block('e');
    b.branch('blt', [n, b.const(3)], [t.to(), e.to(n)], { neg: true }).at(t);
    b.ret(b.const(100)).at(e);
    const [x] = b.params(e, 1);
    b.ret(x);
  });
  assert.deepEqual([cm.run('neg', [1]), cm.run('neg', [2]), cm.run('neg', [3]), cm.run('neg', [7])], [1, 2, 100, 100]);
  assert.throws(
    () => cm.fn('bad', ['n'], (b, n) => void b.branch('add', [n, n], [])),
    { message: 'branch: add is not a terminator of c' },
  );
  assert.throws(
    () => cm.fn('bad2', ['n'], (b, n) => void b.branch('blt', [n, n], [cm.fn('count').entry.to()])),
    /branch target entry is not a block of bad2/,
  );

  const t = f.entry.terminator!;
  t.setEdge(0, f.block('exit').to(f.params[0]));
  assert.equal(String(t), 'jump exit(%n)');
  assert.equal(mod.run('sum', [10]), 10);
  assert.deepEqual(t.history(), ['created by build', 'user: edge 0 set to exit']);
  assert.equal(f.values('const')[0].uses.length, 0); // the old edge's arguments lost their uses

  // a dead set goes together, whatever its order; a value used from outside the set stays
  const [, one, i1, s1] = f.block('body').values(); // store, const 1, add, add
  assert.throws(
    () => f.eraseAll([one, s1]),
    /%6 \(const\) is used by %7 \(add\), which is not erased with it/,
  );
  f.block('body').terminator!.setEdge(0, f.block('head').to(f.params[0], f.params[0]));
  assert.equal(f.eraseAll([one, i1, s1]), 3);
  assert.deepEqual(f.block('body').values().map(String), ['store %n, %2, 4', 'jump head(%n, %n)']);

  // replaceUses keeps the value (for a later dce); replaceWith erases it
  const st = f.block('body').values()[0]; // store %n, %2, 4
  const k = f.values('const')[0]; // %4 = const 0, unused since setEdge
  st.setArg(0, k);
  assert.equal(String(st), 'store %4, %2, 4');
  k.replaceUses(f.params[0]);
  assert.equal(String(st), 'store %n, %2, 4');
  assert.equal(k.uses.length, 0);
  assert.ok(f.values('const').includes(k));
  assert.match(k.history().pop()!, /uses moved to %n/);

  // module-level passes, and removing a function
  const drop = tk.pass('drop').module(m => m.remove('pick'));
  mod.apply(drop);
  assert.deepEqual(
    mod.fns.map(g => g.name),
    ['sum'],
  );
  assert.throws(() => f.apply(drop), /pass drop works on a module/);
});

// ------------------------------------------------------------------ fixes from the review of PR #3
test("dce keeps an expression graph's root", () => {
  const Arith = tk
    .ir('arith')
    .op('const', { attrs: { value: 'i32' }, eval: (_, { value }) => value })
    .op('add', { args: 2, eval: ([a, b]) => (a + b) | 0 });
  const b = Arith.builder();
  // the root has no users; dce used to erase it, then its operands, leaving fold nothing
  const r = b.add(b.const(1), b.const(2)).apply(tk.seq(tk.std.dce, tk.std.fold));
  assert.equal(r.erased, false);
  assert.equal(String(r), 'const 3');
  r.apply(tk.std.dce); // the operands fold left behind go; the root stays
  assert.deepEqual(r.fn.values().map(String), ['const 3']);
});

test('an analysis method taken out of its result checks freshness when called', () => {
  const mod = Mini.module();
  const f = sum(mod);
  const { dominates } = f.get(tk.std.dominators);
  const head = f.block('head');
  assert.equal(dominates(f.entry, head), true);
  f.addBlock('extra'); // a control-flow change: dominators (on: 'cfg') is stale
  if (!tk.checks()) return; // without checks, results are not guarded
  assert.throws(() => dominates(f.entry, head), {
    message:
      'dominators of sum is from revision 8, and sum is now at revision 9: call sum.get(dominators) again',
  });
  // an analysis whose result is itself a function
  const size = f.get(tk.analysis('size', fn => () => fn.size));
  assert.equal(size(), 11);
  f.values('const')[1].moveTo(f.entry);
  assert.throws(() => size(), {
    message: 'size of sum is from revision 21, and sum is now at revision 22: call sum.get(size) again',
  });
});

test('tk.choose per function keeps the cheapest alternative of each function', () => {
  const mod = Mini.module();
  mod.fn('p', ['x'], (b, x) => b.ret(b.add(x, b.const(0))));
  mod.fn('q', ['x'], (b, x) => b.ret(b.mul(x, b.const(1))));
  mod.fn('r', ['x'], (b, x) => b.ret(b.lt(x, x)));
  const same = (kind: 'add' | 'mul', unit: number) =>
    tk.pass(`${kind}-${unit}`).each(v => {
      if (v.is(kind) && v.arg(1).is('const', { value: unit })) v.replaceWith(v.arg(0));
    });
  const A = tk.seq(same('add', 0), tk.std.dce),
    B = tk.seq(same('mul', 1), tk.std.dce);
  const before = mod.snapshot();
  mod.apply(tk.choose([A, B], f => f.size, { per: 'fn' }));
  assert.deepEqual(
    mod.fns.map(f => [f.name, String(f.entry.terminator), f.module === mod]),
    [
      ['p', 'ret %x', true],
      ['q', 'ret %x', true],
      ['r', 'ret %1', true],
    ],
  );
  // each function's record; r costs the same either way, and a tie keeps the first alternative
  assert.deepEqual(
    mod.choices.map(c => [c.fn, c.picked === A.name ? 'A' : 'B', c.costs.map(k => k.cost)]),
    [
      ['p', 'A', [1, 3]],
      ['q', 'B', [3, 1]],
      ['r', 'A', [2, 2]],
    ],
  );
  assert.equal(String(mod.diff(before)), 'p  3 -> 1 values\n  choose: adopt 1\nq  3 -> 1 values\n  choose: adopt 1\nr  2 -> 2 values\n  choose: adopt 1');
  assert.throws(() => before.apply(tk.choose([A, B], f => f.size, { per: 'fn' })), {
    message: `snapshot ${before.label} is read-only: .clone() gives an editable copy`,
  });
  assert.throws(() => mod.adopt(before, ['s']), { message: "module has no function 's'" });
});

test('a snapshot cannot adopt: tk.choose on a snapshot throws and changes nothing', () => {
  const mod = Mini.module();
  sum(mod);
  const snap = mod.snapshot();
  const text = String(snap);
  // licm moves sum's const 1 out of the loop, so an adopted winner would change the snapshot's text
  assert.throws(() => snap.apply(tk.choose([licm, O1], m => m.size)), {
    message: `snapshot ${snap.label} is read-only: .clone() gives an editable copy`,
  });
  assert.equal(String(snap), text);
  assert.deepEqual([snap.choices.length, snap.log.length], [0, 0]);
  mod.apply(licm);
  assert.equal(String(mod.diff(snap)), 'sum  11 -> 11 values\n  licm: move 1'); // the baseline is intact
  mod.apply(tk.choose([licm, O1], m => m.size)); // an editable module still adopts
  assert.equal(mod.choices.length, 1);
});

// ------------------------------------------------------------------ random programs
function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** f(a, b): s = 0; for i < 6: s = s + E(i, a, b), E a random expression over i, a, b and constants */
function randomProgram(mod: ModuleOf<typeof Mini>, seed: number) {
  const r = rng(seed);
  const pick = <T>(xs: readonly T[]): T => xs[Math.floor(r() * xs.length)];
  return mod.fn('f', ['a', 'b'], (b, pa, pb) => {
    const entry = b.current,
      head = b.block('head'),
      body = b.block('body'),
      exit = b.block('exit');
    const zero = b.const(0),
      six = b.const(6);
    b.br(head).at(head);
    const i = b.phi(),
      s = b.phi();
    b.cbr(b.lt(i, six), body, exit).at(body);
    const pool = [i, pa, pb];
    for (let k = 0, n = 2 + Math.floor(r() * 8); k < n; k++) {
      const operand = () =>
        r() < 0.3 ? b.const(pick([0, 1, 2, 3, 4, 8, -1, 31, 33, 2047, 4096, 1 << 20])) : pick(pool);
      const x = operand(),
        y = operand();
      pool.push(b[pick(['add', 'mul', 'shl', 'lt'] as const)](x, y));
    }
    const s1 = b.add(s, pool[pool.length - 1]);
    const i1 = b.add(i, b.const(1));
    b.br(head).at(exit).ret(s);
    i.incoming(entry, zero).incoming(body, i1);
    s.incoming(entry, zero).incoming(body, s1);
  });
}

test('random programs compute the same after O2 and after lowering', () => {
  const inputs = [
    [0, 0],
    [1, 2],
    [-7, 5],
    [123456, -3],
    [0x7fffffff, 2],
  ];
  let shrunk = 0;
  for (let seed = 1; seed <= 300; seed++) {
    const mod = Mini.module();
    randomProgram(mod, seed);
    const want = inputs.map(x => mod.run('f', x));
    const opt = mod.clone().apply(O2);
    shrunk += mod.size - opt.size;
    const rv = select.run(opt).apply(tk.seq(tk.std.dce, tk.std.verifySSA));
    for (const [k, x] of inputs.entries()) {
      assert.equal(opt.run('f', x), want[k], `seed ${seed}, O2, f(${x})\n${mod}\n${opt}`);
      assert.equal(rv.run('f', x), want[k], `seed ${seed}, rv32, f(${x})\n${opt}\n${rv}`);
    }
    tk.std.asm(rv); // every rv32 value has a template
  }
  assert.ok(shrunk > 300, `O2 removed ${shrunk} values over 300 programs`);
});

test('a side table entry on a block follows the block through a clone and a lowering', () => {
  const cold = tk.attr<boolean>('cold');
  const note = tk.attr<string>('note');
  const mod = Mini.module();
  mod.fn('f', ['n'], (b, n) => {
    const slow = b.block('slow');
    const fast = b.block('fast');
    b.cbr(b.lt(n, b.const(0)), slow, fast).at(slow);
    b.ret(b.const(-1));
    b.at(fast);
    const two = b.const(2);
    note.set(two, 'a value');
    b.ret(b.add(n, two));
  });
  const blockOf = (f: { blocks: { name: string }[] }, name: string) => f.blocks.find(x => x.name === name)!;
  cold.set(blockOf(mod.fn('f'), 'slow'), true);
  const copy = mod.clone();
  assert.equal(cold.get(blockOf(copy.fn('f'), 'slow')), true);
  assert.equal(cold.has(blockOf(copy.fn('f'), 'fast')), false);
  assert.equal(note.get(copy.fn('f').values('const').find(v => v.value === 2)!), 'a value');
  const low = select.run(mod);
  assert.equal(cold.get(blockOf(low.fn('f'), 'slow')), true);
  assert.equal(cold.has(blockOf(low.fn('f'), 'fast')), false);
  // a value's entry stays with the value: the lowering made values of another IR
  assert.equal(low.fn('f').values().some(v => note.has(v)), false);
});

