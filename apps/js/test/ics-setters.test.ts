// ics-setters.test.ts — a store's addition is cached only when the assignment was a plain addition (CTK-JS-007, PR
// #59's review). shapes.js assigns `o.w`, at one site, to objects of one map whose prototype has a setter of w that
// defines o's own w as twice the value: the transition a plain addition would make. Node runs the setter at every
// assignment; an entry made after the first would skip it for the others. Compiled with and without a profile;
// natively, Wasm under TK_CHECKS (a native build under checks costs minutes).

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NO_NATIVE, compileWhole, importProgram, recordProfile, runWhole, translate } from '../src/index.ts';
import { fixture } from './corpus.ts';

const CHECKS = !!process.env['TK_CHECKS'] && process.env['TK_CHECKS'] !== '0';
const engine = CHECKS || NO_NATIVE ? 'wasm' : 'native';
const f = fixture('shapes.js');
const module = () => translate(importProgram(f.listing, f.source)).module;
const own = recordProfile(module(), { write: () => {}, label: 'shapes' });

test('an inherited setter runs at every assignment, though its first run made the addition\'s transition', () => {
  for (const options of [{}, { profile: own }]) {
    const p = compileWhole(module(), options);
    const r = runWhole(p, engine);
    assert.equal(r.stdout.trimEnd().split('\n').pop(), '5 0 2 4 6 8', `${options.profile ? 'profiled' : 'unprofiled'}: the setter's calls and the values`);
    assert.equal(r.stdout, f.stdout);
  }
});
