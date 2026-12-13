import assert from 'node:assert/strict';
import { test } from 'node:test';
import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyBuilder, AnyValue, Fn } from '@go-go-golems/compiler-toolkit';
import { ARG_REP, Deopt, INT32_MAX, Tjs } from '../src/tjs.ts';
import { retypeAll } from '../src/retype.ts';

// The preheader forwards its argument, as in flushSubtree. Two arms targeting the same
// preheader must both be checked. The optional heap access is inspected structurally,
// since keyed_load has no interpreter evaluation. Run the arithmetic arm directly.
function loop(other?: number) {
  const tjs = Tjs.module();
  const f: Fn<any> = tjs.fn('copy', ['seed', 'limit', 'read', 'array'], (builder, seed, limit, read, array) => {
    const b = builder as AnyBuilder;
    const pre = b.block('pre'), head = b.block('head'), body = b.block('body');
    const load = b.block('load'), step = b.block('step'), done = b.block('done'), resume = b.block('resume');
    const [initial] = b.params(pre, 1), [i] = b.params(head, 1), [exact] = b.params(resume, 1);
    for (const p of [initial, i, exact]) ARG_REP.set(p, 'float64');
    const start = b.int32_to_float64(seed);
    if (other === undefined) b.jump(pre.to(start));
    else b.br(read, pre.to(start), pre.to(b.float64_constant({ value: other })));
    b.at(pre).jump(head.to(initial));
    b.at(head).br(b.float64_lt(i, limit), body.to(), done.to());
    b.at(body).br(read, load.to(), step.to());
    b.at(load);
    b.keyed_load(array, b.float64_to_tagged(i), { doubles: 1 });
    b.jump(step.to());
    b.at(step);
    const next = b.float64_add(i, b.float64_constant({ value: 1 }));
    const state = b.bailout_state(next, { to: 'resume', site: 'copy@1' });
    b.jump(head.to(b.int32_to_float64(b.checked_float64_to_int32(next, state))));
    b.at(done).ret(i);
    b.at(resume).ret(exact);
  });
  f.meta.reps = ['int32', 'float64', 'bit', 'tagged'];
  retypeAll(tjs);
  tjs.apply(tk.std.verifySSA);
  const run = (start: number, limit: number) => tjs.run('copy', [start, limit, false, []], {});
  const key = (f.values('keyed_load') as AnyValue[])[0].arg(1);
  return { f, run, key };
}

test('a checked counter stays an integer through the back edge and the keyed load', () => {
  const { f, run, key } = loop();
  assert.equal(key, f.block('head').params[0]);
  assert.equal(ARG_REP.get(key), 'int32');
  const guards = f.values('checked_int32_add') as AnyValue[];
  assert.equal(guards.length, 1);
  assert.equal(guards[0].arg(0), key);
  assert.equal(guards[0].attrs.checks, 'overflow');
  assert.equal(f.values('checked_float64_to_int32').length, 0);
  assert.equal(run(-2, 1.5), 2);
  assert.throws(() => run(INT32_MAX, INT32_MAX + 1), (e: unknown) => {
    assert.ok(e instanceof Deopt);
    assert.equal(e.reason, 'overflow');
    const resume = f.block(e.state.func);
    assert.equal(resume.terminator!.arg(0).kind, 'float64_add');
    assert.deepEqual(e.state.values, [INT32_MAX]);
    return true;
  });
});

test('a fractional or negative-zero input on another incoming edge keeps the wide representation', () => {
  for (const seed of [0.5, -0]) {
    const { f, run, key } = loop(seed);
    assert.equal(key.kind, 'float64_to_tagged');
    assert.equal(f.values('checked_float64_to_int32').length, 1);
    assert.ok(Object.is(run(0, seed), seed));
  }
});
