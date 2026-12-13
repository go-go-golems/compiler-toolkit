import assert from 'node:assert/strict';
import { test } from 'node:test';
import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyBuilder, AnyValue } from '@go-go-golems/compiler-toolkit';
import { ARG_REP, Tjs } from '../src/tjs.ts';
import { eliminateAllLoads } from '../src/maps.ts';
import { selectIteration } from '../src/iteration.ts';
import { extendedOrder, forwardResumeArgument, incomingStates } from '../src/tjs-flow.ts';

// The hit carries other.x into the join. Only a *returning* slow arm
// can invalidate it. The result of the second load is live at the return.
for (const path of ['direct', 'bail', 'getter', 'append'] as const) {
  test('heap facts at the join after ' + path, () => {
    const tjs = Tjs.module();
    const f = tjs.fn('join', ['other', 'props', 'i', 'keys', 'flag', 'push'], (b0, other, props, i, keys, flag, push) => {
      const b = b0 as AnyBuilder;
      const key = b.runtime_call(props, i, keys, { builtin: 'ForInNext' });
      const field = () => b.load_field(other, { key: 'x', space: 'object', offset: 16, double: 0 });
      const x = field();
      const hit = b.block('hit'), miss = b.block('miss'), join = b.block('join');
      b.br(flag, hit.to(), miss.to());
      b.at(hit).jump(join.to());
      b.at(miss);
      if (path === 'bail') {
        const state = b.bailout_state(props, key, { to: 'resume', site: 'join@1' });
        b.keyed_load(props, key, state, { doubles: 1, bail: 1 });
      } else if (path === 'getter') b.keyed_load(props, key, { doubles: 1 });
      else if (path === 'append') b.call_js(push, props, x);
      b.jump(join.to());
      b.at(join);
      b.ret(b.generic_compare(x, field(), { operator: 'strict_eq' }));
      if (path === 'bail') {
        const resume = b.block('resume');
        const args = b.params(resume, 2);
        for (const arg of args) ARG_REP.set(arg, 'tagged');
        b.at(resume);
        b.ret(b.runtime_call(...args, { builtin: 'JSGetKeyed' }));
      }
    });
    if (path === 'bail') {
      const resume = f.block('resume');
      assert.equal(tk.std.depthFirst(f).rpo.includes(resume), false);
      assert.ok(extendedOrder(f).includes(resume));
      const states = incomingStates(f).get(resume)!;
      assert.equal(states.length, 1);
      const forwarded = new Set<AnyValue>();
      forwardResumeArgument(states[0], states[0].arg(1), forwarded);
      assert.deepEqual([...forwarded], [resume.params[1]]);
    }
    const stats = eliminateAllLoads(tjs);
    const reuse = path === 'direct' || path === 'bail';
    assert.equal(stats.loadsRemoved, +reuse);
    assert.equal(selectIteration(tjs), +(path === 'getter' || path === 'bail'));
    const ops = f.values() as AnyValue[];
    assert.equal(ops.filter(v => v.kind === 'load_field').length, reuse ? 1 : 2);
    const loads = ops.filter(v => v.kind === 'iteration_load');
    assert.equal(loads.length, +(path === 'bail' || path === 'getter'));
    if (path === 'bail') assert.equal(loads[0].arg(3), ops.find(v => v.kind === 'bailout_state'));
    if (path === 'getter') assert.equal(loads[0].attrs.bail, 0);
    tjs.apply(tk.std.verifySSA);
  });
}

test('iteration keeps a single snapshot and projects only same-receiver reads at their original sites', () => {
  const tjs = Tjs.module();
  const f = tjs.fn('attributes', ['object', 'other', 'i'], (b0, object, other, i) => {
    const b = b0 as AnyBuilder;
    const keys = b.runtime_call(object, { builtin: 'ForInEnumerate' });
    b.runtime_call(keys, { builtin: 'ForInLength' });
    const key = b.runtime_call(object, i, keys, { builtin: 'ForInNext' });
    b.loc('attributes@1');
    b.runtime_call(object, key, { builtin: 'JSGetKeyed' });
    b.loc('attributes@2');
    b.runtime_call(other, key, { builtin: 'JSGetKeyed' });
    b.loc('attributes@3');
    b.ret(b.runtime_call(object, key, { builtin: 'JSGetKeyed' }));
  });
  assert.equal(selectIteration(tjs), 1);
  tjs.apply(tk.std.verifySSA);
  const ops = (f.values() as AnyValue[]).filter(v => v.kind === 'iteration_load' || (v.kind === 'runtime_call' && v.attrs.builtin !== 'IterationField'));
  assert.deepEqual(ops.map(v => v.attrs.builtin ?? v.kind), [
    'SSREnumerate', 'IterationLength', 'IterationNext', 'iteration_load', 'JSGetKeyed', 'iteration_load',
  ]);
  for (const index of [3, 5]) {
    assert.equal(ops[index].arg(1), ops[2]);
    assert.equal(ops[index].arg(2).arg(2), f.params[2]);
    assert.equal(ops[index].loc?.where, 'attributes@' + (index - 2));
  }
});

test('an escaping snapshot stays an array even through a block argument', () => {
  const tjs = Tjs.module();
  const f = tjs.fn('escape', ['o'], (b0, o) => {
    const b = b0 as AnyBuilder;
    const list = b.runtime_call(o, { builtin: 'ForInEnumerate' });
    const exit = b.block('exit');
    const [keys] = b.params(exit, 1);
    ARG_REP.set(keys, 'tagged');
    b.jump(exit.to(list));
    b.at(exit).ret(keys);
  });
  assert.equal(selectIteration(tjs), 0);
  assert.ok((f.values() as AnyValue[]).some(v => v.attrs.builtin === 'ForInEnumerate'));
  tjs.apply(tk.std.verifySSA);
});

for (const mutates of [false, true]) {
  test('descriptor proof across an ownership branch, intervening call = ' + mutates, () => {
    const tjs = Tjs.module();
    const f = tjs.fn('branch', ['o', 'i', 'fn'], (b0, o, i, fn) => {
      const b = b0 as AnyBuilder;
      const list = b.runtime_call(o, { builtin: 'ForInEnumerate' });
      const key = b.runtime_call(o, i, list, { builtin: 'ForInNext' });
      const method = b.named_load(fn, { key: 'call', entries: 1, inline: 1, kinds: 2, length: '' });
      const ok = b.call_js(method, fn, o, key);
      const read = b.block('read'), end = b.block('end');
      b.br(b.generic_to_boolean(ok), read.to(), end.to());
      b.at(read);
      if (mutates) b.call_js(fn, o);
      b.ret(b.runtime_call(o, key, { builtin: 'JSGetKeyed' }));
      b.at(end).ret(o);
    });
    selectIteration(tjs);
    tjs.apply(tk.std.verifySSA);
    const ops = f.values() as AnyValue[];
    const proof = ops.find(v => v.kind === 'iteration_guard')!;
    assert.equal(proof.arg(5), ops.find(v => v.attrs.builtin === 'SSREnumerate'));
    const load = ops.find(v => v.kind === 'iteration_load')!;
    assert.equal(ops.find(v => v.kind === 'guarded_own_call')!.arg(4), proof);
    if (mutates) assert.equal(load.arg(2).attrs.builtin, 'IterationField');
    else assert.equal(load.arg(2), proof);
  });
}
