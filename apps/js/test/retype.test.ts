// retype.test.ts — retyping after inlining (CTK-JS-018 R5, src/retype.ts) on corpus/retype.js: inlined sums and
// differences of int32s that the caller wants as int32s become int32 operations, checked where the caller guarded the
// call's result and wrapping where it truncated it; the boxes only bailout states used are made in the resume blocks;
// and with a profile of Smis only, every call result breaks the narrowing (an overflow at the int32 boundary, -0, NaN,
// a product past 2^53) and the program still prints node's output, its guards failing and going on generically.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tk } from '@go-go-golems/compiler-toolkit';
import { COLD } from '@go-go-golems/ctk-mid';
import { NO_NATIVE, adversarialProfile, bailoutCounts, compileWhole, importProgram, recordProfile, runWhole, speculateWhole, translate } from '../src/index.ts';
import type { WholeEngine } from '../src/index.ts';
import { fixture } from './corpus.ts';

type V = any;
const CHECKS = !!process.env['TK_CHECKS'] && process.env['TK_CHECKS'] !== '0';
const engines: WholeEngine[] = CHECKS || NO_NATIVE ? ['wasm'] : ['native', 'wasm'];
const f = fixture('retype.js');
const { module } = translate(importProgram(f.listing, f.source));
const own = recordProfile(module, { write: () => {}, label: 'retype' });
const smis = adversarialProfile(own, ['smi']);

/** a function's speculative region (blocks the entry reaches by edges, not cold) and its resume blocks' values */
function regions(profile: typeof own, name: string): { hot: V[]; resume: V[] } {
  const { tjs } = speculateWhole(module, { profile });
  const run = tjs.fns.find(g => g.name === name) as V;
  const reached = new Set(tk.std.depthFirst(run).rpo as any[]);
  const states = run.values('bailout_state') as V[];
  const resumes = new Set(states.map(s => run.block(s.attrs.to as string)));
  return {
    hot: [...reached].filter(b => !COLD.has(b)).flatMap(b => b.values() as V[]),
    resume: [...resumes].flatMap(b => b.values() as V[]),
  };
}
const int32Sum = (v: V) => (v.kind === 'float64_add' || v.kind === 'float64_sub') && (v.args as V[]).every(x => x.kind === 'int32_to_float64');

test('retype.js: an inlined int32 sum the caller untags is a checked int32 add, one it truncates a wrapping add; no box is left for the guards', () => {
  for (const [what, profile] of [['own', own], ['smis', smis]] as const) {
    const { hot, resume } = regions(profile, 'run');
    // truncated (`| 0`): wrapping, whatever the profile
    assert.ok(!hot.some(v => v.kind === 'float64_to_int32' && int32Sum(v.args[0])), `${what}: a truncated double sum of int32s`);
    if (what === 'own') {
      assert.ok(hot.some(v => v.kind === 'int32_sub'), `${what}: a wrapping sub`);
      continue;
    }
    // the product is not exact past 2^53: it stays a double, checked as an int32 where the caller untags it
    assert.ok(regions(profile, 'signs').hot.some(v => v.kind === 'checked_float64_to_int32' && v.args[0].kind === 'float64_mul'), `${what}: the product`);
    // with Smis only, every call's result is an int32 the caller untags: no double sum, no box, no untag of one
    assert.ok(!hot.some(int32Sum), `${what}: a double sum of int32s`);
    assert.ok(!hot.some(v => v.kind === 'untag_int32' && v.args[0].kind === 'float64_to_tagged'), `${what}: an untag of a box`);
    const checked = hot.filter(v => (v.kind === 'checked_int32_add' || v.kind === 'checked_int32_sub') && v.attrs.checks === 'overflow');
    assert.ok(checked.length >= 5, `${what}: ${checked.length} checked int32 adds and subs`);
    // their states pass no double sum and no box: the resume blocks make them
    for (const c of checked) assert.ok(!(c.args[2].args as V[]).some(x => int32Sum(x) || x.kind === 'float64_to_tagged'), `${what}: ${c.ref}'s state`);
    assert.ok(resume.some(int32Sum), `${what}: a resume block computes the sum`);
  }
});

test("retype.js: node's output with its own profile and with Smis only (overflows at the int32 boundary, -0, NaN bail out), guards forced to fail too", () => {
  for (const [what, profile, bailouts] of [
    ['own', own, undefined],
    ['smis', smis, undefined],
    ['smis, every guard failing', smis, 'all'],
  ] as const) {
    const p = compileWhole(module, { profile, countBailouts: true, ...(bailouts ? { bailouts } : {}) });
    assert.deepEqual([...p.rejected], [], `${what}: every function compiles`);
    for (const e of engines) {
      const r = runWhole(p, e);
      assert.equal(r.stdout, f.stdout, `${what}, ${e}`);
      assert.equal(r.code, 0, `${what}, ${e}: exit status`);
      if (what === 'smis') {
        const failed = new Set(bailoutCounts(p, r.stderr).bailouts.map(b => b.guard));
        for (const g of ['checked_int32_add', 'checked_int32_sub', 'checked_float64_to_int32']) assert.ok(failed.has(g), `${what}, ${e}: no ${g} failed (${[...failed]})`);
      }
    }
  }
});

test('the optimizer reports the TJS it mutates and honors the load-elimination option', () => {
  for (const eliminateLoads of [true, false]) {
    const steps: string[] = [];
    const targets = new Set<unknown>();
    const result = tk.instrument({
      before(e) {
        if (e.kind === 'module' && e.name.startsWith('tjs.') && e.target) {
          steps.push(e.name);
          targets.add(e.target);
        }
      },
    }, () => speculateWhole(module, { profile: own, eliminateLoads }));
    assert.deepEqual(steps, [
      'tjs.inline', 'tjs.virtualize', 'tjs.split-accesses',
      ...(eliminateLoads ? ['tjs.eliminate-loads'] : []), 'tjs.retype',
    ]);
    assert.equal(targets.size, 1);
    assert.ok(targets.has(result.tjs));
    assert.equal(result.maps !== null, eliminateLoads);
  }
});
