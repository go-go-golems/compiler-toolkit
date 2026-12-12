import assert from 'node:assert/strict';
import { test } from 'node:test';
import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyBuilder, AnyValue } from '@go-go-golems/compiler-toolkit';
import { ARG_REP, Tjs } from '../src/tjs.ts';
import { eliminateAllLoads } from '../src/maps.ts';
import { selectIndexed } from '../src/ssr-indexed.ts';

// The hit carries other.x into the join. Only a *returning* slow arm
// can invalidate it. The result of the second load is live at the return.
for (const path of ['direct', 'bail', 'getter', 'append'] as const) {
  test('heap facts at the join after ' + path, () => {
    const tjs = Tjs.module();
    const f = tjs.fn('join', ['other', 'props', 'i', 'keys', 'flag'], (b0, other, props, i, keys, flag) => {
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
      else if (path === 'append') b.runtime_call(props, x, { builtin: 'ArrayPrototypePush' });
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
    const stats = eliminateAllLoads(tjs);
    const reuse = path === 'direct' || path === 'bail';
    assert.equal(stats.loadsRemoved, +reuse);
    assert.equal(selectIndexed(tjs), +(path === 'getter'));
    const ops = f.values() as AnyValue[];
    assert.equal(ops.filter(v => v.kind === 'load_field').length, reuse ? 1 : 2);
    assert.equal(ops.filter(v => v.kind === 'keyed_load' && v.attrs.bail).length, +(path === 'bail'));
    tjs.apply(tk.std.verifySSA);
  });
}
