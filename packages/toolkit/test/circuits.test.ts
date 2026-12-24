// A small hardware compiler: one run of a function is one clock cycle. It uses the parts of the toolkit that circuits
// need most: commutative patterns, cse, sweep (registers in a cycle), and a lowering from words to lists of bits.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tk } from '@go-go-golems/compiler-toolkit';

type Machine = { in: Record<string, number>; state: Record<string, number>; next: Record<string, number>; out: Record<string, number> };

/** what every circuit has, at every level: pins, registers, and the end of the cycle */
const clocked = tk.fragment('clocked').define(ir => {
  ir.op('input', { attrs: { pin: 'str', width: 'int' }, eval: (_, { pin }, m: Machine) => m.in[pin] })
    .op('reg', { attrs: { reg: 'str', width: 'int' }, eval: (_, { reg }, m: Machine) => m.state[reg] ?? 0 })
    // the register is argument 0: eval finds its name there
    .op('next', { args: 2, effect: 'write', into: 0, result: false, eval: ([, d], _, m: Machine, v) => void (m.next[v.arg(0).reg] = d) })
    .op('output', { args: 1, attrs: { pin: 'str' }, effect: 'write', result: false, eval: ([x], { pin }, m: Machine) => void (m.out[pin] = x) })
    .op('end', { terminator: true, control: () => ({ ret: 0 }) });
});
const mask = (n: number, w: number) => (w === 32 ? n >>> 0 : n & ((1 << w) - 1));
const Words: any = tk
  .ir('words')
  .use(tk.frag.cfg, clocked)
  .op('const', { attrs: { value: 'int' }, eval: (_, { value }) => value })
  .op('add', { args: 2, attrs: { width: 'int' }, commutative: true, eval: ([a, b], { width }) => mask(a + b, width) })
  .op('and', { args: 2, attrs: { width: 'int' }, commutative: true, eval: ([a, b]) => a & b })
  .op('mux', { args: 3, attrs: { width: 'int' }, eval: ([s, a, b]) => (s ? a : b) });
const Gates: any = tk
  .ir('gates')
  .use(tk.frag.cfg, clocked)
  .op('const', { attrs: { value: 'int' }, eval: (_, { value }) => value })
  .op('and', { args: 2, commutative: true, eval: ([a, b]) => a & b })
  .op('xor', { args: 2, commutative: true, eval: ([a, b]) => a ^ b })
  .op('or', { args: 2, commutative: true, eval: ([a, b]) => a | b })
  .op('not', { args: 1, eval: ([a]) => a ^ 1 });

/** a counter that adds `step` while `on`, and a second register that nothing reads */
function counter(step = 1) {
  const mod = Words.module();
  mod.fn('count', [], (b: any) => {
    const on = b.input({ pin: 'on', width: 1 });
    const c = b.reg({ reg: 'c', width: 4 }).named('c'), dead = b.reg({ reg: 'dead', width: 4 }).named('dead');
    b.loc('count.v:3', 'c <= on ? c + 1 : c').next(c, b.mux(on, b.add(b.const(step), c, { width: 4 }), c, { width: 4 }));
    b.loc('count.v:4', 'dead <= dead + c').next(dead, b.add(dead, c, { width: 4 }));
    b.loc(null).output(c, { pin: 'led' });
    b.end();
  });
  return mod;
}
function run(mod: any, inputs: Record<string, number>[], names: string[]) {
  const m: Machine = { in: {}, state: {}, next: {}, out: {} };
  return inputs.map(i => {
    m.in = i;
    m.next = {};
    mod.run('count', [], m);
    m.state = { ...m.next };
    return names.reduce((n, k, j) => n | (m.out[k] << j), 0);
  });
}
const drive = [1, 1, 0, 1, 1, 1, 0, 0, 1].map(on => ({ on }));
const want = [0, 1, 2, 2, 3, 4, 5, 5, 5];

const toBits = (name = 'bits') =>
  tk
    .lower(Words, Gates, name, { many: true })
    .op('const', (v: any, b: any) => [0, 1, 2, 3].map(k => b.const((v.value >> k) & 1)))
    .op('input', (v: any, b: any) => (v.width === 1 ? b.input({ pin: v.pin, width: 1 }) : undefined))
    .op('reg', (v: any, b: any) => Array.from({ length: v.width }, (_, k) => b.reg({ reg: `${v.reg}.${k}`, width: 1 })))
    .op('add', (_: any, b: any, [x, y]: any[][]) => {
      let carry = b.const(0);
      return x.map((p, k) => {
        const q = y[k], half = b.xor(p, q), sum = b.xor(half, carry);
        carry = b.or(b.and(p, q), b.and(half, carry));
        return sum;
      });
    })
    .op('and', (_: any, b: any, [x, y]: any[][]) => x.map((p, k) => b.and(p, y[k])))
    .op('mux', (_: any, b: any, [s, x, y]: any[][]) => x.map((p, k) => b.or(b.and(s[0], p), b.and(b.not(s[0]), y[k]))))
    .op('next', (_: any, b: any, [r, d]: any[][]) => void r.forEach((q, k) => b.next(q, d[k])))
    .op('output', (v: any, b: any, [x]: any[][]) => void x.forEach((q, k) => b.output(q, { pin: `${v.pin}${k}` })))
    .same('end');

test('eval gets the value, so an op can ask its arguments who they are', () => {
  assert.deepEqual(run(counter(), drive, ['led']), want);
});

test('sweep: a register that only feeds itself goes, and with it what computes it', () => {
  const mod = counter();
  mod.apply(tk.std.dce);
  assert.equal(mod.fn('count').values('reg').length, 2, 'dce keeps a cycle: next is an effect');
  mod.apply(tk.std.sweep);
  assert.deepEqual(mod.fn('count').values('reg').map((v: any) => v.reg), ['c']);
  assert.equal(mod.fn('count').values('next').length, 1);
  assert.equal(mod.fn('count').values('add').length, 1);
  assert.deepEqual(run(mod, drive, ['led']), want);
});

test('sweep: phis that only use each other', () => {
  const Mini: any = tk.ir('m').use(tk.frag.cfg, tk.frag.ssa).op('const', { attrs: { value: 'i32' } }).op('add', { args: 2 }).op('lt', { args: 2 });
  const f = Mini.module().fn('f', ['n'], (b: any, n: any) => {
    const entry = b.current, head = b.block('head'), body = b.block('body'), exit = b.block('exit'), zero = b.const(0);
    b.br(head).at(head);
    const i = b.phi(), s = b.phi();
    b.cbr(b.lt(i, n), body, exit).at(body);
    const i1 = b.add(i, b.const(1)), s1 = b.add(s, i);
    b.br(head).at(exit).ret(i);
    i.incoming(entry, zero).incoming(body, i1);
    s.incoming(entry, zero).incoming(body, s1);
  });
  f.apply(tk.std.dce);
  assert.equal(f.values('phi').length, 2);
  f.apply(tk.std.sweep).apply(tk.std.verifySSA);
  assert.equal(f.values('phi').length, 1);
  assert.equal(f.values('add').length, 1);
});

test('sweep: the root of an expression stays, also when it writes into another value', () => {
  const E: any = tk.ir('e').op('in', { attrs: { pin: 'str' } }).op('reg').op('set', { args: 2, into: 0, effect: 'write' });
  const b = E.builder(), root = b.set(b.reg(), b.in('x'));
  assert.equal(root.apply(tk.std.sweep), root);
  assert.deepEqual([root, ...root.args].map(v => v.erased), [false, false, false]);
});

test('cse: attributes of every primitive type, objects and symbols by identity', () => {
  const E: any = tk.ir('e').op('k', { attrs: { v: 'any' } }).op('list', { args: '*' });
  const kept = (...xs: unknown[]) => {
    const b = E.builder();
    return new Set(b.list(...xs.map(v => b.k({ v }))).apply(tk.std.cse).args).size;
  };
  const s = Symbol('s'), o = {};
  for (const x of [1n, s, o, 'a', 1, -0, true, null, NaN]) assert.equal(kept(x, x), 1, `${String(x)} is the same value twice`);
  assert.equal(kept(1n, 1, '1', '1n', true, 'true', null, 'null', 0, -0), 10);
  assert.equal(kept(s, Symbol('s'), Symbol.for('s'), 'Symbol(s)'), 4);
  assert.equal(kept(o, {}, '#0', '#1', '#2'), 5);
});

test('cse: equal values once, in either order when the op is commutative, and only below their definition', () => {
  const IR: any = tk.ir('g').use(tk.frag.cfg).op('const', { attrs: { value: 'i32' } }).op('and', { args: 2, commutative: true }).op('sub', { args: 2 });
  const f = IR.module().fn('f', ['x', 'y'], (b: any, x: any, y: any) => {
    const left = b.block('left'), right = b.block('right');
    const a = b.and(x, y);
    b.cbr(a, left, right).at(left).ret(b.sub(b.and(y, x), b.sub(x, y))).at(right).ret(b.sub(b.sub(y, x), b.sub(x, y)));
  });
  assert.equal(f.apply(tk.std.cse), f);
  assert.equal(f.values('and').length, 1, 'and(x, y) = and(y, x)');
  assert.equal(f.values('sub').length, 5, 'sub(x, y) of one branch is not available in the other, and sub(y, x) is another value');
  f.apply(tk.std.verifySSA);
  let changes = 0;
  tk.instrument({ after: (e: any) => void (e.changed && changes++) }, () => f.apply(tk.std.cse));
  assert.equal(changes, 0, 'a second time it has nothing to do');
  const b = IR.builder(), k = b.const(1), e = b.and(b.sub(k, b.const(1)), b.sub(b.const(1), k));
  assert.equal(String(e.apply(tk.std.cse)), 'and(sub(const 1, const 1), sub(const 1, const 1))');
  assert.equal(e.arg(0), e.arg(1));
});

test('commutative: a pattern matches both orders, also deep inside, and a condition may choose the order', () => {
  const rules = tk
    .rules('logic', Gates)
    .rule('and-one').match('and(x, const 1)').to(({ x }: any) => x)
    .rule('and-not').match('and(x, not(x))').to((_: any, b: any) => b.const(0))
    .rule('xor-shared').match('xor(xor(x, y), xor(x, z))').to(({ y, z }: any, b: any) => b.xor(y, z))
    .rule('regs-last').match('or(p, q)').when(({ p, q }: any) => p.is('reg') && !q.is('reg')).to(({ p, q }: any, b: any) => b.not(b.and(b.not(q), b.not(p))));
  const simplify = tk.seq(tk.pass('logic').rules(rules), tk.std.sweep);
  const one = (build: (b: any, x: any, y: any, z: any) => any) => {
    const mod = Gates.module();
    mod.fn('count', [], (b: any) => {
      const [x, y, z] = ['x', 'y', 'z'].map(pin => b.input({ pin, width: 1 }).named(pin));
      b.output(build(b, x, y, z), { pin: 'o' });
      b.end();
    });
    return String(mod.apply(simplify).fn('count').values('output')[0].arg(0));
  };
  assert.match(one((b, x) => b.and(b.const(1), x)), /= input pin="x"/);
  assert.match(one((b, x) => b.and(b.not(x), x)), /= const 0/);
  for (const flip of [(b: any, p: any, q: any) => b.xor(p, q), (b: any, p: any, q: any) => b.xor(q, p)])
    for (const swap of [0, 1]) assert.match(one((b, x, y, z) => flip(b, swap ? b.xor(y, x) : b.xor(x, y), b.xor(z, x))), /= xor %[yz], %[yz]$/);
  // the condition holds for one of the two orders only
  assert.match(one((b, x) => b.or(x, b.reg({ reg: 'r', width: 1 }))), /= not/);
  assert.match(one((b, x) => b.or(b.reg({ reg: 'r', width: 1 }), x)), /= not/);
});

test('a lowering to many values: words become lists of bits, and every bit knows its word', () => {
  const words = counter(), bits = toBits().run(words);
  assert.deepEqual(run(bits, drive, ['led0', 'led1', 'led2', 'led3']), want);
  bits.apply(tk.seq(tk.std.sweep, tk.std.cse));
  assert.deepEqual(run(bits, drive, ['led0', 'led1', 'led2', 'led3']), want);
  const f = bits.fn('count');
  assert.deepEqual(f.values('reg').map((v: any) => v.name), ['c.0', 'c.1', 'c.2', 'c.3']);
  const last = f.values('next')[3];
  assert.match(last.arg(1).trace().toString(), /count\.v:3/);
});

test('a lowering to many values: parameters, phis and mistakes', () => {
  const Wide: any = tk.ir('wide').use(tk.frag.cfg, tk.frag.ssa).op('const', { attrs: { value: 'int' }, eval: (_, { value }) => value }).op('add', { args: 2, eval: ([a, b]) => a + b }).op('lt', { args: 2, eval: ([a, b]) => +(a < b) }).op('low', { args: 1, eval: ([a]) => a & 0xffff });
  const Half: any = tk.ir('half').use(tk.frag.cfg, tk.frag.ssa).op('const', { attrs: { value: 'int' }, eval: (_, { value }) => value }).op('add', { args: 2, eval: ([a, b]) => (a + b) & 0xffff }).op('addc', { args: 3, eval: ([a, b, c]) => (a + b + c) & 0xffff }).op('carry', { args: 2, eval: ([a, b]) => +(a + b > 0xffff) }).op('lt', { args: 2, eval: ([a, b]) => +(a < b) }).op('eq', { args: 2, eval: ([a, b]) => +(a === b) }).op('or', { args: 2, eval: ([a, b]) => a | b }).op('and', { args: 2, eval: ([a, b]) => a & b });
  const mod = Wide.module();
  mod.fn('sum', ['n'], (b: any, n: any) => {
    const entry = b.current, head = b.block('head'), body = b.block('body'), exit = b.block('exit'), zero = b.const(0);
    b.br(head).at(head);
    const i = b.phi().named('i'), s = b.phi().named('s');
    b.cbr(b.lt(i, n), body, exit).at(body);
    const i1 = b.add(i, b.const(1)), s1 = b.add(s, i);
    b.br(head).at(exit).ret(b.low(s));
    i.incoming(entry, zero).incoming(body, i1);
    s.incoming(entry, zero).incoming(body, s1);
  });
  const halves = () =>
    tk
      .lower(Wide, Half, 'halves', { many: true })
      .params(() => 2)
      .op('const', (v: any, b: any) => [b.const(v.value & 0xffff), b.const(v.value >>> 16)])
      .op('phi', (_: any, b: any) => [b.phi(), b.phi()])
      .op('add', (_: any, b: any, [x, y]: any[][]) => [b.add(x[0], y[0]), b.addc(x[1], y[1], b.carry(x[0], y[0]))])
      .op('lt', (_: any, b: any, [x, y]: any[][]) => b.or(b.lt(x[1], y[1]), b.and(b.eq(x[1], y[1]), b.lt(x[0], y[0]))));
  const half = halves().op('low', (_: any, __: any, [x]: any[][]) => x[0]).run(mod);
  half.apply(tk.std.verifySSA);
  assert.deepEqual(half.fn('sum').params.map((p: any) => p.name), ['n.0', 'n.1']);
  assert.deepEqual(half.fn('sum').values('phi').map((p: any) => p.name), ['i.0', 'i.1', 's.0', 's.1']);
  assert.equal(half.run('sum', [1000, 0]), (1000 * 999 / 2) & 0xffff);
  assert.equal(mod.run('sum', [1000]), (1000 * 999 / 2) & 0xffff);
  // a source value that stands for two values cannot be returned, and one-to-one lowerings take no lists
  assert.throws(() => halves().op('low', (_: any, __: any, [x]: any[][]) => x).run(mod), /ret returns 2 values/);
  assert.throws(() => tk.lower(Wide, Half, 'one').op('const', ((v: any, b: any) => [b.const(0), b.const(0)]) as any).run(mod), /returned a list/);
  assert.throws(() => tk.lower(Wide, Half, 'one').params(() => 2), /many: true/);
});

test('same: the ops of a shared fragment carry over', () => {
  const copy = tk.lower(Gates, Gates, 'copy').same('const', 'input', 'reg', 'next', 'output', 'and', 'xor', 'or', 'not', 'end');
  const bits = toBits().run(counter()), again = copy.run(bits);
  assert.deepEqual(run(again, drive, ['led0', 'led1', 'led2', 'led3']), want);
  assert.equal(again.fn('count').size, bits.fn('count').size);
  assert.throws(() => tk.lower(Words, Gates, 'no').same('mux' as any), /has no op 'mux'/);
  assert.throws(() => toBits('narrow').same('output').run(counter()), /stands for 4 values: 'output' needs a case of its own/);
});

test('same: terminators keep their targets and phis their inputs', () => {
  const Mini: any = tk.ir('m').use(tk.frag.cfg, tk.frag.ssa).op('const', { attrs: { value: 'i32' }, eval: (_: any, v: any) => v.value }).op('add', { args: 2, eval: ([a, b]: any) => a + b }).op('lt', { args: 2, eval: ([a, b]: any) => +(a < b) });
  const mod = Mini.module();
  mod.fn('sum', ['n'], (b: any, n: any) => {
    const entry = b.current, head = b.block('head'), body = b.block('body'), exit = b.block('exit'), zero = b.const(0);
    b.br(head).at(head);
    const i = b.phi(), s = b.phi();
    b.cbr(b.lt(i, n), body, exit).at(body);
    const i1 = b.add(i, b.const(1)), s1 = b.add(s, i);
    b.br(head).at(exit).ret(s);
    i.incoming(entry, zero).incoming(body, i1);
    s.incoming(entry, zero).incoming(body, s1);
  });
  for (const many of [false, true]) {
    const copy = (tk.lower as any)(Mini, Mini, 'copy', { many }).same('const', 'add', 'lt', 'phi', 'br', 'cbr', 'ret').run(mod);
    copy.fn('sum').apply(tk.std.verifySSA);
    assert.equal(copy.run('sum', [10]), 45);
    assert.equal(String(copy.fn('sum')), String(mod.fn('sum')));
  }
  // edges that carry arguments, and block parameters
  const Args: any = tk.ir('a').use(tk.frag.edges).op('const', { attrs: { value: 'i32' }, eval: (_: any, v: any) => v.value }).op('add', { args: 2, eval: ([a, b]: any) => a + b }).op('lt', { args: 2, eval: ([a, b]: any) => +(a < b) });
  const loop = Args.module();
  loop.fn('sum', ['n'], (b: any, n: any) => {
    const head = b.block('head'), body = b.block('body'), exit = b.block('exit'), [i, s] = b.params(head, 2), [r] = b.params(exit, 1);
    b.jump(head.to(b.const(0), b.const(0))).at(head).br(b.lt(i, n), body.to(), exit.to(s)).at(body).jump(head.to(b.add(i, b.const(1)), b.add(s, i))).at(exit);
    b.switch(r, [[45, exit.to(b.const(-1))]], body.to());
  });
  const again = tk.lower(Args, Args, 'copy').same('const', 'add', 'lt', 'arg', 'jump', 'br', 'switch').run(loop);
  /** the text of a function, its values numbered in the order in which they appear */
  const text = (m: any) => {
    const names = new Map<string, string>();
    return String(m.fn('sum')).replace(/%\d+/g, r => names.get(r) ?? names.set(r, `%${names.size}`).get(r)!);
  };
  assert.equal(text(again), text(loop));
});

test('fixpoint: a second pass is a mistake, not an option', () => {
  assert.throws(() => (tk.fixpoint as any)(tk.std.fold, tk.std.cse), /takes one pass .* use tk\.fixpoint\(tk\.seq\(a, b\)\)/);
  assert.equal(tk.fixpoint(tk.seq(tk.std.fold, tk.std.cse), { max: 3 }).name, 'fixpoint(seq(fold, cse))');
});

test('an op cannot hide a method of the builder', () => {
  assert.throws(() => tk.ir('filter').op('before', { args: 1 }), /'before' is a method of the builder/);
  assert.throws(() => tk.ir('filter').op('loc' as any), /choose another name/);
  assert.equal(tk.ir('filter').op('delay', { args: 1 }).ops().has('delay'), true);
});

test('the limit of rule firings grows with the function', () => {
  const Big: any = tk
    .ir('big')
    .use(tk.frag.cfg)
    .op('input', { attrs: { pin: 'str' } })
    .op('not', { args: 1 })
    .op('output', { args: 1, result: false, effect: 'write' })
    .op('end', { terminator: true, control: () => ({ ret: 0 }) });
  // 12,000 pairs of inverters: every pair needs one firing, and that is no reason to stop
  const f = Big.module().fn('long', [], (b: any) => {
    const x = b.input({ pin: 'x' });
    for (let i = 0; i < 12_000; i++) b.output(b.not(b.not(x)));
    b.end();
  });
  f.apply(tk.pass('pairs').rules(tk.rules('pairs', Big).rule('not-not').match('not(not(x))').to(({ x }: any) => x)));
  assert.equal(f.values('output').every((v: any) => v.arg(0).kind === 'input'), true);
  // two rules that undo each other still stop, and soon
  const g = Big.module().fn('short', [], (b: any) => (b.output(b.not(b.input({ pin: 'x' }))), b.end()));
  const swap = tk.rules('swap', Big).rule('again').match('not(x)').to(({ x }: any, b: any) => b.not(x));
  assert.throws(() => g.apply(tk.pass('loop').rules(swap)), /fired 10000 times .* may not terminate/);
});
