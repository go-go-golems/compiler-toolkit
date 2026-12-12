// closure-is.test.ts — the closure check inline (CTK-JS-018 R4: whole.ts lowers closure_is to a Smi test, the map's
// instance type and a compare of the `shared` word) on corpus/closureis.js. Its training run sees every callee at
// apply's site, so the site dispatches on nothing; here the targets that are not functions of the program (a bound
// function, a number) are dropped from the profile, so the site dispatches on the closures of maker's
// function and on inc, and meets the bound function and the number unprepared.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NO_NATIVE, compileWhole, importProgram, recordProfile, runWhole, speculateWhole, translate } from '../src/index.ts';
import type { Profile, WholeEngine } from '../src/index.ts';
import { fixture } from './corpus.ts';

type V = any;
const CHECKS = !!process.env['TK_CHECKS'] && process.env['TK_CHECKS'] !== '0';
const engines: WholeEngine[] = CHECKS || NO_NATIVE ? ['wasm'] : ['native', 'wasm'];

/** the profile without the call targets that are not functions of the program (as if training had not met them) */
const functionsOnly = (p: Profile): Profile => {
  const q = JSON.parse(JSON.stringify(p)) as Profile;
  for (const fp of Object.values(q.functions))
    for (const slot of Object.values(fp.slots) as { count: number; targets?: { other?: string; count: number }[] }[]) {
      if (!slot.targets) continue;
      slot.targets = slot.targets.filter(t => t.other === undefined);
      slot.count = slot.targets.reduce((n, t) => n + t.count, 0);
    }
  return q;
};

test("closureis.js: a dispatch's closure checks, inline, take closures of one function from any context and refuse a bound function and a number: node's output", () => {
  const f = fixture('closureis.js');
  const { module } = translate(importProgram(f.listing, f.source));
  const profile = functionsOnly(recordProfile(module, { write: () => {}, label: 'closureis' }));
  const { tjs } = speculateWhole(module, { profile });
  const checks = ((tjs.fns.find(g => g.name === 'apply') as V).values('closure_is') as V[]).map(v => v.attrs.target as string);
  assert.equal(checks.length, 2, `apply's checks: ${checks}`);
  assert.ok(checks.includes('inc'), `apply's checks: ${checks}`);
  const p = compileWhole(module, { profile });
  assert.deepEqual([...p.rejected], []);
  assert.ok(!p.names.includes('IsClosureOf'), 'no IsClosureOf');
  for (const e of engines) {
    const r = runWhole(p, e);
    assert.equal(r.stdout, f.stdout, e);
    assert.equal(r.code, 0, `${e}: exit status`);
  }
});
