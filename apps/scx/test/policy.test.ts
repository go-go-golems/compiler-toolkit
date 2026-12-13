import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { compilePolicy } from '../src/policy.ts';
import { emitScheduler, emitSlice } from '../src/emit.ts';

const example = readFileSync(new URL('../examples/weighted.js', import.meta.url), 'utf8');
const inputs = [0, 1, 99, 100, 101, 0x7fffffff, 0x80000000, 0x80000001, 0xffffffff];

function compare(source: string) {
  // Only the repository's trusted fixtures execute in Node.
  const js = Function(source + '\nreturn sliceNs;')() as (weight: number) => number;
  const p = compilePolicy(source);
  const expected = inputs.map(w => js(w));
  assert.deepEqual(inputs.map(w => p.ir.run('sliceNs', [w | 0], {})[0]), expected);
  const dir = mkdtempSync(join(tmpdir(), 'ctk-scx-'));
  try {
    const bin = join(dir, 'policy');
    const prints = inputs.map(w => `printf("%u\\n", slice_ns(${w}u));`).join('\n');
    const input = `#include <stdio.h>\n${emitSlice(p)}\nint main(void) { ${prints} return 0; }`;
    execFileSync('cc', ['-O2', '-x', 'c', '-', '-o', bin], { input });
    assert.deepEqual(execFileSync(bin, { encoding: 'utf8' }).trim().split('\n').map(Number), expected);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('the weighted scheduler agrees with JS and Mid on both sides of the cutoff', () => compare(example));

test('guards preserve order, unsigned comparison and the default quantum', () => {
  compare(`function sliceNs(w) {
    const high = 0x80000000;
    if (w > high) { return 20000000; }
    if (w >= high) return 3;
    if (w <= 100) return w !== 0 ? 1 : 2;
    return 4;
  }`);
});

test('reject effects, unbounded slices, unsupported statements and missing paths at source', () => {
  for (const [body, reason] of [
    ['return f(w);', 'CallExpression'], ['return w;', 'provably'], ['return 0;', 'provably'],
    ['return w > 0 ? 1 : 20000001;', 'provably'], ['return 0.5;', 'unsigned'],
    ['return missing;', 'unknown numeric name'], ['if (w > 2) return 2;', 'expected a return'],
    ['let x = 1; return x;', 'const declaration'], ['return w == 1 ? 1 : 2;', 'unsupported comparison'],
  ]) assert.throws(() => compilePolicy(`function sliceNs(w) {\n${body}\n}`, 'bad.js'), new RegExp('bad.js:2:.*' + reason));
});

test('only generated names cross into the enqueue callback', () => {
  const c = emitScheduler(compilePolicy('function sliceNs($local) { return $local === 100 ? 1 : 2; }'));
  assert.doesNotMatch(c, /\$local/);
  assert.match(c, /scx_bpf_dsq_insert\(p, SCX_DSQ_GLOBAL, slice, enq_flags\)/);
  assert.match(c, /SCX_OPS_SWITCH_PARTIAL/);
});
