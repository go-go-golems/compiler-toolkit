import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { readProject } from '../src/read-project.ts';
import { compile } from '../src/project.ts';
import { allocationRows, emit, image, listing, select } from '../src/backend/index.ts';
import { relax } from '../src/backend/image.ts';
import { imageAgrees } from '../src/check.ts';

const corpus = fileURLToPath(new URL('../corpus/', import.meta.url));

test('inspected emission retains machine values at the final word positions and real allocator intervals', () => {
  const mod = compile(readProject(corpus + 'regalloc-lab'));
  const rv = select(mod);
  const machine = emit(rv, true);
  const img = image(rv, machine);
  assert.deepEqual(imageAgrees(mod, img).failures, []);
  const words = img.instructions!;
  assert.equal(words.length * 4, img.code.length);
  assert.ok(words.some(w => w.insn.why === 'epilogue' && !w.insn.covers));
  assert.ok(words.some(w => w.insn.covers?.some(v => v.origin().length)));
  const lines = new Map<number, number>();
  const text = listing(img, (line, pc, label) => {
    if (label === undefined) lines.set(pc, line);
    else assert.equal(pc, img.entries[label]);
  }).split('\n');
  assert.equal(lines.size, words.length);
  for (const [pc, line] of lines) {
    assert.equal(parseInt(text[line], 16), pc);
    const { insn, target } = words[pc / 4];
    if (insn.target || insn.callee) assert.ok(lines.has(target!));
  }
  for (const [i, row] of allocationRows(rv, machine).entries()) {
    const { alloc, frame } = machine[i];
    assert.equal(row.frame, frame);
    assert.equal(row.slots, alloc.slots);
    assert.equal(row.intervals.length, alloc.intervals.length);
    assert.ok(row.intervals.every(it => it.location && it.start <= it.end));
  }
});

test('a branch beyond the signed displacement carries its origins onto both relaxed words', () => {
  const rv = select(compile(readProject(corpus + 'strength')));
  const branch = emit(rv, true).flatMap(f => f.code).find(m => m.covers?.some(v => v.kind === 'br'));
  assert.ok(branch?.covers);
  // 1 branch + 1023 words before the label = 4096 bytes, two beyond the largest displacement.
  const code = relax([{ ...branch, op: 'beq', target: 'far' }, ...Array(1023).fill({ op: 'ret' }), { op: 'label', name: 'far' }]);
  assert.equal(code[0].op, 'bne');
  assert.equal(code[1].op, 'j');
  assert.equal(code[0].covers, branch.covers);
  assert.equal(code[1].covers, branch.covers);
});
