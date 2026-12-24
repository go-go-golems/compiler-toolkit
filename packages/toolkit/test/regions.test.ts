// Regions: ops that own bodies. Building, printing, running, cloning, erasing, the passes that understand them, lowering
// a body several times, types, and text written from the outside in.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyValue } from '@go-go-golems/compiler-toolkit';

const same = ({ args }: AnyValue) => {
  if (args[0].type !== args[1].type) throw new TypeError(`${args[0].type} and ${args[1].type} do not mix`);
  return args[0].type;
};
const Sums = tk
  .ir('sums')
  .use(tk.frag.cfg, tk.frag.regions)
  .op('const', { attrs: { value: 'num', type: 'str' }, eval: (_, { value }) => value })
  .op('add', { args: 2, commutative: true, eval: ([a, b]) => a + b, type: same })
  .op('mul', { args: 2, commutative: true, eval: ([a, b]) => a * b, type: same })
  .op('load', { args: 2, speculate: false, eval: ([t, i]) => t[i], type: 'i32' })
  .op('store', { args: 2, effect: 'write', result: false, eval: ([t, x]) => void t.push(x) })
  .op('sum', {
    args: 1,
    regions: () => [['i32']],
    type: 'i32',
    eval: ([n], _a, _c, _v, [body]) => {
      let s = 0;
      for (let i = 0; i < n; i++) s += body(i)[0];
      return s;
    },
  })
  .op('when', {
    args: 1,
    regions: () => [[], []],
    type: v => v.regions![0].yields[0].type,
    eval: ([c], _a, _c, _v, [yes, no]) => (c ? yes() : no())[0],
  });

/** f(n, t) = sum over i of t[i] * (n + 2) + sum over j of i * j */
const example = () => {
  const m = Sums.module();
  m.fn('f', ['n', 't'], (b, n, t) => {
    const s = b.sum(n, (b, i) => {
      const k = b.add(n, b.const({ value: 2, type: 'i32' }));
      const inner = b.sum(n, (b, j) => b.mul(i, j));
      return b.add(b.mul(b.load(t, i), k), inner);
    });
    b.ret(s);
  }, { types: ['i32', 'table'] });
  return m;
};
const f = (n: number, t: number[]) => {
  let s = 0;
  for (let i = 0; i < n; i++) {
    let inner = 0;
    for (let j = 0; j < n; j++) inner += i * j;
    s += t[i] * (n + 2) + inner;
  }
  return s;
};

test('a body runs as often as its owner says', () => {
  const m = example();
  m.apply(tk.std.verifySSA);
  assert.equal(m.run('f', [4, [3, 1, 4, 1]]), f(4, [3, 1, 4, 1]));
  assert.throws(() => m.run('f', [4, [3, 1, 4, 1]], { fuel: 10 }), /out of fuel/);
});

test('regions print inside their owner, and a clone is the same program', () => {
  const m = example();
  const text = String(m);
  assert.match(text, /%2 = sum %n \{ \(%3\):\n      %4 = const value=2, type="i32"\n/);
  assert.match(text, /\n {6}%6 = sum %n \{ \(%7\):\n {8}%8 = mul %3, %7\n {8}yield %8\n {6}\}/);
  const c = m.clone();
  assert.equal(String(c), text);
  assert.equal(c.run('f', [3, [1, 2, 3]]), f(3, [1, 2, 3]));
  c.apply(tk.std.verifySSA);
  c.fn('f').values('mul')[0].op; // values() reaches into regions
  assert.equal(m.fn('f').values('mul').length, 2);
  assert.equal(m.fn('f').values('sum')[1].block!.owner, m.fn('f').values('sum')[0]);
});

test('erasing an owner erases what it owns', () => {
  const m = Sums.module();
  const fn = m.fn('g', ['n'], (b, n) => {
    b.sum(n, (b, i) => b.sum(i, (b, j) => b.add(j, n)));
    b.ret(n);
  }, { types: ['i32'] });
  const inside = fn.values('add')[0];
  fn.apply(tk.std.dce);
  assert.equal(fn.values().length, 1);
  assert.ok(inside.erased);
  assert.equal(fn.params[0].uses.length, 1); // only ret is left
});

test('an owner with an effect inside is not pure', () => {
  const m = Sums.module();
  const fn = m.fn('g', ['n', 't'], (b, n, t) => {
    b.sum(n, (b, i) => {
      b.store(t, i);
      return i;
    });
    b.ret(n);
  });
  fn.apply(tk.std.dce);
  const out: number[] = [];
  m.run('g', [3, out]);
  assert.deepEqual(out, [0, 1, 2]);
});

test('cse shares with the regions below, not with those beside', () => {
  const m = Sums.module();
  const fn = m.fn('g', ['n'], (b, n) => {
    const two = () => ({ value: 2, type: 'i32' });
    const a = b.add(n, b.const(two()));
    const x = b.sum(n, (b, i) => b.mul(b.add(b.const(two()), n), i)); // the same as a, turned round
    const y = b.sum(n, (b, i) => b.mul(i, i));
    const z = b.sum(n, (b, i) => b.mul(i, i));
    b.ret(b.add(b.add(a, x), b.add(y, z)));
  }, { types: ['i32'] });
  const before = m.run('g', [5]);
  fn.apply(tk.std.cse).apply(tk.std.dce).apply(tk.std.verifySSA);
  assert.equal(fn.values('const').length, 1);
  assert.equal(fn.values('add').length, 4);
  assert.equal(fn.values('sum').length, 3);
  assert.equal(m.run('g', [5]), before);
});

test('cse keeps 0 and -0 apart', () => {
  const m = Sums.module();
  const fn = m.fn('g', [], b => b.ret(b.add(b.const({ value: 0, type: 'f64' }), b.const({ value: -0, type: 'f64' }))));
  fn.apply(tk.std.cse);
  assert.equal(fn.values('const').length, 2);
});

test('hoist moves what does not depend on the loop, as far as it can', () => {
  const m = example();
  const fn = m.fn('f');
  fn.apply(tk.std.hoist).apply(tk.std.verifySSA);
  const outer = fn.values('sum')[0];
  assert.deepEqual(fn.entry.values().map(v => v.kind), ['const', 'add', 'sum', 'ret']);
  assert.ok(outer.regions![0].values().some(v => v.kind === 'load')); // speculate: false
  assert.equal(m.run('f', [4, [3, 1, 4, 1]]), f(4, [3, 1, 4, 1]));
});

test('hoist moves a whole loop that depends on nothing around it', () => {
  const m = Sums.module();
  const fn = m.fn('g', ['n'], (b, n) => b.ret(b.sum(n, (b, i) => b.add(i, b.sum(n, (b, j) => b.mul(j, n))))), { types: ['i32'] });
  const before = m.run('g', [4]);
  fn.apply(tk.std.hoist).apply(tk.std.verifySSA);
  assert.deepEqual(fn.entry.values().map(v => v.kind), ['sum', 'sum', 'ret']);
  assert.equal(m.run('g', [4]), before);
});

test('fold gives constants of a typed IR their type', () => {
  const m = Sums.module();
  const fn = m.fn('g', [], b => b.ret(b.add(b.const({ value: 2, type: 'f32' }), b.const({ value: 3, type: 'f32' }))));
  fn.apply(tk.std.fold).apply(tk.std.dce);
  assert.deepEqual(fn.values('const').map(v => [v.attrs.value, v.type]), [[5, 'f32']]);
});

test('types: mixing them is an error where it happens', () => {
  const m = Sums.module();
  assert.throws(
    () => m.fn('g', [], b => b.ret(b.add(b.const({ value: 1, type: 'f32' }), b.const({ value: 1, type: 'f64' })))),
    /f32 and f64 do not mix/,
  );
  m.fn('h', ['c'], (b, c) => {
    const w = b.when(c, b => b.const({ value: 1, type: 'f32' }), b => b.const({ value: 2, type: 'f32' }));
    assert.equal(w.type, 'f32');
    b.ret(w);
  });
  assert.equal(m.run('h', [false]), 2);
});

test('a value of a region cannot be used outside', () => {
  const m = Sums.module();
  assert.throws(
    () =>
      m.fn('g', ['n'], (b, n) => {
        let leak: any;
        b.sum(n, (_b, i) => (leak = i));
        b.ret(leak);
      }),
    /is in a region of %1 \(sum\): it cannot be used outside/,
  );
  assert.throws(() => Sums.module().fn('g', ['n'], (b, n) => b.ret((b as any).sum(n))), /sum takes 1 region .* got 0/);
});

test('verifySSA sees a value moved out of its scope', () => {
  const m = example();
  const fn = m.fn('f');
  const mul = fn.values('mul')[0];
  mul.moveTo(fn.entry, { before: fn.values('sum')[0] });
  assert.throws(() => fn.apply(tk.std.verifySSA), /not visible there|does not dominate/);
});

const Plain = tk
  .ir('plain')
  .use(tk.frag.cfg)
  .op('const', { attrs: { value: 'num', type: 'str' }, eval: (_, { value }) => value })
  .op('add', { args: 2, eval: ([a, b]) => a + b })
  .op('mul', { args: 2, eval: ([a, b]) => a * b })
  .op('load', { args: 2, eval: ([t, i]) => t[i] });

test('lowering: a body can be lowered many times', () => {
  const unroll = tk
    .lower(Sums, Plain)
    .same('const', 'add', 'mul', 'load')
    .op('sum', (v, b, _args, _blocks, inner) => {
      let s: any = b.const({ value: 0, type: 'i32' });
      for (let i = 0; i < 3; i++) s = b.add(s, inner.body(v.regions![0], b, [b.const({ value: i, type: 'i32' })])[0]);
      return s;
    });
  const m = unroll.run(example());
  assert.equal(m.fn('f').values('mul').length, 3 + 9);
  assert.equal(m.run('f', [3, [5, 6, 7]]), f(3, [5, 6, 7]));
  const products = m.fn('f').values('mul');
  const last = products[products.length - 1];
  assert.match(String(last.trace()), /plain .* = mul .*\nsums .* = mul/); // where it came from
});

test('lowering: same copies regions, and a value may become any object', () => {
  const copy = tk.lower(Sums, Sums).same('const', 'add', 'mul', 'load', 'sum').run(example());
  assert.equal(copy.run('f', [4, [3, 1, 4, 1]]), f(4, [3, 1, 4, 1]));
  // every number with twice its value
  const pairs = tk
    .lower(Sums, Plain)
    .op('const', (v, b) => ({ x: b.const({ ...v.attrs }), twice: b.const({ value: 2 * v.attrs.value, type: 'i32' }) }))
    .op('add', (_v, b, [p, q]: any[]) => ({ x: b.add(p.x, q.x), twice: b.add(p.twice, q.twice) }))
    .op('ret', (_v, b, [p]: any[]) => void b.ret(p.twice));
  const m = Sums.module();
  m.fn('g', [], b => b.ret(b.add(b.const({ value: 3, type: 'i32' }), b.const({ value: 4, type: 'i32' }))));
  assert.equal(pairs.run(m).run('g'), 14);
});

test('emit writes loops from the outside in', () => {
  const js = tk
    .emit(Sums)
    .op('const', v => String(v.attrs.value))
    .op('add', (_, [a, b]) => `${a} + ${b}`)
    .op('mul', (_, [a, b]) => `${a} * ${b}`)
    .op('load', (_, [t, i]) => `${t}[${i}]`)
    .op('sum', (v, [n], out) => {
      const [s, i] = [out.fresh('s'), out.fresh('i')];
      out.line(`let ${s} = 0;`);
      out.line(`for (let ${i} = 0; ${i} < ${n}; ++${i}) {`);
      out.indented(() => out.line(`${s} += ${out.body(v.regions![0], [i])[0]};`));
      out.line('}');
      return s;
    })
    .op('ret', (_, [x], out) => out.line(`return ${x};`))
    .inline((v, text) => v.kind === 'const' || v.kind === 'sum' || /^\w+$/.test(text));
  const text = js.run(example().fn('f'), ['n', 't']);
  const shadow = js.run(example().fn('f'), ['i0', 'v5'], '');
  assert.equal(new Function('i0', 'v5', shadow)(4, [3, 1, 4, 1]), f(4, [3, 1, 4, 1]));
  assert.match(text, /for \(let i0 = 0; i0 < n; \+\+i0\) \{\n {4}const v5 = n \+ 2;/);
  assert.equal(new Function('n', 't', text)(4, [3, 1, 4, 1]), f(4, [3, 1, 4, 1]));
});

test('one case of a lowering can serve several ops', () => {
  const seen: string[] = [];
  const lower = tk.lower(Sums, Sums).same('const', 'load', 'sum');
  lower.op(['add', 'mul'], (v, b, [x, y]) => {
    seen.push(v.kind);
    return v.kind === 'add' ? b.add(x, y) : b.mul(x, y);
  });
  const m = example();
  assert.equal(String(lower.run(m)), String(m));
  assert.ok(seen.includes('add') || seen.includes('mul'));
  assert.throws(() => (lower as any).op(['add', 'nothing'], () => undefined), /no op 'nothing'/);
});

test('hoist takes a careful op only out of a region that runs, and fold leaves an ambient op alone', () => {
  const Careful = tk
    .ir('careful')
    .use(tk.frag.cfg, tk.frag.regions)
    .op('const', { attrs: { value: 'num', type: 'str' }, eval: (_, { value }) => value })
    .op('read', { args: 1, speculate: false, ambient: true, type: 'i32', eval: ([i], _, ctx) => ctx.memory[i] })
    .op('when', { args: 1, regions: () => [[]], effect: 'control', result: false, eval: ([c], _a, _c, _v, [body]) => void (c && body()) })
    .op('twice', { regions: () => [['i32']], type: 'i32', runs: () => true, eval: (_, _a, _c, _v, [body]) => body(0)[0] + body(1)[0] })
    .op('give', { args: 1, effect: 'out', result: false, eval: ([x], _, ctx) => void ctx.out.push(x) })
    .op('end', { terminator: true, control: () => ({ ret: undefined }) });
  const m = Careful.module();
  const fn = m.fn('f', ['c'], (b: any, c: any) => {
    const five = b.const({ value: 5, type: 'i32' });
    b.when(c, (b: any) => {
      b.give(b.twice((b: any) => b.read(five))); // out of the loop, but not out of the condition
      b.give(b.twice((b: any, i: any) => b.read(i))); // the loop itself reads: it stays in the condition too
    });
    b.end();
  });
  fn.apply(tk.std.fold).apply(tk.std.hoist).apply(tk.std.verifySSA);
  const when = fn.values('when')[0];
  assert.deepEqual(when.regions![0].values().filter((v: any) => v.kind !== 'yield').map((v: any) => v.kind), ['read', 'twice', 'give', 'twice', 'give']);
  const ctx = { memory: [1, 2], out: [] as number[] };
  m.run('f', [false], ctx);
  assert.deepEqual(ctx.out, []);
});

test('same copies nested captures in both modes and CSE sees only dominating definitions', () => {
  const m = Sums.module();
  m.fn('f', ['n', 'x'], (b, n, x) => {
    const yes = b.block('yes'), no = b.block('no');
    const value = b.add(n, x);
    b.cbr(n, yes, no);
    b.at(yes).ret(b.sum(n, (sub, i) => sub.add(sub.add(x, n), i)));
    b.at(no).ret(value);
  }, { types: ['i32', 'i32'] });
  const cases = ['sum', 'add', 'cbr', 'ret'] as const;
  for (const copy of [
    tk.lower(Sums, Sums).same(...cases).run(m),
    tk.lower(Sums, Sums, 'one bit', { many: true }).same(...cases).run(m),
  ]) {
    const fn = copy.fn('f');
    assert.equal(fn.params[0].type, 'i32');
    fn.apply(tk.std.cse).apply(tk.std.sweep).apply(tk.std.verifySSA);
    assert.equal(fn.values('add').length, 2);
    assert.equal(copy.run('f', [3, 5]), 27);
    assert.equal(copy.run('f', [0, 5]), 5);
  }
});

test('a many-valued body can be inlined and its yielded parts lowered separately', () => {
  const Pairs = tk.ir('pairs').use(tk.frag.cfg, tk.frag.regions)
    .op('add', { args: 2, eval: ([x, y]) => [x[0] + y[0], x[1] + y[1]] })
    .op('bind', { args: 1, regions: () => [['pair']], eval: ([x], _, _c, _v, [body]) => body(x)[0] })
    .op('total', { args: 1, eval: ([x]) => x[0] + x[1] });
  const m = Pairs.module();
  m.fn('f', ['x'], (b, x) => b.ret(b.total(b.bind(x, (sub, y) => sub.add(y, x)))));
  const split = tk.lower(Pairs, Plain, 'split', { many: true })
    .params(() => 2)
    .op('add', (_, b, [x, y]) => x.map((v, i) => b.add(v, y[i])))
    .op('bind', (v, b, [x], _, inner) => inner.body(v.regions![0], b, [x])[0])
    .op('total', (_, b, [x]) => b.add(x[0], x[1]));
  const lowered = split.run(m);
  for (const xy of [[3, 5], [-1, 2]]) assert.equal(lowered.run('f', xy), m.run('f', [xy]));
  assert.equal(lowered.fn('f').values('add').length, 3);
});

test('sweep follows conditional writes through a live body and drops dead bodies with their captures', () => {
  const Step = tk.ir('step').use(tk.frag.cfg, tk.frag.regions)
    .op('reg', { attrs: { key: 'str' }, eval: (_, { key }, ctx) => ctx.now[key] })
    .op('next', { args: 2, effect: 'write', into: 0, result: false,
      eval: ([, x], _, ctx, v) => { ctx.next[v.arg(0).key] = x; } })
    .op('enabled', { args: 1, regions: () => [['bit']], result: false,
      eval: ([on], _, _ctx, _v, [body]) => { if (on) body(on); } });
  const m = Step.module();
  const fn = m.fn('step', ['on'], (b, on) => {
    const live = b.reg('live'), dead = b.reg('dead');
    b.enabled(on, (sub, bit) => { sub.next(live, bit); });
    b.enabled(on, (sub, bit) => { sub.next(dead, bit); });
    b.ret(live);
  });
  fn.apply(tk.std.sweep).apply(tk.std.verifySSA);
  for (const kind of ['enabled', 'reg', 'next', 'arg', 'yield'] as const) assert.equal(fn.values(kind).length, 1);
  for (const on of [0, 1]) {
    const ctx = { now: { live: 7 }, next: {} };
    assert.equal(m.run('step', [on], ctx), 7);
    assert.deepEqual(ctx.next, on ? { live: 1 } : {});
  }
  const sums = example();
  sums.fn('f').apply(tk.std.sweep).apply(tk.std.verifySSA);
  assert.equal(sums.run('f', [3, [5, 6, 7]]), f(3, [5, 6, 7]));
});

test('typed gives a parameter its type once, as a change of the function', () => {
  const m = Sums.module();
  const f = m.fn('f', ['n', 'x'], (b, n, x) => b.ret(b.add(n, x)));
  const [n, x] = f.params, types = tk.analysis('types', (fn: typeof f) => fn.params.map(p => String(p.type)));
  assert.deepEqual([...f.get(types)], ['undefined', 'undefined']);
  const snap = m.snapshot(), { revision, cfgRevision } = f, before = f.get(types);
  n.typed('i32');
  assert.deepEqual([f.revision, f.cfgRevision], [revision + 1, cfgRevision]);
  assert.deepEqual([...f.get(types)], ['i32', 'undefined']); // not the cached result
  if (process.env['TK_CHECKS'] === '1') assert.throws(() => before.length, /types of f is from revision/);
  assert.deepEqual(m.diff(snap).events.map(e => [e.what, e.value]), [['set-type', n]]);
  assert.match(String(n.trace()), /type set to "i32"/);
  // the type of the addition comes from its arguments, and nobody has asked for it before
  assert.equal(x.typed('i32').uses[0].type, 'i32');
  // the same type again changes nothing, and another one would leave the addition with the wrong type
  assert.equal(n.typed('i32'), n);
  assert.equal(f.revision, revision + 2);
  assert.throws(() => n.typed('f64'), /%n \(param\) has the type "i32" already: typed\("f64"\) cannot change it/);
  assert.equal(n.type, 'i32');
  assert.throws(() => snap.fn('f').params[0].typed('i32'), /snapshot r\d+ is read-only/);
  assert.equal(snap.fn('f').params[0].type, undefined);
  // a type that is known from the start belongs to the creation
  assert.deepEqual([...new Set(example().log.map(e => e.what))], ['block', 'create']);
});

test('the side-table entries of a region follow it to its copy', () => {
  const m = example(), note = tk.attr<string>('note');
  const [outer, inner] = m.fn('f').values('sum');
  note.set(outer.regions![0], 'outer').set(inner.regions![0], 'inner');
  const notes = (copy: typeof m) => copy.fn('f').values('sum').map(v => note.get(v.regions![0]));
  const cases = ['sum', 'const', 'add', 'mul', 'load', 'ret'] as const;
  for (const copy of [m.clone(), m.snapshot().clone(), tk.lower(Sums, Sums).same(...cases).run(m), tk.lower(Sums, Sums, 'many', { many: true }).same(...cases).run(m)])
    assert.deepEqual(notes(copy), ['outer', 'inner']);
  // the copy has entries of its own
  const copy = m.clone();
  note.set(copy.fn('f').values('sum')[0].regions![0], 'changed');
  assert.deepEqual(notes(m), ['outer', 'inner']);
});
