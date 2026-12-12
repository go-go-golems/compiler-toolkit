// guards.test.ts — speculation from a profile at the cheapest level (CTK-JS-014; CTK-JS-012 design-doc/01 §5.9): what
// a profile narrows (narrow.ts), the liveness the resume blocks take their values from, and the shape of the two
// regions tjs makes, over corpus programs with their own profiles and wrong ones. Corpus programs are not compiled to
// mid or run here: that their output stays node's is guarded-*.test.ts's (one captured program below is, for a stale
// profile's call target).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tk } from '@go-go-golems/compiler-toolkit';
import { COLD } from '@go-go-golems/ctk-mid';
import { adversarialProfile, bailoutCounts, ignLiveness, importProgram, matchProfile, profileNarrowing, recordProfile, speculateWhole, translate, withBailouts } from '../src/index.ts';
import type { Profile, WholeProgram } from '../src/index.ts';
import { numberTypes } from '../src/numbers.ts';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { capture, compileWhole, runWhole } from '../src/index.ts';
import { NO_CAPTURE, fixture } from './corpus.ts';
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
      const T1 = numberTypes(module, new Set(), { base: T0, narrow: n.narrow, callTargets: n.callTargets });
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
        T = numberTypes(module, new Set(), { base: T0, narrow: n2.narrow, callTargets: n2.callTargets });
      }
    }
  }
});

test("profiles.js's own profile: square's k * k, which passed 2^31 in training, stays a double; half's x / 2 too; an int32 only where it pays; callTwo, called 3 times, is below HOT; made hot, its monomorphic calls dispatch on their target", () => {
  const module = load('profiles');
  const own = train(module, 'profiles');
  const { tjs } = speculateWhole(module, { profile: own });
  const ops = (fn: string) => (tjs.fns.find(f => f.name === fn)!.values() as V[]).map(v => v.kind);
  const guarded = (k: string) => k.startsWith('checked') || k.startsWith('untag') || k === 'closure_is';
  assert.ok(!ops('square').some(guarded));
  assert.ok(!ops('half').some(guarded));
  assert.ok(!ops('callTwo').some(guarded));
  // with a profile of Smis only: square's product, returned, stays a double (an int32 would not pay: int32Pays); the
  // call's result in squares, whose remainder an int32 makes an integer division, is guarded to one
  const { tjs: smi } = speculateWhole(module, { profile: adversarialProfile(own, ['smi']) });
  const smiOps = (fn: string) => (smi.fns.find(f => f.name === fn)!.values() as V[]).map(v => v.kind);
  assert.ok(!smiOps('square').some(guarded));
  assert.ok(smiOps('squares').includes('checked_float64_to_int32'));
  assert.equal(smiOps('callTwo').filter(k => k === 'closure_is').length, 2);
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

// a profile whose call target is a function that is now closed (its closure reaches only direct calls of its own, so
// its parameters and result are typed from those calls alone): a call through an unknown callee cannot be calling it.
// Such a call stays a generic call_js (whole.ts), so its result must not take the closed function's result type
// (Codex's review of #57: f() + 1 on a string read as an int32 or a number).
const STALE = `function run() {
  function num() { return 41; }
  function str() { return 'x'; }
  function caller(f) { return f() + 1; }
  let s = 0;
  let t = '';
  for (let i = 0; i < 20; i++) { s += num(); t = caller(str); }
  console.log(t, s);
}
run();
`;
test("a stale profile naming a closed function as a call's target: no guarded call to it, and the call's result is not its result", { skip: NO_CAPTURE }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'ctk-js-stale-'));
  let c;
  try {
    writeFileSync(join(dir, 'stale.js'), STALE);
    c = capture(join(dir, 'stale.js'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  assert.equal(c.status, 0, c.stderr);
  const module = translate(importProgram(c.listing, STALE)).module;
  const fn = (name: string) => module.fns.find(f => f.name === name || f.name.endsWith(`/${name}`) || f.name.endsWith(`.${name}`))!;
  const [num, caller] = [fn('num'), fn('caller')];
  assert.ok(num && caller, module.fns.map(f => f.name).join(' '));
  // the training run saw caller call str; the stale profile says num
  const own = train(module, 'stale');
  const stale: Profile = JSON.parse(JSON.stringify(own));
  const slots = Object.values(stale.functions[caller.meta.key as string]!.slots).filter(s => s.kind === 'call' && s.targets?.length === 1);
  assert.equal(slots.length, 1);
  slots[0]!.targets = [{ ...slots[0]!.targets![0]!, fn: num.meta.key as string }];
  const narrowing = profileNarrowing(module, matchProfile(module, stale));
  const T0 = numberTypes(module, new Set());
  const T1 = numberTypes(module, new Set(), { base: T0, narrow: narrowing.narrow, callTargets: narrowing.callTargets, hotCall: narrowing.hotCall });
  assert.ok(T1.closed.has(num.name), 'num is closed');
  const call = (caller.values('call') as V[])[0];
  assert.deepEqual(narrowing.callTargets(call), [num.name], 'the profile names num');
  assert.ok(![...T1.guardedCallees.values()].some(ts => ts.includes(num.name)), 'no direct call to a closed function');
  assert.equal(T1.of(call), 'any', "the call's result");
  // and the program prints node's output
  const r = runWhole(compileWhole(module, { profile: stale }), 'native');
  assert.equal(r.stdout, c.stdout);
  assert.equal(r.code, 0);
});

test("polycalls.js: a call dispatches on its profiled targets; one the profile did not list takes the generic fallback, whose result is guarded to the targets' representation (CTK-JS-017 D3); hot calls are inlined, nested ones too, recursive ones not (D4)", () => {
  const module = load('polycalls');
  const own = train(module, 'polycalls');
  const { tjs } = speculateWhole(module, { profile: own });
  // the targets a call dispatches on: closure tests (D3), or a method call's map dispatch, each map's method a cell's
  // constant (CTK-JS-018 R3, which leaves no closure test where the constant names the function)
  const dispatch = (fn: string) => [...new Set((tjs.fns.find(f => f.name === fn)!.values() as V[]).flatMap(v => (v.kind === 'closure_is' ? [v.attrs.target as string] : v.kind === 'cell_constant' && v.attrs.function ? [v.attrs.function as string] : [])))];
  assert.equal(dispatch('sumOne').length, 1);
  assert.equal(dispatch('sumTwo').length, 2);
  assert.equal(dispatch('sumFour').length, 4);
  assert.equal(dispatch('countBig').length, 4);
  // five targets (megamorphic), and a site that saw a bound function and a built-in: the generic call alone
  assert.equal(dispatch('sumFive').length, 0);
  assert.equal(dispatch('mixed').length, 0);
  // the hot calls inlined (D4): no direct call is left in the speculative region of their callers, nested ones
  // included (between into within into countWithin); the recursive one stays a call
  const hotCalls = (fn: string) => (tjs.fns.find(f => f.name === fn)!.values() as V[]).filter(v => v.kind === 'call_direct' && v.attrs.hot).map(v => v.attrs.target as string);
  for (const fn of ['sumOne', 'sumTwo', 'sumFour', 'countBig', 'collect', 'applyAll', 'scaleAll', 'countWithin', 'within']) assert.deepEqual(hotCalls(fn), [], fn);
  assert.deepEqual(hotCalls('depth'), ['depth']);
  // the profile with the last target of each site of several left out: those calls take the fallback
  const cut: Profile = JSON.parse(JSON.stringify(own));
  let cuts = 0;
  for (const fp of Object.values(cut.functions))
    for (const s of Object.values(fp.slots))
      if (s.kind === 'call' && s.targets && s.targets.length > 1 && s.targets.every(t => t.fn)) {
        const last = s.targets.pop()!;
        s.count -= last.count;
        cuts++;
      }
  assert.ok(cuts >= 5, `${cuts} sites cut`);
  const f = fixture('polycalls.js');
  for (const bailouts of [undefined, 'all' as const]) {
    const r = runWhole(compileWhole(module, { profile: cut, bailouts }), 'native');
    assert.equal(r.stdout, f.stdout, `bailouts ${bailouts}`);
    assert.equal(r.code, 0);
  }
});

test("virtual.js: new objects that do not escape are virtual (CTK-JS-017 D7): no allocation is left of them, an addition is guarded per key, and the objects that escape (a call, a return, a comparison, keys differing where paths join) stay real", () => {
  const module = load('virtual');
  const { tjs, virtual } = speculateWhole(module, { profile: train(module, 'virtual') });
  const fn = (name: string) => tjs.fns.find(f => f.name === name)!.values() as V[];
  const allocations = (name: string) => fn(name).filter(v => (v.kind === 'empty_object' || v.kind === 'new_receiver') && !COLD.get(v.block)).length;
  // the hot ones: a constructor's object and a literal (sumVec, pair and Vec inlined), a field changed in a loop
  // (counter), additions by assignment (addQ, recs)
  for (const name of ['sumVec', 'counter', 'addQ', 'recs', 'live', 'guarded']) assert.equal(allocations(name), 0, name);
  assert.deepEqual(fn('addQ').filter(v => v.kind === 'addition_guard').map(v => v.attrs.keys), ['q,r']);
  assert.deepEqual(fn('recs').filter(v => v.kind === 'addition_guard').map(v => v.attrs.keys), ['a,q']);
  // the escaping ones
  assert.equal(allocations('shapes'), 1);
  assert.equal(allocations('escapes'), 2);
  assert.ok(virtual!.virtual >= 8, `${virtual!.virtual} virtual`);
  assert.deepEqual([...virtual!.real.keys()].sort(), ['escapes: call_js', 'escapes: generic_compare', 'escapes: ret', 'shapes differ where paths join']);
});
