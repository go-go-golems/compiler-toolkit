// ics-profiles.test.ts — inline caches under profiles that do not match the run (CTK-JS-007, PR #59's review). A
// profile decides how many entries a site owns in the program's feedback vector; a `length` site a profile saw on
// strings alone owns none, and a later object receiver there must not fill an entry (it would write into the
// preceding site's words, or before the vector's elements). corpus/shapes.js's `sized` loop reads `length` of a string,
// an array, an object with its own `length` and a function at one site; its own profile, with that site's receivers
// cut to the string, is such a profile. Run with the heap verifier after every 3rd allocation.
// Natively; Wasm under TK_CHECKS (as guarded.ts: a native build under checks costs minutes). ics-setters.test.ts is
// the review's other finding.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { AnyValue } from '@go-go-golems/compiler-toolkit';
import { NO_NATIVE, compileWhole, importProgram, recordProfile, runWhole, translate } from '../src/index.ts';
import type { Profile } from '../src/index.ts';
import { fixture } from './corpus.ts';

type V = AnyValue;
const CHECKS = !!process.env['TK_CHECKS'] && process.env['TK_CHECKS'] !== '0';
const engine = CHECKS || NO_NATIVE ? 'wasm' : 'native';
const f = fixture('shapes.js');
const module = () => translate(importProgram(f.listing, f.source)).module;
const own = recordProfile(module(), { write: () => {}, label: 'shapes' });

/** the profile with every `length` load that saw a string and something else cut to the string: what a training run of
 * strings alone would have recorded */
function stringsOnly(p: Profile): { profile: Profile; cut: number } {
  const copy = JSON.parse(JSON.stringify(p)) as Profile;
  let cut = 0;
  for (const fp of Object.values(copy.functions))
    for (const s of Object.values(fp.slots))
      if (s.kind === 'load' && s.key === 'length' && s.receivers?.some(r => r.primitive === 'string') && s.receivers.some(r => r.primitive !== 'string')) {
        s.receivers = s.receivers.filter(r => r.primitive === 'string');
        s.holders = ['own'];
        cut++;
      }
  return { profile: copy, cut };
}

test("a `length` site trained on strings alone owns no entries: its miss is GetProperty, never a miss handler", () => {
  const { profile, cut } = stringsOnly(own);
  assert.ok(cut >= 1, 'shapes.js has a `length` site of strings and other receivers');
  const p = compileWhole(module(), { profile, gc: { interval: 3, verify: true } });
  assert.deepEqual([...p.rejected], []);
  // no LoadICMiss is called with a count of 0 (its fourth argument after the receiver, key, vector and site)
  const zero = (p.ir.fns as { values(): V[] }[]).flatMap(fn => fn.values().filter(v => {
    if (v.kind !== 'call' || p.names[v.attrs.func as number] !== 'LoadICMiss') return false;
    const count = v.args[4] as V;
    return count.kind === 'i32.const' && count.attrs.value === 0;
  }));
  assert.equal(zero.length, 0, 'calls of LoadICMiss for a site of no entries');
  const r = runWhole(p, engine);
  assert.equal(r.stdout, f.stdout);
  assert.equal(r.code, 0);
});
