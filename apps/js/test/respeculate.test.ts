// respeculate.test.ts — re-speculation after a bailout (CTK-JS-022 design-doc/01 §4) on corpus/respeculate.js: with the
// profile of a shorter training run (it never left int32), each long loop's int32 guard fails once, the loop goes on
// in its OSR version, whose sums and products are doubles, and no guard of that version fails at those sites; the output
// is node's. Without OSR versions (`osr: false`) the same guards fail once and the loops finish generically.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NO_NATIVE, bailoutCounts, compileWhole, importProgram, recordProfile, runWhole, speculateWhole, translate } from '../src/index.ts';
import type { WholeEngine } from '../src/index.ts';
import { fixture } from './corpus.ts';

type V = any;
const CHECKS = !!process.env['TK_CHECKS'] && process.env['TK_CHECKS'] !== '0';
const engines: WholeEngine[] = CHECKS || NO_NATIVE ? ['wasm'] : ['native'];
const f = fixture('respeculate.js');
const { module } = translate(importProgram(f.listing, f.source));
// the training run: the program with `training` defined, whose loops are too short to leave int32
const training = recordProfile(module, { write: () => {}, label: 'respeculate', global: Object.create(globalThis, { training: { value: true } }) as object });

test('respeculate.js: each long loop has an OSR version, entered at its header, whose sums and products are doubles', () => {
  const { tjs, osr } = speculateWhole(module, { profile: training });
  assert.deepEqual(new Map([...osr!].filter(([g]) => g === 'chain' || g === 'product')), new Map([['chain', ['chain#osr1']], ['product', ['product#osr1']]]));
  for (const [g, op] of [['chain', 'checked_int32_add'], ['product', 'checked_int32_mul']]) {
    const v1 = tjs.fns.find(x => x.name === g) as V;
    const v2 = tjs.fns.find(x => x.name === `${g}#osr1`) as V;
    assert.ok((v1.values() as V[]).some(v => v.kind === op), `${g}: v1 speculates an int32 (${op})`);
    assert.ok(!(v2.values() as V[]).some(v => v.kind === op), `${g}: v2 does not`);
    assert.ok((v1.values() as V[]).some(v => v.kind === 'call_direct' && v.attrs.target === `${g}#osr1`), `${g}: v1's generic region calls v2`);
    assert.equal(v2.meta.osr !== undefined && v2.meta.direct, true, `${g}#osr1: a direct OSR version`);
  }
});

test("respeculate.js: node's output; v1's int32 guards fail once, v2's never at those sites; the same without OSR versions", () => {
  for (const osr of [true, false]) {
    const p = compileWhole(module, { profile: training, countBailouts: true, osr });
    for (const e of engines) {
      const r = runWhole(p, e);
      assert.equal(r.stdout, f.stdout, `osr ${osr}, ${e}`);
      assert.equal(r.code, 0, `osr ${osr}, ${e}: exit status`);
      const failed = bailoutCounts(p, r.stderr).bailouts;
      const at = (g: string, op: string, version?: number) => failed.filter(b => b.site.startsWith(`${g}#`) && b.guard === op && b.version === version);
      for (const [g, op] of [['chain', 'checked_int32_add'], ['product', 'checked_int32_mul']] as const) {
        assert.deepEqual(at(g, op).map(b => b.count), [1], `osr ${osr}, ${e}: ${g}'s ${op} in v1 (${JSON.stringify(failed)})`);
        assert.deepEqual(at(g, op, 2), [], `osr ${osr}, ${e}: ${g}'s ${op} in v2`);
      }
      assert.equal(failed.some(b => b.version === 2), false, `osr ${osr}, ${e}: no guard of an OSR version fails (${JSON.stringify(failed)})`);
    }
  }
});
