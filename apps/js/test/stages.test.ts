// stages.test.ts — the stages file for trace-repl (CTK-JS-TRACE-REPL, src/stages.ts): each function keyed as trace-repl
// keys V8's records of the same program, and each op of each stage at the bytecode instruction it came from.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { importProgram, recordStages, translate } from '../src/index.ts';
import type { Program, StagesFile } from '../src/index.ts';
import { fixture } from './corpus.ts';

const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'trace-repl');

function stagesOf(listing: string, source: string, file: string): { program: Program; doc: StagesFile } {
  const program = importProgram(listing, source);
  const { module, skipped } = translate(program);
  return { program, doc: recordStages({ program, module, skipped, listing, source: { file, text: source } }) };
}

const mandel = (() => {
  let got: ReturnType<typeof stagesOf> | undefined;
  return () => (got ??= stagesOf(readFileSync(join(FIXTURES, 'mandel-900.listing'), 'utf8'), readFileSync(join(FIXTURES, 'mandel-900.js'), 'utf8'), 'mandel-900.js'));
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
  // `zi * zi` at offset 21 (`Mul r1, [3]`): one ign multiply with slot 3, one generic multiply in tjs, a call of the builtin in mid
  const site = `${point.key}@21`;
  const at = (track: string, name?: string) => doc.stages.find(s => s.track === track && s.fn === point.key && (!name || s.name === name))!.ops.filter(o => o.site === site);
  assert.deepEqual(at('ign').map(o => [o.op, o.attrs['slot']]), [['mul', 3]]);
  assert.deepEqual(at('tjs').map(o => o.op), ['generic_binary']);
  assert.ok(at('mid', 'lower').some(o => o.op === 'call' && o.label.includes('GenericMultiply')), 'mid calls GenericMultiply');
});

test("an inlined builtin's copy is charged to the call's instruction", () => {
  const { doc } = mandel();
  const point = doc.stages.filter(s => s.track === 'mid' && s.fn === 'point#55160ecf8fad');
  const lower = point.find(s => s.name === 'lower')!;
  const inline = point.find(s => s.name === 'inline')!;
  // `zr * zr + zi * zi` at offset 24: GenericAdd is inlined (GenericMultiply, larger, stays a call)
  const at24 = (s: (typeof point)[number]) => s.ops.filter(o => o.site === 'point#55160ecf8fad@24');
  assert.ok(at24(lower).some(o => o.op === 'call' && o.label.includes('GenericAdd')), 'mid calls GenericAdd at @24');
  assert.ok(!at24(inline).some(o => o.op === 'call' && o.label.includes('GenericAdd')), 'the call is inlined');
  assert.ok(at24(inline).length > 4 * at24(lower).length, `inline: ${at24(inline).length} ops at @24, lower: ${at24(lower).length}`);
  const sited = inline.ops.filter(o => o.site).length / inline.ops.length;
  assert.ok(sited > 0.85, `${Math.round(sited * 100)}% of point's ops after inlining have a site`);
});

test('a refused function is an event at the op it stopped at', () => {
  const f = fixture('bits.js');
  const { program, doc } = stagesOf(f.listing, f.source, 'bits.js');
  const ops = [...program.functions.values()].find(g => g.id === 'ops')!;
  const refused = doc.events.filter(e => e.kind === 'refused');
  assert.deepEqual(refused.map(e => [e.type, e.fn, e.site]), [['speculate-whole', ops.key, `${ops.key}@0`]]);
  assert.match(refused[0]!.reason, /is not compiled yet/);
  assert.equal(doc.functions.find(g => g.key === ops.key)!.compiled, false);
  assert.equal(doc.stages.some(s => s.track !== 'ign' && s.fn === ops.key), false, 'a refused function has no tjs or mid');
});
