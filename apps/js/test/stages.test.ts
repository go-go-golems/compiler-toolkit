// stages.test.ts — the stages file for trace-repl (CTK-JS-TRACE-REPL, src/stages.ts): each function keyed as trace-repl
// keys V8's records of the same program, and each op of each stage at the bytecode instruction it came from.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { importProgram, recordStages, translate } from '../src/index.ts';
import type { Program, StagesFile } from '../src/index.ts';

const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'trace-repl');

function stagesOf(listing: string, source: string, file: string, ics = true): { program: Program; doc: StagesFile } {
  const program = importProgram(listing, source);
  const { module, skipped } = translate(program);
  return { program, doc: recordStages({ program, module, skipped, listing, source: { file, text: source }, ...(ics ? {} : { ics: false }) }) };
}

/** a program of test/fixtures/trace-repl/, with its listing and source */
const fixtureProgram = (name: string) => ({
  listing: readFileSync(join(FIXTURES, `${name}.listing`), 'utf8'),
  source: readFileSync(join(FIXTURES, `${name}.js`), 'utf8'),
});

const mandel = (() => {
  let got: ReturnType<typeof stagesOf> | undefined;
  return () => (got ??= stagesOf(readFileSync(join(FIXTURES, 'mandel-900.listing'), 'utf8'), readFileSync(join(FIXTURES, 'mandel-900.js'), 'utf8'), 'mandel-900.js'));
})();
/** mandel compiled without inline caches: its global loads call LoadGlobal, which mid's inliner copies (CTK-JS-007:
 * with the caches, a global load calls only its miss handler, on a cold path that is not inlined) */
const mandelGeneric = (() => {
  let got: ReturnType<typeof stagesOf> | undefined;
  return () => (got ??= stagesOf(readFileSync(join(FIXTURES, 'mandel-900.listing'), 'utf8'), readFileSync(join(FIXTURES, 'mandel-900.js'), 'utf8'), 'mandel-900.js', false));
})();

/** the instructions of each function, by its key: what a site must name */
const offsets = (program: Program) => new Map([...program.functions.values()].map(f => [f.key, new Set(f.instrs.map(i => i.offset))]));

test('function keys are the ones trace-repl gives the same program (its capture-v8 fixture, variant mandel)', () => {
  const { doc } = mandel();
  // trace-repl: a.variant("mandel").function(n).id for "(top)", "point", "run", on pkg/v8/testdata/capture-v8
  assert.deepEqual(
    doc.functions.map(f => [f.id, f.key, f.top, f.compiled]),
    [
      ['main', '#496eb512800b', true, true],
      ['point', 'point#55160ecf8fad', false, true],
      ['run', 'run#59edf467919f', false, true],
    ],
  );
  assert.equal(doc.format, 'ctk-stages/1');
  const point = doc.functions.find(f => f.id === 'point')!;
  assert.deepEqual(point.instructions.slice(10, 13), [{ offset: 15, text: 'Mul r0, [2]' }, { offset: 18, text: 'Star4' }, { offset: 19, text: 'Ldar r1' }]);
  assert.equal(doc.program.file, 'mandel-900.js');
});

test('each IR is recorded, and mid after each pass that changed the function', () => {
  const { doc } = mandel();
  const of = (fn: string) => doc.stages.filter(s => s.fn === fn).map(s => `${s.track}:${s.name}`);
  const point = of('point#55160ecf8fad');
  assert.deepEqual(point.slice(0, 3), ['ign:translate', 'tjs:speculate-whole', 'mid:lower']);
  assert.ok(point.includes('mid:inline'), point.join(' '));
  assert.deepEqual(doc.stages.map(s => s.seq), doc.stages.map((_, i) => i), 'seq orders the stages');
});

test('every site names an instruction of its function', () => {
  const { program, doc } = mandel();
  const at = offsets(program);
  for (const s of doc.stages)
    for (const o of s.ops) {
      if (o.site === null) continue;
      const [key, offset] = [o.site.slice(0, o.site.lastIndexOf('@')), Number(o.site.slice(o.site.lastIndexOf('@') + 1))];
      assert.ok(at.get(key)?.has(offset), `${s.track}:${s.name} ${s.fn}: ${o.label} at ${o.site}`);
    }
});

test("every ign op with a feedback slot is at its instruction, and the slot is V8's", () => {
  const { program, doc } = mandel();
  const point = [...program.functions.values()].find(f => f.id === 'point')!;
  const ign = doc.stages.find(s => s.track === 'ign' && s.fn === point.key)!;
  const slotted = ign.ops.filter(o => typeof o.attrs['slot'] === 'number' && o.op !== 'ctx_get' && o.op !== 'ctx_set');
  assert.ok(slotted.length >= 6, `${slotted.length} ops with a slot`);
  for (const o of slotted) {
    assert.ok(o.site, `${o.label} has a site`);
    const ins = point.instrs.find(i => i.offset === Number(o.site!.split('@')[1]))!;
    // the feedback slot is the instruction's last operand that is a slot (V8's `[n]`)
    const k = ins.types.lastIndexOf('Idx');
    assert.ok(k >= 0 && ins.operands[k] === o.attrs['slot'], `${o.label}: ${ins.name} [${ins.operands.join(', ')}]`);
  }
  // `zi * zi` at offset 21 (`Mul r1, [3]`): one ign multiply with slot 3, one multiply of doubles in tjs and in mid (the
  // number types of CTK-JS-013: `*` gives a Number, and point's parameters are Numbers at its one call site)
  const site = `${point.key}@21`;
  const at = (track: string, name?: string) => doc.stages.find(s => s.track === track && s.fn === point.key && (!name || s.name === name))!.ops.filter(o => o.site === site);
  assert.deepEqual(at('ign').map(o => [o.op, o.attrs['slot']]), [['mul', 3]]);
  assert.deepEqual(at('tjs').map(o => o.op), ['float64_mul']);
  assert.deepEqual(at('mid', 'lower').map(o => o.op), ['f64.mul']);
});

test("an inlined builtin's copy is charged to the call's instruction", () => {
  const { doc } = mandelGeneric();
  // the top level's `LdaGlobal [3], [0]` (console) at offset 21: LoadGlobal is inlined (point's arithmetic, once
  // GenericAdd's inlined copy, is doubles since CTK-JS-013 and calls nothing)
  const top = doc.stages.filter(s => s.track === 'mid' && s.fn === '#496eb512800b');
  const lower = top.find(s => s.name === 'lower')!;
  const inline = top.find(s => s.name === 'inline')!;
  const at21 = (s: (typeof top)[number]) => s.ops.filter(o => o.site === '#496eb512800b@21');
  assert.ok(at21(lower).some(o => o.op === 'call' && /call LoadGlobal\(/.test(o.label)), 'mid calls LoadGlobal at @21');
  assert.ok(!at21(inline).some(o => o.op === 'call' && /call LoadGlobal\(/.test(o.label)), 'the call is inlined');
  assert.ok(at21(inline).length > 4 * at21(lower).length, `inline: ${at21(inline).length} ops at @21, lower: ${at21(lower).length}`);
  const sited = inline.ops.filter(o => o.site).length / inline.ops.length;
  // the top level's prologue (its context, the root stack) has no instruction: 82% at CTK-JS-013
  assert.ok(sited > 0.75, `${Math.round(sited * 100)}% of the top level's ops after inlining have a site`);
});

// every corpus program compiles whole (CTK-JS-004); refused.js keeps a BigInt in an object literal (CTK-JS-006)
test('a refused function is an event at the op it stopped at', () => {
  const f = fixtureProgram('refused');
  const { program, doc } = stagesOf(f.listing, f.source, 'refused.js');
  const big = [...program.functions.values()].find(g => g.id === 'big')!;
  const refused = doc.events.filter(e => e.kind === 'refused');
  assert.deepEqual(refused.map(e => [e.type, e.fn, e.site]), [['speculate-whole', big.key, `${big.key}@0`]]);
  assert.match(refused[0]!.reason, /CreateObjectLiteral .*bigint is not compiled yet/);
  assert.equal(doc.functions.find(g => g.key === big.key)!.compiled, false);
  assert.equal(doc.stages.some(s => s.track !== 'ign' && s.fn === big.key), false, 'a refused function has no tjs or mid');
});

// a selection (`stages <program> run`, `fns`) keeps the file self-consistent: its events are the selected functions'
// refusals, and every site it records names a function it lists (CTK-JS-TRACE-REPL review on #55)
test("a selection's events and sites name only functions the file lists", () => {
  const f = fixtureProgram('refused');
  const program = importProgram(f.listing, f.source);
  const { module, skipped } = translate(program);
  const all = recordStages({ program, module, skipped, listing: f.listing, source: { file: 'refused.js', text: f.source } });
  assert.equal(all.events.length, 1, 'big is refused');
  const main = recordStages({ program, module, skipped, listing: f.listing, source: { file: 'refused.js', text: f.source }, fns: ['inc'] });
  assert.deepEqual(main.events, [], 'big is refused, inc is not: no event');
  const listed = (doc: StagesFile) => new Set(doc.functions.map(g => g.key));
  const names = (doc: StagesFile) => [...doc.stages.flatMap(s => s.ops.map(o => o.site)), ...doc.events.map(e => e.site)]
    .filter((x): x is string => x !== null).map(x => x.slice(0, x.lastIndexOf('@')));
  for (const k of names(main)) assert.ok(listed(main).has(k), `refused.js inc: a site names ${k}`);
  // run alone. Today mid does not inline one JavaScript function into another (their calls are not direct), so run's
  // ops carry run's instructions only; once they are, an inlined op keeps its function's instruction, and that function
  // is listed (without stages of its own)
  const run = mandel().program;
  const m = recordStages({ program: run, module: translate(run).module, skipped: [], listing: readFileSync(join(FIXTURES, 'mandel-900.listing'), 'utf8'), fns: ['run'] });
  for (const k of names(m)) assert.ok(listed(m).has(k), `mandel run: a site names ${k}`);
  assert.ok(m.functions.some(g => g.id === 'run'));
  assert.deepEqual([...new Set(m.stages.map(s => s.fn))], ['run#59edf467919f']);
});
