// The compiler's pieces: the encoder round-trips through apps/wasm's decoder, errors carry positions, provenance
// leads from instructions back to C lines, and the folding pass computes with wasm's semantics.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compile, CError } from '../src/index.ts';
import { fileResolver } from '../src/resolve.ts';
import { run } from '../src/host.ts';
import { decode, validate } from '@go-go-golems/ctk-wasm';

const dir = join(dirname(fileURLToPath(import.meta.url)), 'programs');
const c = (src: string, opts = {}) => compile(src, 't.c', { resolve: fileResolver([]), ...opts });
const strip = (x: unknown): unknown =>
  JSON.parse(JSON.stringify(x, (k, v) => (k === 'at' || k === 'customs' ? undefined : typeof v === 'bigint' ? `${v}n` : v instanceof Map ? [...v] : v instanceof Uint8Array ? [...v] : v)));

test('the encoder round-trips through the decoder (every test program)', () => {
  for (const p of readdirSync(dir).filter(f => f.endsWith('.c'))) {
    const file = join(dir, p);
    const r = compile(readFileSync(file, 'utf8'), file, { resolve: fileResolver([]) });
    const back = decode(r.bytes);
    validate(back);
    assert.deepEqual(strip(back), strip(r.module), p);
  }
});

test('int main(void) { return 42; }', () => {
  assert.equal(run(c('int main(void) { return 42; }').bytes).code, 42);
});

test('errors have file:line:col', () => {
  const bad: [string, RegExp][] = [
    ['int main(void) {\n  return x;\n}', /^t\.c:2:10: error: use of undeclared identifier 'x'/],
    ['int main(void) {\n  int a[n];\n}', /^t\.c:2:9: error: /],
    ['int f(a) int a; { return a; }', /^t\.c:1:\d+: error: old-style \(K&R\) function definitions are not supported/],
    ['_Complex double z;', /^t\.c:1:1: error: .*_Complex/],
    ['struct s; int main(void) { struct s v; return 0; }', /^t\.c:1:\d+: error: .*incomplete/],
  ];
  for (const [src, re] of bad)
    assert.throws(
      () => c(src),
      (e: unknown) => e instanceof CError && re.test(e.message),
      src,
    );
});

test('provenance: instructions trace back to their C line', () => {
  const r = c('int main(void) {\n  int x = 6;\n  return x * 7;\n}', { opt: 0 });
  const f = r.funcs.find(f => f.name === 'main')!;
  const mul = f.body.findIndex(i => i.op === 'i32.mul');
  assert.ok(mul >= 0);
  assert.match(f.locs[mul]!.where, /^t\.c:3:/);
  assert.equal(f.locs[mul]!.text, 'return x * 7;');
});

test('folding uses wasm semantics (wrapping, i64, floats) and leaves traps alone', () => {
  const r = c(`int main(void) {
    int a = 2147483647 + 0 * 1; unsigned long long b = 0xffffffffffffffffull * 3ull;
    double d = 1.0 / 3.0;
    return (a + 1 < 0) + (b == 0xfffffffffffffffdull) + (d > 0.33);
  }`);
  assert.equal(run(r.bytes).code, 3);
  const trap = c('int z(void) { return 0; } int main(void) { return 1 / z(); }');
  assert.throws(() => run(trap.bytes));
});
