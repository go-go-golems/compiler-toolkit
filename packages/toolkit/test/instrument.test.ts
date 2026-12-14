// Instrumentation (tk.instrument, tk.stage, tk.ifChanged and tk.instruments): hooks around every pass, rule set,
// lowering and stage, which observe and may skip, never rewrite. The output with every built-in instrument installed is
// the output without any.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tk } from '@go-go-golems/compiler-toolkit';
import type { Instrument, ModuleOf, PassDone, PassEvent } from '@go-go-golems/compiler-toolkit';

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
  .op('add', { args: 2, asm: 'add {d}, {0}, {1}', eval: ([a, b]) => (a + b) | 0 })
  .op('mul', { args: 2, asm: 'mul {d}, {0}, {1}', eval: ([a, b]) => Math.imul(a, b) })
  .op('sll', { args: 2, asm: 'sll {d}, {0}, {1}', eval: ([a, b]) => a << b })
  .op('slt', { args: 2, asm: 'slt {d}, {0}, {1}', eval: ([a, b]) => +(a < b) });
const select = tk
  .lower(Mini, RV, 'select')
  .op('const', (v, b) => b.li(v.value))
  .op('add', (v, b, [x, y]) => b.add(x, y))
  .op('mul', (v, b, [x, y]) => b.mul(x, y))
  .op('shl', (v, b, [x, y]) => b.sll(x, y))
  .op('lt', (v, b, [x, y]) => b.slt(x, y));

const peephole = tk.pass('peephole').rules(
  tk
    .rules('peephole', Mini)
    .rule('add-zero')
    .match('add(x, const 0)')
    .to(({ x }) => x)
    .rule('mul-pow2')
    .match('mul(x, const c)')
    .when(({ c }) => c > 0 && (c & (c - 1)) === 0)
    .to(({ x, c }, b) => b.shl(x, b.const(Math.log2(c)))),
);
const O = tk.seq(tk.std.fold, peephole, tk.std.dce);

function program(): ModuleOf<typeof Mini> {
  const mod = Mini.module();
  mod.fn('f', ['a'], (b, a) => b.ret(b.add(b.mul(a, b.const(8)), b.const(0))));
  mod.fn('g', ['a'], (b, a) => b.ret(b.mul(b.add(b.const(2), b.const(3)), a)));
  mod.fn('h', ['a'], (b, a) => b.ret(a));
  return mod;
}

/** a log of the events, as "name kind target depth" and "after name changed" */
function recorder(): Instrument & { log: string[] } {
  const log: string[] = [];
  const at = (e: PassEvent) => (e.target ? ('fns' in e.target ? 'module' : e.target.name) : '-');
  return {
    log,
    before: e => void log.push(`${e.name} ${e.kind} ${at(e)} ${e.depth}`),
    after: e => void log.push(`after ${e.name} ${at(e)} ${e.changed}`),
  };
}

test('tk.instrument: before and after every pass application, on each function, scoped', () => {
  const r = recorder();
  const mod = program();
  tk.instrument(r, () => mod.apply(tk.seq(tk.std.fold, peephole)));
  assert.deepEqual(r.log, [
    'fold pass f 0', 'after fold f false',
    'fold pass g 0', 'after fold g true',
    'fold pass h 0', 'after fold h false',
    'peephole rules f 0', 'after peephole f true',
    'peephole rules g 0', 'after peephole g false',
    'peephole rules h 0', 'after peephole h false',
  ]);
  // outside the scope, nothing is reported
  const n = r.log.length;
  program().apply(O);
  assert.equal(r.log.length, n);
  // an instrument within another: the outer one sees the inner one's steps too
  const inner = recorder();
  tk.instrument(r, () => tk.instrument([inner], () => program().apply(tk.std.fold)));
  assert.equal(inner.log.length, 6);
  assert.equal(r.log.length, n + 6);
  assert.throws(() => tk.instrument({ before: 1 } as unknown as Instrument, () => 0), /takes instruments/);
});

test('module passes, lowerings and stages are steps; nested steps have a depth and a parent', () => {
  const r = recorder();
  const parents: string[] = [];
  const cleanup = tk.pass('cleanup').module(m => {
    m.apply(tk.std.fold);
    return 1;
  });
  const mod = program();
  const out = tk.instrument([r, { before: e => void (e.parent && parents.push(`${e.parent.name}>${e.name}`)) }], () =>
    tk.stage('frontend', () => select.run(mod.apply(cleanup)), mod),
  );
  assert.deepEqual(r.log, [
    'frontend stage module 0',
    'cleanup module module 1',
    'fold pass f 2', 'after fold f false',
    'fold pass g 2', 'after fold g true',
    'fold pass h 2', 'after fold h false',
    'after cleanup module true',
    'select lowering module 1', 'after select module true',
    'after frontend module true',
  ]);
  assert.deepEqual(parents, ['frontend>cleanup', 'cleanup>fold', 'cleanup>fold', 'cleanup>fold', 'frontend>select']);
  assert.equal(out.ir, RV);
  // what a stage builds is the stage's (provenance), as for a pass or a lowering
  const m2 = tk.stage('lower', () => {
    const m = Mini.module();
    m.fn('k', [], b => b.ret(b.const(1)));
    return m;
  });
  assert.deepEqual(m2.fn('k').values()[0].history(), ['created by lower']);
  assert.deepEqual(program().fn('f').values()[0].history(), ['created by build']);
});

test('the lowering hands its new module to after(); a stage graph node is a step that is no actor', () => {
  let made: unknown = null;
  tk.instrument({ after: e => void (e.kind === 'lowering' && (made = e.result)) }, () => select.run(program()));
  assert.ok(made && (made as { ir: unknown }).ir === RV);
  const names: string[] = [];
  const g = tk
    .graph('c')
    .node('mini', () => program())
    .node('opt', ['mini'], m => m.clone().apply(O));
  tk.instrument({ before: e => void names.push(`${e.name}:${e.kind}`) }, () => g.get('opt'));
  assert.deepEqual(names.slice(0, 2), ['mini:stage', 'opt:stage']);
  assert.deepEqual(g.get('mini').fn('f').values()[0].history(), ['created by build']);
});

test('skipping: before() returning false leaves a pass out; a lowering or stage cannot be skipped', () => {
  const plain = program().apply(tk.seq(tk.std.fold, tk.std.dce));
  const skipped = tk.instrument(tk.instruments.skip(['peephole']), () => program().apply(O));
  assert.equal(String(skipped), String(plain));
  // skip() names passes: a lowering of that name runs; an instrument that says no to a lowering is an error
  tk.instrument(tk.instruments.skip(['select']), () => select.run(program()));
  assert.throws(() => tk.instrument({ before: e => e.kind !== 'lowering' }, () => select.run(program())), /skipped lowering select/);
  assert.throws(() => tk.instrument({ before: () => false }, () => tk.stage('parse', () => 1)), /only passes/);
  // ifChanged reads a skipped pass as unchanged
  const ran: string[] = [];
  const mark = tk.pass('mark').run(f => void ran.push(f.name));
  tk.instrument(tk.instruments.skip(['fold']), () => program().apply(tk.ifChanged(tk.std.fold, mark)));
  assert.deepEqual(ran, []);
});

test('tk.ifChanged: the pass\'s own answer (a count or a boolean), else the revision', () => {
  const ran: string[] = [];
  const mark = tk.pass('mark').run(f => void ran.push(f.name));
  const g = program().fn('g');
  tk.ifChanged(tk.std.fold, mark).applyTo(g);
  tk.ifChanged(tk.std.fold, mark).applyTo(g); // nothing left to fold
  assert.deepEqual(ran, ['g']);
  // a body that answers 0 did not change anything, though it touched the IR
  const touch = tk.pass('touch').run(f => {
    f.values()[0].named('x');
    f.block('entry').values().slice(-1)[0].setArg(0, f.params[0]);
    return 0;
  });
  tk.ifChanged(touch, mark).applyTo(program().fn('f'));
  assert.deepEqual(ran, ['g']);
  // a combinator: by the revision
  tk.ifChanged(tk.seq(tk.std.fold), mark).applyTo(program());
  assert.deepEqual(ran, ['g', 'f', 'g', 'h']);
  assert.equal(tk.ifChanged(tk.std.fold, mark).name, 'ifChanged(fold, mark)');
});

test('every built-in instrument at once changes nothing in the output', () => {
  const plain = select.run(program().apply(tk.fixpoint(O))).apply(tk.std.dce);
  const tr = tk.instruments.trace();
  const t = tk.instruments.time();
  const out = tk.instrument(
    [tr, t, tk.instruments.verify(tk.std.verifySSA), tk.instruments.skip([]), tk.instruments.only(() => true), tk.instruments.fuel(1e9)],
    () => select.run(program().apply(tk.fixpoint(O))).apply(tk.std.dce),
  );
  assert.equal(String(out), String(plain));
  assert.ok(tr.steps.length > 0 && t.passes.size > 0);
});

test('trace: each traced function\'s IR after each step that changed it; what an enclosing step did is its own', () => {
  const tr = tk.instruments.trace({ fns: ['g'] });
  const outer = tk.pass('outer').module(m => {
    const g = m.fn('g');
    g.values()[0].replaceWith(b => b.const(2)); // outer changes g, then runs a pass inside
    m.apply(tk.std.dce);
  });
  tk.instrument(tr, () => {
    const mod = tk.stage('lower', () => program()); // a stage that makes a module: its functions are traced after it
    mod.apply(tk.seq(outer, tk.std.fold, tk.std.fold));
    mod.fn('g').values()[0].replaceWith(b => b.const(5)); // outside any step: the user's
    mod.apply(tk.std.fold);
    mod.remove('g');
    tk.stage('dead', () => 0, mod);
  });
  assert.deepEqual(
    tr.steps.map(s => `${s.pass}${s.changed ? '*' : ''}${s.removed ? ' removed' : ''}`),
    ['lower*', 'outer*', 'dce', 'outer', 'fold*', 'fold', 'user*', 'fold', 'dead* removed'],
  );
  // a function that exists before the first step: its IR then is the step 'input'
  const tr3 = tk.instruments.trace({ fns: ['h'] });
  tk.instrument(tr3, () => program().apply(tk.std.fold));
  assert.deepEqual(tr3.steps.map(s => `${s.pass}${s.changed ? '*' : ''}`), ['input*', 'fold']);
  assert.deepEqual(tr.of('f'), []);
  assert.match(tr.steps[4].ir!, /const 5/);
  assert.equal(tr.steps[5].ir, undefined);
  // printing your own way; the lowering's new module is traced after it
  const tr2 = tk.instruments.trace({ fns: f => f.name === 'f', print: f => f.size, same: (a, b) => a === b });
  tk.instrument(tr2, () => select.run(program().apply(O)));
  // (peephole rewrites f to as many values: the same print, so no change; dce removes two)
  assert.deepEqual(tr2.steps.map(s => [s.pass, s.kind, s.ir]), [['input', 'stage', 5], ['fold', 'pass', undefined], ['peephole', 'rules', undefined], ['dce', 'pass', 3], ['select', 'lowering', 3]]);
});

test('time: per pass, runs, changes, total and self time; self times add up to the whole', () => {
  const t = tk.instruments.time();
  const outer = tk.pass('outer').module(m => void m.apply(O));
  tk.instrument(t, () => program().apply(outer));
  const p = (n: string) => t.passes.get(n)!;
  assert.deepEqual([...t.passes.keys()], ['fold', 'peephole', 'dce', 'outer']);
  assert.deepEqual([p('fold').runs, p('fold').changed, p('outer').runs, p('outer').changed], [3, 1, 1, 1]);
  const inner = p('fold').ms + p('peephole').ms + p('dce').ms;
  assert.ok(Math.abs(p('outer').self - (p('outer').ms - inner)) < 1e-6);
  assert.match(t.report(), /^pass +self ms +total ms/);
  assert.match(t.report(), /\ntotal +\d/);
});

test('verify: names the pass after which the verifier fails', () => {
  const broken = tk.pass('breaks-ssa').run(f => {
    if (f.name !== 'g') return;
    const add = f.values().find(v => v.is('add'))!;
    add.moveTo(f.block('entry'), { before: f.values()[0] }); // before the constants it uses
  });
  assert.throws(
    () => tk.instrument(tk.instruments.verify(tk.std.verifySSA), () => program().apply(tk.seq(broken, tk.std.fold))),
    /after pass breaks-ssa on function g: /,
  );
  // the verifier itself is no event
  const r = recorder();
  tk.instrument([r, tk.instruments.verify(tk.std.verifySSA)], () => program().apply(tk.std.fold));
  assert.equal(r.log.length, 6);
  assert.throws(() => tk.instruments.verify(3 as never), /a pass or a function/);
});

test('only: function passes on functions [lo, hi) or a predicate; module passes still run', () => {
  const touched: string[] = [];
  const t = tk.pass('t').run(f => void touched.push(f.name));
  const m = tk.pass('m').module(() => void touched.push('module'));
  tk.instrument(tk.instruments.only([1, 2]), () => program().apply(tk.seq(t, m)));
  assert.deepEqual(touched, ['g', 'module']);
  touched.length = 0;
  tk.instrument(tk.instruments.only(f => f.name !== 'g'), () => program().apply(t));
  assert.deepEqual(touched, ['f', 'h']);
  assert.throws(() => tk.instruments.only([1] as never), /\[lo, hi\]/);
});

test('fuel: the first n pass applications, counted as they start; bisecting n finds the step that matters', () => {
  const at = (n: number) => {
    const f = tk.instruments.fuel(n);
    const out = tk.instrument(f, () => program().apply(tk.fixpoint(O)));
    return { out: String(out), f };
  };
  const all = at(1e9);
  const none = at(0);
  assert.equal(none.f.used, 0);
  assert.equal(none.out, String(program()));
  assert.ok(all.f.used >= 3);
  // the smallest n whose output is the full one: its last step is the last application that mattered
  let n = 0;
  while (at(n).out !== all.out) n++;
  assert.ok(n <= all.f.used);
  // an application counts whether it changes anything or not (fold leaves f as it is)
  assert.deepEqual(at(1).f.last, { name: 'fold', fn: 'f' });
});

test('fuel counts an enclosing pass before the passes it runs, and never more than n (PR #25 review)', () => {
  // an inliner-like module pass that cleans up as it goes: its own work, then fold on every function
  const enclosing = tk.pass('enclosing').module(m => {
    m.apply(tk.std.fold);
    return 1;
  });
  const at = (n: number) => {
    const f = tk.instruments.fuel(n);
    const out = tk.instrument(f, () => program().apply(enclosing));
    return { g: String(out.fn('g')), used: f.used, last: f.last };
  };
  const folded = at(1e9).g;
  const unfolded = String(program().fn('g'));
  assert.ok(folded !== unfolded, "fold changes g");
  // n = 1: the enclosing pass runs, none of the passes inside it; it is the one named
  assert.deepEqual(at(1), { g: unfolded, used: 1, last: { name: 'enclosing', fn: null } });
  // n = 2: fold on f as well (no change), so g is still as it was
  assert.deepEqual(at(2), { g: unfolded, used: 2, last: { name: 'fold', fn: 'f' } });
  // n = 3: fold on g, the step that changes it, is the one named
  assert.deepEqual(at(3), { g: folded, used: 3, last: { name: 'fold', fn: 'g' } });
});

test('trace sees a change that does not advance the revision (PR #25 review)', () => {
  const tr = tk.instruments.trace({ fns: ['g'] });
  const rename = tk.pass('rename').module(m => {
    m.fn('g').values()[0].named('renamed');
    return 1;
  });
  tk.instrument(tr, () => program().apply(tk.seq(tk.std.fold, rename)));
  const last = tr.steps[tr.steps.length - 1];
  assert.equal(last.pass, 'rename');
  assert.equal(last.changed, true);
  assert.match(last.ir!, /renamed/);
});

test('an instrument sees PassDone with times', () => {
  const seen: PassDone[] = [];
  tk.instrument({ after: e => void seen.push(e) }, () => program().apply(tk.std.fold));
  assert.equal(seen.length, 3);
  for (const e of seen) assert.ok(e.ms >= 0 && e.self >= 0 && e.self <= e.ms + 1e-9 && e.depth === 0 && e.parent === null);
});

test('group timings by declared occurrence across pipelines, replay and nested passes', () => {
  const m = program();
  const fold = tk.pass('inspect').run(() => false);
  const plan = tk.pipeline('two visits', Mini).step('early', fold).step('late', fold);
  const profile = () => tk.instruments.time().groupBy(e => e.slot ?? e.name)
    .doc(({ stage }) => ({ summary: stage ?? 'By position' }));
  const t = profile(), trace = tk.instruments.trace();
  assert.equal(t.help().summary, 'By position');
  tk.instrument([t, trace], () => m.apply(plan));
  assert.deepEqual([...t.passes.keys()], ['early', 'late']);
  assert.equal(t.passes.get('early')!.runs, m.fns.length);
  assert.equal(t.passes.get('late')!.changed, 0);
  assert.deepEqual(trace.of('f').filter(e => e.pass === 'inspect').map(e => e.slot), ['early', 'late']);
  const owner = tk.replay(m);
  const baseline = profile(), edit = profile();
  tk.instrument(baseline, () => owner.run(plan, { keep: 'all' }));
  tk.instrument(edit, () => owner.run(tk.pipeline('edited', Mini).step('early', fold).step('late', tk.std.dce)));
  assert.deepEqual([...baseline.passes.keys()], ['early', 'late']);
  assert.deepEqual([...edit.passes.keys()], ['late']);
  const nested = tk.pass('outer').run(f => { tk.changes(fold, f, 'child'); });
  const scopes = profile();
  tk.instrument(scopes, () => {
    tk.changes(nested, m, 'parent');
    assert.throws(() => tk.changes(tk.pass('bad').run(() => { throw Error('stop'); }), m, 'failed'), /stop/);
    m.apply(fold);
  });
  assert.deepEqual([...scopes.passes.keys()], ['child', 'parent', 'inspect']);
});
