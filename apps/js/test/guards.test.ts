// guards.test.ts — speculation from a profile at the cheapest level (CTK-JS-014; CTK-JS-012 design-doc/01 §5.9): what
// a profile narrows (narrow.ts), the liveness the resume blocks take their values from, and the shape of the two
// regions tjs makes, over corpus programs with their own profiles and wrong ones. No program is compiled to mid or run
// here: that its output stays node's is guarded-*.test.ts's.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tk } from '@go-go-golems/compiler-toolkit';
import { COLD } from '@go-go-golems/ctk-mid';
import { adversarialProfile, bailoutCounts, ignLiveness, importProgram, matchProfile, profileNarrowing, recordProfile, speculateWhole, translate, withBailouts } from '../src/index.ts';
import type { Profile, WholeProgram } from '../src/index.ts';
import { numberTypes } from '../src/numbers.ts';
import { fixture } from './corpus.ts';
import { GUARDED } from './guarded.ts';

type V = any;
const load = (name: string) => {
  const f = fixture(`${name}.js`);
  return translate(importProgram(f.listing, f.source)).module;
};
const train = (module: ReturnType<typeof load>, name: string): Profile => recordProfile(module, { write: () => {}, label: name });
const ORDER = ['none', 'int32', 'number', 'any'];

test('liveness: a value live into a block is defined in a block that strictly dominates it, and every use from another block is live into it', () => {
  for (const name of GUARDED) {
    const module = load(name);
    for (const f of module.fns) {
      const live = ignLiveness(f);
      const dom = tk.std.dominators(f);
      for (const blk of tk.std.depthFirst(f).rpo as any[]) {
        const ins = new Set(live.liveIn(blk));
        for (const x of ins) assert.ok(x.block !== blk && dom.dominates(x.block!, blk), `${name} ${f.name}: ${x.ref} live into ${blk.name}`);
        for (const u of blk.values() as V[])
          for (const x of u.args as V[])
            if (x.block && x.block !== blk && !['smi', 'num', 'str', 'oddball', 'typeof'].includes(x.kind)) assert.ok(ins.has(x) || u.kind === 'ref_eq', `${name} ${f.name}: ${x.ref} used in ${blk.name}`);
      }
    }
  }
});

test("narrowing: only number and any narrow, never past the profile's kinds; a site that bailed out is left alone", () => {
  for (const name of GUARDED) {
    const module = load(name);
    const own = train(module, name);
    for (const profile of [own, adversarialProfile(own, ['smi']), adversarialProfile(own, ['heapnumber'])]) {
      const T0 = numberTypes(module);
      const n = profileNarrowing(module, matchProfile(module, profile));
      const T1 = numberTypes(module, new Set(), { base: T0, narrow: n.narrow, callTarget: n.callTarget });
      for (const [v, t] of T1.narrowed) {
        assert.ok(t === 'number' || t === 'any', `${name}: ${v.kind} narrowed from ${t}`);
        assert.ok(ORDER.indexOf(T1.of(v)) < ORDER.indexOf(t), `${name}: ${v.kind} ${t} → ${T1.of(v)}`);
        assert.ok(n.functions.has(v.fn.name));
      }
      // the signatures stay the static types'
      assert.deepEqual([...T1.params], [...T0.params]);
      assert.deepEqual([...T1.results], [...T0.results]);
      // the sites narrowed reported as bailed out, round after round (each round's types widen, which may let a value
      // narrow that did not before): nothing is narrowed and no call guarded after a few rounds
      let fed = profile;
      let T = T1;
      for (let round = 0; T.narrowed.size + T.guardedCallees.size > 0; round++) {
        assert.ok(round < 8, `${name}: still narrowing after 8 rounds of bailouts`);
        const sites = [...T.narrowed.keys(), ...T.guardedCallees.keys()].map(v => ({ site: `${v.fn.meta.key}@${v.kind === 'param' ? 'entry' : v.loc?.where.split('@').pop()}`, guard: 'g', count: 1 }));
        fed = withBailouts(fed, sites);
        const n2 = profileNarrowing(module, matchProfile(module, fed));
        T = numberTypes(module, new Set(), { base: T0, narrow: n2.narrow, callTarget: n2.callTarget });
      }
    }
  }
});

test("profiles.js's own profile: square's k * k, which passed 2^31 in training, stays a double; half's x / 2 too; an int32 only where it pays; callTwo, called 3 times, is below HOT; made hot, its monomorphic calls are guarded", () => {
  const module = load('profiles');
  const own = train(module, 'profiles');
  const { tjs } = speculateWhole(module, { profile: own });
  const ops = (fn: string) => (tjs.fns.find(f => f.name === fn)!.values() as V[]).map(v => v.kind);
  const guarded = (k: string) => k.startsWith('checked') || k.startsWith('untag') || k === 'check_closure';
  assert.ok(!ops('square').some(guarded));
  assert.ok(!ops('half').some(guarded));
  assert.ok(!ops('callTwo').some(guarded));
  // with a profile of Smis only: square's product, returned, stays a double (an int32 would not pay: int32Pays); the
  // call's result in squares, whose remainder an int32 makes an integer division, is guarded to one
  const { tjs: smi } = speculateWhole(module, { profile: adversarialProfile(own, ['smi']) });
  const smiOps = (fn: string) => (smi.fns.find(f => f.name === fn)!.values() as V[]).map(v => v.kind);
  assert.ok(!smiOps('square').some(guarded));
  assert.ok(smiOps('squares').includes('checked_float64_to_int32'));
  assert.equal(smiOps('callTwo').filter(k => k === 'check_closure').length, 2);
});

test('the two regions: each guard names a resume block of its function that takes its state\'s values; resume and generic blocks are cold; without a profile there are none', () => {
  for (const name of GUARDED) {
    const module = load(name);
    const own = train(module, name);
    for (const profile of [undefined, own, adversarialProfile(own, ['smi']), adversarialProfile(own, { seed: 3 })]) {
      const { tjs } = speculateWhole(module, profile ? { profile } : {});
      for (const f of tjs.fns) {
        const states = (f.values() as V[]).filter(v => v.kind === 'bailout_state');
        if (!profile) assert.equal(states.length, 0, `${name} ${f.name}: a guard without a profile`);
        for (const s of states) {
          const r = f.block(s.attrs.to);
          assert.equal(r.params.length, s.args.length, `${name} ${f.name}: ${s.attrs.to}`);
          assert.ok(COLD.has(r));
          assert.ok((s.uses as V[]).length > 0, 'a state some guard uses');
        }
        const reached = new Set(tk.std.depthFirst(f).rpo);
        for (const blk of f.blocks as V[]) if (!reached.has(blk)) assert.ok(COLD.has(blk), `${name} ${f.name}: ${blk.name} is cold`);
      }
    }
  }
});

test("bailoutCounts: a run's ctk-js-bailout lines as a profile's bailouts, summed by site and guard; the rest of standard error kept", () => {
  const p = { guards: [{ site: 'f#1@4', guard: 'untag_int32' }, { site: 'f#1@4', guard: 'untag_int32' }, { site: 'g#2@entry', guard: 'checked_float64_to_int32' }] } as unknown as WholeProgram;
  const { bailouts, rest } = bailoutCounts(p, 'oops\nctk-js-bailout 0 3\nctk-js-bailout 1 2\nctk-js-bailout 2 1\nmore\n');
  assert.deepEqual(bailouts, [{ site: 'f#1@4', guard: 'untag_int32', count: 5 }, { site: 'g#2@entry', guard: 'checked_float64_to_int32', count: 1 }]);
  assert.equal(rest, 'oops\nmore\n');
  assert.throws(() => bailoutCounts(p, 'ctk-js-bailout 7 1\n'));
});
