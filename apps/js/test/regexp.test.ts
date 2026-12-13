// regexp.test.ts — the regular-expression engine of runtime/regexp-pattern.rtq (CTK-JS-006 design-doc/01 §5.1, §7.1–7.3)
// differentially against node's RegExp, at the level of RegExpCompile and RegExpExecRaw: whether a pattern compiles
// (else V8's message, or the refusal of §5.1.5), and for each subject and start position whether it matches and where
// every capture starts and ends. The oracle is the pinned node 22.23.5 when it is installed (regexp-harness.ts ORACLE).
//
// Cases (regexp-cases.ts): the 111 census patterns with the ladder's subjects and generated ones; seeded generated
// patterns (CTK_JS_REGEXP_SEED); the table of bad patterns, bad flags and refusals; patterns that need the matcher's
// stack to grow. All of an engine's cases run in one program (one module built per engine). The counts keep the file
// in seconds per engine inside apps/js's `npm test`, which runs it twice: smaller with TK_CHECKS=1 (that mode
// re-verifies the IR; it does not need as many random inputs), and a sample on mid's interpreter, about a hundred
// times slower than the others. CTK_JS_REGEXP_GENERATED sets the generated count for a larger run by hand.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NO_NATIVE } from './rtq-harness.ts';
import { ORACLE, differences } from './regexp-harness.ts';
import type { Case } from './regexp-harness.ts';
import { CENSUS, censusCases, cornerCases, errorCases, generatedCases, stackCases } from './regexp-cases.ts';

const SEED = Number(process.env['CTK_JS_REGEXP_SEED'] ?? 20261208);
const CHECKS = !!process.env['TK_CHECKS'];
const ORACLE_NOTE = ORACLE.pinned ? 'node 22.23.5' : `this node (${process.version}; the pinned node is not installed)`;

/** every k-th case, each with at most `subjects` subjects */
const sample = (cases: Case[], k: number, subjects: number): Case[] => cases.filter((_, i) => i % k === 0).map(c => ({ ...c, subjects: c.subjects.slice(0, subjects) }));

// modifiers (?i:…) are V8 12.5's: node 22.23.5 rejects them as this engine does, a later node accepts them
const errors = errorCases().filter(c => ORACLE.pinned || !c.pattern.startsWith('(?i:'));

/** the counts per engine kind and mode: [census every k-th, subjects per census pattern, generated, errors every k-th,
 * pairs in the stack cases] */
type Counts = { censusEvery: number; censusSubjects: number; generated: number; errorsEvery: number; stackPairs: number };
const COUNTS: Record<'fast' | 'mid', Record<'off' | 'on', Counts>> = {
  fast: {
    off: { censusEvery: 1, censusSubjects: 1000, generated: 1000, errorsEvery: 1, stackPairs: 3000 },
    on: { censusEvery: 1, censusSubjects: 4, generated: 250, errorsEvery: 1, stackPairs: 500 },
  },
  mid: {
    off: { censusEvery: 6, censusSubjects: 3, generated: 40, errorsEvery: 1, stackPairs: 100 },
    on: { censusEvery: 12, censusSubjects: 2, generated: 12, errorsEvery: 3, stackPairs: 40 }, // not run (MID_SKIP)
  },
};
const GENERATED = process.env['CTK_JS_REGEXP_GENERATED'];

function casesFor(kind: 'fast' | 'mid'): { cases: Case[]; counts: string } {
  const n = COUNTS[kind][CHECKS ? 'on' : 'off'];
  const generated = GENERATED && kind === 'fast' ? Number(GENERATED) : n.generated;
  const census = sample(censusCases(SEED), n.censusEvery, n.censusSubjects);
  const cases = [...census, ...generatedCases(SEED, generated), ...sample(errors, n.errorsEvery, 4), ...cornerCases(), ...stackCases(n.stackPairs)];
  return { cases, counts: `${census.length} census patterns, ${generated} generated (seed ${SEED}), ${Math.ceil(errors.length / n.errorsEvery)} error cases, ${cornerCases().length} corner cases, stack ${n.stackPairs}` };
}

// mid's interpreter runs with checks off only: with checks on, the same module runs on Wasm and native, and the
// interpreter's fixed cost (building and verifying the module) is most of its time
const MID_SKIP = CHECKS ? 'mid runs with TK_CHECKS off (the module is the same; Wasm and native run it with checks on)' : false;
for (const [engine, skip] of [['wasm', false], ['native', NO_NATIVE], ['mid', MID_SKIP]] as const) {
  const { cases, counts } = casesFor(engine === 'mid' ? 'mid' : 'fast');
  test(`the regular-expression engine on ${engine} against ${ORACLE_NOTE}: ${counts}`, { skip }, () => {
    const r = differences(cases, engine);
    assert.equal(r.code, 0, `the program stopped: ${r.stderr}`);
    assert.deepEqual(r.mismatches, [], `${r.mismatches.length} differences from node`);
    assert.ok(r.lines > 0);
  });
}

// the census cases above check that each of these compiles where node's does (a refusal would print E, node C)
test('the census: 111 distinct patterns, none with a refused flag', () => {
  assert.equal(CENSUS.length, 111);
  for (const p of CENSUS) assert.ok(!/[uvd]/.test(p.flags), `/${p.source.slice(0, 40)}/${p.flags}`);
});
