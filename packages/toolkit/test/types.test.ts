// types.test.ts — what the types say about an IR built with the toolkit. Each `expect<Equal<…>>()` is checked by the
// type checker (npm run check, and against dist/ by npm run test:dist); each `@ts-expect-error` must be an error,
// or the check fails. The code also runs, so the types describe what the run time does.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Collection, tk } from '@go-go-golems/compiler-toolkit';
import type { Fn, Module, Stages } from '@go-go-golems/compiler-toolkit';
import type { Combinator, Instrument, PassDone, PassEvent, PassTime, StepKind, TraceInstrument, TraceStep } from '@go-go-golems/compiler-toolkit';
import type {
  AnyBuilder,
  AnyValue,
  BuilderOfIR,
  Edge,
  ModuleOf,
  Value,
  ValueOf,
  ValueOfBuilder,
  ValueOfOp,
} from '@go-go-golems/compiler-toolkit';

type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
/** each assignable to the other (Equal also needs the same written form, which intersections do not always keep) */
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
const expect = <T extends true>(): T | void => {};

const Mini = tk
  .ir('mini')
  .use(tk.frag.cfg, tk.frag.ssa)
  .op('const', { attrs: { value: 'i32' }, eval: (_, { value }) => value })
  .op('add', { args: 2, eval: ([a, b]) => (a + b) | 0 })
  .op('call', { args: '*', attrs: { callee: 'str', tail: 'bool?' }, eval: () => 0 })
  .op('lt', { args: 2, eval: ([a, b]) => +(a < b) });

test('a builder has one typed method per op; values of an op have its attributes', () => {
  const b = Mini.builder();
  const one = b.const(1);
  expect<Equal<typeof one.value, number>>();
  expect<Equal<typeof one.kind, 'const'>>();
  expect<Equal<typeof one.attrs, { value: number }>>();
  const two = b.const({ value: 2 }); // the attributes as an object
  const s = b.add(one, two);
  expect<Equal<typeof s.kind, 'add'>>();
  // origin(…) and loc(…) return the builder: op methods chain after them
  const t = b.origin(s).loc('t.js:1').add(s, one);
  expect<Equal<typeof t.kind, 'add'>>();
  // @ts-expect-error: origin takes values
  assert.throws(() => b.origin(1));
  b.origin();
  // a variadic op; an optional attribute is optional, and typed where present
  const c = b.call(one, two, s, { callee: 'f' });
  expect<Equal<typeof c.tail, boolean | undefined>>();
  expect<Equal<typeof c.callee, string>>();
  assert.equal(Mini.eval(s), 3);

  // @ts-expect-error add takes two values
  assert.throws(() => b.add(one), /add takes 2 args, got 1/);
  // @ts-expect-error const.value is a number
  assert.throws(() => b.const('1'), /const.value is i32/);
  // @ts-expect-error call needs its callee
  assert.throws(() => b.call(one, {}), /call needs attr 'callee'/);
  // @ts-expect-error an attribute may not hide a member of the value (here its name)
  assert.throws(() => tk.ir('bad').op('call', { attrs: { name: 'str' } }), /would hide the value member 'name'/);
  // @ts-expect-error a value of add has no attribute value (with checks on, reading it throws)
  if (tk.checks()) assert.throws(() => s.value, /mini value %2 \(add\) has no 'value'/);
});

test('is() narrows a value to its op; values(kind) gives values of that op', () => {
  const mod = Mini.module();
  const f = mod.fn('f', ['x'], (b, x) => {
    expect<Equal<typeof x, ValueOf<typeof Mini>>>();
    b.ret(b.add(x, b.const(41)));
  });
  const sum = f.values()[1];
  // the value after one in its block is a value of the same IR, or null (0.3.0)
  expect<Equal<typeof sum.next, ValueOf<typeof Mini> | null>>();
  assert.equal(f.values()[0].next, sum);
  assert.equal(f.values()[2].next, null);
  // @ts-expect-error not every value has a value attribute
  if (tk.checks()) assert.throws(() => sum.value, /has no 'value'/);
  for (const v of f.values()) {
    if (v.is('const')) expect<Equal<typeof v.value, number>>();
    // @ts-expect-error mini has no op 'cnst'
    if (tk.checks()) assert.throws(() => v.is('cnst'), /has no op 'cnst'/);
  }
  const ks = f.values('const');
  expect<Equal<(typeof ks)[number], ValueOfOp<typeof Mini, 'const'>>>();
  assert.deepEqual(
    ks.map(k => k.value),
    [41],
  );
  assert.equal(mod.run('f', [1]), 42);
  expect<Equal<typeof mod, ModuleOf<typeof Mini>>>();
});

test('fragments add typed members to values and builders', () => {
  const cost = tk.fragment('cost').op({
    get cost(): number {
      return this.kind === 'call' ? 10 : 1;
    },
  });
  // a builder member returns a value of whatever IR uses the fragment: `this: T` names the caller's builder type
  const sugar = tk.fragment('sugar').builder({
    /** x + x */
    twice<T>(this: T, x: Value): ValueOfBuilder<T> {
      return (this as AnyBuilder).add(x, x);
    },
  });
  const M = Mini.use(cost, sugar);
  const b = M.builder();
  const t = b.twice(b.const(3));
  expect<Equal<typeof t.cost, number>>();
  assert.equal(t.cost, 1);
  assert.equal(M.eval(t), 6);
  // cfg's terminators return the builder, typed: chains keep its methods
  const mod = M.module();
  mod.fn('g', ['n'], (b, n) => {
    const done = b.block('done');
    const same = b.br(done);
    expect<Same<typeof same, BuilderOfIR<typeof M>>>();
    same.at(done).ret(b.twice(n));
  });
  assert.equal(mod.run('g', [5]), 10);
});

test('blocks with parameters: edges and params are typed', () => {
  const H = tk
    .ir('h')
    .use(tk.frag.edges)
    .op('const', { attrs: { k: 'int' }, eval: (_, { k }) => k })
    .op('add', { args: 2, eval: ([a, b]) => (a + b) | 0 });
  const mod = H.module();
  const f = mod.fn('f', ['x'], (b, x) => {
    const out = b.block('out');
    b.jump(out.to(b.add(x, b.const(1))));
    const [r] = b.at(out).params(out, 1);
    expect<Equal<typeof r, ValueOf<typeof H>>>();
    b.ret(r);
  });
  const j = f.entry.terminator!;
  expect<Equal<typeof j.edges, Edge[]>>();
  assert.equal(j.edges[0].block.name, 'out');
  assert.equal(mod.run('f', [1]), 2);

  // b.branch returns the builder, as the other terminators do
  const C = H.op('beq', { args: '*', terminator: true, control: ([a, b]) => (a === b ? 0 : 1) });
  const cm = C.module();
  cm.fn('g', ['x', 'y'], (b, x, y) => {
    const t = b.block('t'),
      e = b.block('e');
    const same = b.branch('beq', [x, y], [t.to(), e.to()]);
    expect<Equal<typeof same, BuilderOfIR<typeof C>>>();
    same.at(t).ret(x).at(e).ret(y);
  });
  assert.equal(cm.run('g', [3, 3]), 3);
  assert.equal(cm.run('g', [3, 4]), 4);
});

test('analyses, passes, lowerings and stage graphs carry their types', () => {
  const mod = Mini.module();
  const f = mod.fn('f', ['x'], (b, x) => b.ret(b.add(x, b.const(1))));
  const size = tk.analysis('size', fn => fn.size);
  const n = f.get(size);
  expect<Equal<typeof n, number>>();
  const dom = f.get(tk.std.dominators);
  assert.equal(dom.dominates(f.entry, f.entry), true);

  // a pass's lambdas get the analyses it asked for
  const p = tk
    .pass('p')
    .needs({ size, loops: tk.std.loops })
    .run((fn, a) => {
      expect<Equal<typeof a.size, number>>();
      assert.equal(a.loops.all.length, 0);
    });
  f.apply(p);
  // a pass over the values of one IR
  const q = tk.pass<ValueOf<typeof Mini>>('q').each(v => {
    if (v.is('const')) v.setAttr('value', v.value + 1);
  });
  f.apply(q);
  assert.equal(mod.run('f', [1]), 3);
  const any = tk.pass('any').each(v => {
    expect<Equal<typeof v, AnyValue>>();
  });
  f.apply(any);

  // tk.choose costs a module, or with { per: 'fn' } each function
  const m2 = Mini.module();
  m2.fn('f', ['x'], (b, x) => b.ret(b.add(x, b.const(1))));
  m2.apply(tk.choose([q, any], m => (expect<Equal<typeof m, Module<any>>>(), m.size)));
  m2.apply(tk.choose([q, any], fn => (expect<Equal<typeof fn, Fn<any>>>(), fn.size), { per: 'fn' }));
  assert.deepEqual(m2.choices[1], { fn: 'f', picked: 'q', costs: [{ name: 'q', cost: 3 }, { name: 'any', cost: 3 }] });
  assert.equal(m2.run('f', [1]), 4); // q ran twice
  // @ts-expect-error per is 'module' or 'fn'
  assert.throws(() => tk.choose([q], fn => fn.size, { per: 'block' }), /per is 'module' or 'fn'/);

  const RV = tk
    .ir('rv')
    .use(tk.frag.cfg)
    .op('li', { attrs: { imm: 'i32' }, eval: (_, { imm }) => imm })
    .op('add', { args: 2, eval: ([a, b]) => (a + b) | 0 });
  const lower = tk
    .lower(Mini, RV)
    .op('const', (v, b) => b.li(v.value)) // v is a const of mini, b a builder of rv
    .op('add', (v, b, [x, y]) => b.add(x, y));
  tk.lower(Mini, RV).op('add', (v, b, [x, y]) => {
    expect<Equal<typeof b, BuilderOfIR<typeof RV>>>();
    // @ts-expect-error the source constant builder cannot emit an RV instruction
    if (false) b.const(1);
    return b.add(x, y);
  });
  // @ts-expect-error mini has no op 'mul'
  assert.throws(() => tk.lower(Mini, RV).op('mul', () => undefined), /mini has no op 'mul'/);
  // with { many: true } a source value stands for a list of target values, in the arguments and in the result
  const halves = tk
    .lower(Mini, RV, 'halves', { many: true })
    .op('const', () => [])
    .op('add', (v, b, args) => {
      expect<Equal<typeof v, ValueOfOp<typeof Mini, 'add'>>>();
      expect<Equal<typeof args, ValueOf<typeof RV>[][]>>();
      return [b.add(args[0][0], args[1][0]), b.add(args[0][1], args[1][1])];
    });
  assert.equal(halves.many, true);
  // @ts-expect-error a lowering to one value takes one value from each case
  tk.lower(Mini, RV).op('add', (v, b, [x, y]) => [b.add(x, y)]);
  // @ts-expect-error both languages need the op
  assert.throws(() => tk.lower(Mini, RV).same('phi2'));
  const rv = lower.run(mod);
  expect<Equal<typeof rv, ModuleOf<typeof RV>>>();
  assert.equal(rv.run('f', [1]), 3);

  const g = tk
    .graph('g')
    .node('src', () => 'x + 1')
    .node('len', ['src'], s => s.length)
    .node('twice', ['len'], n => n * 2);
  const length = g.stages().get('twice').output('Twice as long').doc({ summary: 'Double the length.' });
  const stages = g.stages();
  type Schema = { src: string; len: number } & { twice: number };
  expect<Same<typeof stages, Stages<Schema>>>();
  const selectedSize = stages.filter(s => !!s.label).get('twice').get();
  expect<Equal<typeof selectedSize, number>>();
  const source = length.dependencies().get('len').get();
  expect<Equal<typeof source, number>>();
  if (false) {
    // @ts-expect-error the selected stage produces a number
    stages.filter(s => !!s.label).get('twice').set('two');
    // @ts-expect-error a selected handle can also be the string-valued input
    stages.map(s => s.set(1));
  }
  expect<Equal<typeof length.name, 'twice'>>();
  const count = g.get(length.name);
  expect<Equal<typeof count, number>>();
  const selected = g.get([...stages][0].name);
  expect<Equal<typeof selected, string | number>>();
  // @ts-expect-error output names must refer to an existing node
  assert.throws(() => g.stages().get('size').output('Size'), /no node 'size'/);
  const t = g.get('twice');
  expect<Equal<typeof t, number>>();
  assert.equal(t, 10);
  // @ts-expect-error no node 'size' to depend on
  assert.throws(() => g.node('bad', ['size'], () => 0), /no node 'size'/);
  // a rule's condition and replacement get the matched value as a value of the rule set's IR
  tk.rules('typed', Mini)
    .rule('r')
    .match('add(x, y)')
    .when((_, v) => {
      expect<Equal<typeof v, ValueOf<typeof Mini>>>();
      return v.is('add');
    })
    .to((_, b, v) => {
      expect<Equal<typeof v, ValueOf<typeof Mini>>>();
      return v.is('add') ? b.add(v.arg(1), v.arg(0)) : null;
    });
});

test('instruments, stages and ifChanged carry their types', () => {
  const mod = Mini.module();
  mod.fn('f', ['a'], (b, a) => b.ret(b.add(a, b.const(0))));
  // tk.instrument returns what f returns; tk.stage too
  const r = tk.instrument({ before: e => e.kind !== 'rules' }, () => mod.apply(tk.std.fold));
  expect<Equal<typeof r, ModuleOf<typeof Mini>>>();
  const n = tk.stage('count', () => mod.size, mod);
  expect<Equal<typeof n, number>>();
  // the events: before() sees a PassEvent, after() a PassDone; a step's kind is one of five
  const inst: Instrument = {
    before(e) {
      expect<Equal<typeof e, PassEvent>>();
      expect<Equal<typeof e.kind, StepKind>>();
      expect<Equal<typeof e.target, Fn<any> | Module<any> | null>>();
      return e.name !== 'x';
    },
    after(e) {
      expect<Equal<typeof e, PassDone>>();
      expect<Equal<typeof e.changed, boolean>>();
      // @ts-expect-error an event is read-only
      e.name = 'y';
    },
  };
  // @ts-expect-error before() answers a boolean (or nothing)
  const bad: Instrument = { before: () => 'skip' };
  void bad;
  tk.instrument([inst, tk.instruments.time()], () => mod.apply(tk.ifChanged(tk.std.fold, tk.std.dce)));
  // the built-ins: trace's print gives the steps' ir type; time and fuel have their state
  const tr = tk.instruments.trace({ print: f => f.size });
  expect<Equal<typeof tr, TraceInstrument<number>>>();
  expect<Equal<(typeof tr.steps)[number]['ir'], number | undefined>>();
  const t = tk.instruments.time().groupBy(e => {
    expect<Equal<typeof e, PassDone>>();
    expect<Equal<typeof e.slot, string | undefined>>();
    return e.slot ?? e.name;
  });
  expect<Equal<(typeof tr.steps)[number]['slot'], string | undefined>>();
  expect<Equal<ReturnType<typeof t.passes.get>, PassTime | undefined>>();
  const fu = tk.instruments.fuel(3);
  expect<Equal<typeof fu.used, number>>();
  // @ts-expect-error only takes [lo, hi] or a predicate
  assert.throws(() => tk.instruments.only('f'), /\[lo, hi\]/);
  const step: TraceStep = { seq: 0, pass: 'p', kind: 'pass', fn: 'f', changed: false };
  expect<Equal<typeof step.ir, string | undefined>>();
  const c = tk.ifChanged(tk.std.fold, tk.std.dce);
  expect<Equal<typeof c, Combinator>>();
});

test('parameters type the body, inspection and rebinding', () => {
  const width = tk.param('width').integer().min(0).default(1);
  const debug = tk.param('debug').boolean().default(false);
  const mode = tk.param('mode').choice({ body: { summary: 'Body' }, script: { summary: 'Script' } }).default('body');
  const p = tk.pass('example').params({ width, debug, mode }).module((_, options) => {
    expect<Equal<typeof options.mode, 'body' | 'script'>>();
    expect<Equal<typeof options.width, number>>();
    expect<Equal<typeof options.debug, boolean>>();
  }).doc(({ params }) => ({ summary: params.width.toFixed() }));
  p.with({ debug: true });
  if (false) {
    // @ts-expect-error boolean controls do not have an integer range
    debug.min(0);
    // @ts-expect-error choice keys define the accepted strings
    p.with({ mode: 'module' });
    // @ts-expect-error inferred from width
    p.with({ width: false });
    // @ts-expect-error unknown parameter
    p.with({ height: 3 });
    // @ts-expect-error pipelines require passes
    tk.pipeline('invalid').use(width);
    // @ts-expect-error unknown stage
    tk.graph('example').node('source', () => '').stages().get('sorce');
  }
});

test('variable numbering and entry policy', () => {
  const ir = tk.ir('locals').use(tk.frag.edges);
  ir.module().fn('id', ['x'], (b, x) => {
    const s = tk.std.ssaBuilder(b, { parameter: (w, block) => w.params(block, 1)[0], initial: () => x });
    const v = s.readVar(0, b.entry);
    expect<Equal<typeof v, ValueOf<typeof ir>>>();
    if (false) {
      const live = tk.std.liveness(b.fn, { coverage: 'all' });
      expect<Equal<ReturnType<typeof live.liveIn>, AnyValue[]>>();
      // @ts-expect-error the selected points are values
      live.across(new Set([b.entry]));
    }
    if (false) {
      // @ts-expect-error variables are numbered
      s.writeVar('x', b.entry, x);
      // @ts-expect-error initial value must be an IR value
      tk.std.ssaBuilder(b, { parameter: () => x, initial: () => 0 });
    }
    b.ret(v);
  });
});

test('replay infers the module and observation types', () => {
  const ir = tk.ir('replay').op('k', { attrs: { n: 'i32' } });
  const input = ir.module();
  const session = tk.replay(input, { capture: (m, pass, index, run) => {
    expect<Equal<typeof m, typeof input>>();
    return { name: pass.name, index, changed: run() };
  } });
  const output = session.run(tk.pipeline('empty', ir), { stop: 0 });
  expect<Equal<typeof output.module, typeof input>>();
  expect<Equal<typeof output.steps[number]['evidence'], { name: string; index: number; changed: boolean }>>();
});

test('an occurrence carries the guard context across edits and replay', () => {
  const ir = tk.ir('guards'), mod = ir.module();
  const plan = tk.pipeline('work', ir, { hot: false }).use(tk.std.dce).derive('variant');
  plan.steps().get('0:dce').when(context => {
    expect<Equal<typeof context.hot, boolean>>();
    return context.hot;
  });
  tk.replay(mod).run(plan, { context: { hot: true } });
  if (false) {
    // @ts-expect-error the guard needs a boolean
    plan.run(mod, { hot: 'yes' });
    // @ts-expect-error a parameter is not a pass
    plan.steps().get('0:dce').before(tk.param('missing').integer());
    // @ts-expect-error the replay context must match the pipeline
    tk.replay(mod).run(plan, { context: { hot: 1 } });
  }
});

test('application collections preserve typed live members and select ordered subsets', () => {
  const item = { name: 'A' as const, describe: () => 1 };
  const source = new Map<'A', typeof item>();
  const view = new Collection('no member', source, member => member.name);
  const empty = view.filter(() => true);
  source.set('A', item);
  expect<Equal<ReturnType<typeof view.get>, typeof item>>();
  expect<Equal<ReturnType<typeof view.describe>, number[]>>();
  assert.equal(view.get('A'), item);
  assert.deepEqual(view.describe(), [1]);
  assert.equal(empty.has('A'), false);
  // @ts-expect-error: named membership
  assert.throws(() => view.get('B'), /no member/);
});

test('region builders and emission use the declared IR, with passive help', () => {
  let builds = 0;
  const R = tk.ir('r').use(tk.frag.cfg, tk.frag.regions)
    .op('twice', { args: 1, eval: ([x]) => x * 2 })
    .op('bind', { args: 1, regions: () => [['number']], eval: ([x], _, _ctx, _v, [body]) => body(x)[0] });
  const print = tk.emit(R).doc({ summary: 'Print a binding.' })
    .op('twice', (v, [x]) => {
      expect<Equal<typeof v, ValueOfOp<typeof R, 'twice'>>>();
      return x + ' * 2';
    })
    .op('bind', (v, [x], out) => out.body(v.regions![0], [x])[0])
    .op('ret', (_, [s], out) => out.line(s));
  assert.equal(print.help().summary, 'Print a binding.');
  const m = R.module();
  const f = m.fn('f', ['x'], (b, x) => b.ret(b.bind(x, (sub, y) => {
    builds++;
    expect<Equal<typeof sub, BuilderOfIR<typeof R>>>();
    expect<Equal<typeof y, ValueOf<typeof R>>>();
    return sub.twice(y);
  })));
  assert.equal(builds, 1);
  assert.equal(m.run('f', [3]), 6);
  assert.match(print.run(f), /x \* 2/);
  assert.equal(builds, 1);
  // @ts-expect-error only declared operations can have an emission case
  assert.throws(() => print.op('missing', () => ''));
  if (false) {
    // @ts-expect-error an ordinary operation cannot take a body
    f.builder().twice(f.params[0], () => undefined);
  }
});
