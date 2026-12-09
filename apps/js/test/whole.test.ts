// whole.test.ts — whole programs (CTK-JS-003 design-doc/01 §5.9, §9): every function of a corpus program, the top level
// included, compiled into one module with the runtime and the image, run as a WASI command with no interpreter in the
// process, on mid's interpreter, WebAssembly and native code; each prints exactly what node printed. Output is
// compared, never code. The other corpus programs are reported with what keeps them from compiling whole.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tk } from '@go-go-golems/compiler-toolkit';
import { verifyMid } from '@go-go-golems/ctk-mid';
import { NO_NATIVE, compileWhole, importProgram, runWhole, translate } from '../src/index.ts';
import type { WholeEngine, WholeProgram } from '../src/index.ts';
import { PROGRAMS, fixture } from './corpus.ts';

/** the done-when's programs (design-doc/01 §9), and the other corpus programs that compile whole */
export const WHOLE = ['sum', 'fib', 'gcd', 'nested', 'overflow', 'bailouts', 'coverage', 'throw', 'counter', 'logic', 'longjumps', 'nullish', 'trycatch', 'numtext', 'strmethods', 'format', 'doubles', 'mixed', 'oddballs'];
/** waiting for StringToNumber, parseInt and parseFloat (design-doc/01 §5.4) */
const WAITING = new Set(['numtext', 'format']);

const compiled = new Map<string, WholeProgram>();
function whole(name: string): WholeProgram {
  let p = compiled.get(name);
  if (!p) {
    const f = fixture(`${name}.js`);
    const { module, skipped } = translate(importProgram(f.listing, f.source));
    assert.deepEqual(skipped.map(s => s.error.message), []);
    compiled.set(name, (p = compileWhole(module)));
  }
  return p;
}

const engines: WholeEngine[] = ['mid', 'wasm', ...(NO_NATIVE ? [] : ['native' as const])];

for (const name of WHOLE)
  test(`${name}.js compiles whole and prints node's output on ${engines.join(', ')}`, { todo: WAITING.has(name) ? 'the number conversions (design-doc/01 §5.4)' : undefined }, () => {
    const p = whole(name);
    assert.deepEqual([...p.rejected], [], 'every function compiles');
    p.ir.apply(tk.std.verifySSA);
    p.ir.apply(verifyMid);
    const want = fixture(`${name}.js`).stdout;
    for (const e of engines) {
      const r = runWhole(p, e);
      assert.equal(r.stderr, '', `${e}: standard error`);
      assert.equal(r.stdout, want, `${e}: standard output`);
      assert.equal(r.code, 0, `${e}: exit status`);
    }
  });

test("whole programs without mid's optimizer print the same (mid's interpreter)", () => {
  for (const name of ['counter', 'trycatch', 'strmethods']) {
    const r = runWhole(whole(name), 'mid', { optimize: false });
    assert.equal(r.stdout, fixture(`${name}.js`).stdout, name);
  }
});

test('the other corpus programs: what keeps each from compiling whole is reported, and a refused function aborts with a message when called', () => {
  for (const file of PROGRAMS) {
    const name = file.slice(0, -3);
    if (WHOLE.includes(name)) continue;
    const p = whole(name);
    for (const [fn, why] of p.rejected) assert.match(why, /is not compiled yet|CTK-JS-00[46]/, `${name}: ${fn}`);
  }
  const r = runWhole(whole('arrays'), 'wasm');
  assert.equal(r.code, 134);
  assert.match(r.stderr, /^ctk-js: abort: a feature this build does not support yet\n/);
});
