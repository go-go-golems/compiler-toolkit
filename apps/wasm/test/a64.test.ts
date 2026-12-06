// The AArch64 backend on any machine: its immediate encodings (a64/imm.ts) against values worked out by hand, and
// whole modules compiled to AArch64 text and assembled (aarch64-linux-gnu-as on other machines, `as` on an AArch64
// one; skipped when neither is installed). Running the code is the native tests' job on an AArch64 machine
// (native.test.ts and differential.ts pick the machine's own target).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { addImm, fmovImm, logicalImm, movImm } from '../src/backend/a64/imm.ts';
import { compileWasm } from '../src/backend/compile.ts';
import { UnsupportedError } from '../src/module.ts';
import { FEATURES, specDir } from '../src/spec/runner.ts';

test('a64 add/sub immediates: 12 bits, or 12 bits shifted by 12', () => {
  for (const k of [0, 1, 4095, 4096, 0xfff000, 0x123000]) assert.ok(addImm(k), String(k));
  for (const k of [-1, 4097, 0x1001000, 0x123456]) assert.ok(!addImm(k), String(k));
});

test('a64 bitmask immediates', () => {
  const yes: [bigint, number][] = [
    [0xffn, 32], [0x80000000n, 32], [0xfffffffen, 32], [0x00ff00ffn, 32], [0x55555555n, 32], [0x7fffffffn, 32],
    [0x5555555555555555n, 64], [0xffn, 64], [0x8000000000000000n, 64], [0x0000ffff0000ffffn, 64], [0xfffffffffffffff0n, 64],
    [0x3333333333333333n, 64], [0x7ffffffffffffffen, 64],
  ];
  const no: [bigint, number][] = [
    [0n, 32], [0xffffffffn, 32], [0x12345678n, 32], [0x00ff00fen, 32], [0n, 64], [0xffffffffffffffffn, 64], [0x123n, 64], [0x00ff00ff00ff00fen, 64],
  ];
  for (const [x, w] of yes) assert.ok(logicalImm(x, w), `${x.toString(16)}/${w}`);
  for (const [x, w] of no) assert.ok(!logicalImm(x, w), `${x.toString(16)}/${w}`);
  assert.ok(logicalImm(-2, 32) && logicalImm(-16n, 64), 'negative values are taken modulo 2^w');
});

test('a64 constants: movz/movn/movk and orr', () => {
  assert.deepEqual(movImm('x0', 0n, 64), ['mov x0, xzr']);
  assert.deepEqual(movImm('w0', -1, 32), ['movn w0, #0']);
  assert.deepEqual(movImm('x0', -1n, 64), ['movn x0, #0']);
  assert.deepEqual(movImm('w1', 0x9e3779b9, 32), ['movz w1, #0x79b9, lsl #0', 'movk w1, #0x9e37, lsl #16']);
  assert.deepEqual(movImm('x2', 0x1234000000005678n, 64), ['movz x2, #0x5678, lsl #0', 'movk x2, #0x1234, lsl #48']);
  assert.deepEqual(movImm('x3', -0x10000n, 64), ['movn x3, #0xffff, lsl #0']);
  assert.deepEqual(movImm('x4', 0x5555555555555555n, 64), ['orr x4, xzr, #0x5555555555555555']);
  assert.deepEqual(movImm('x5', 0xc3e0000000000000n, 64), ['movz x5, #0xc3e0, lsl #48']);
});

test('a64 fmov immediates', () => {
  const f32 = (x: number) => new Uint32Array(new Float32Array([x]).buffer)[0];
  const f64 = (x: number) => new BigUint64Array(new Float64Array([x]).buffer)[0];
  for (const x of [1, 0.5, 2, 31, -1, -0.125, 1.0625, 0.1328125, 15.5])
    assert.equal(fmovImm(f32(x), 32) !== null && fmovImm(f64(x), 64) !== null, true, String(x));
  for (const x of [0, 0.1, 32, 0.0625, 1.03125, -0]) assert.equal(fmovImm(f64(x), 64), null, String(x));
  assert.equal(fmovImm(f64(2), 64), '2.0');
});

/** the assembler for AArch64 text on this machine, or null */
function assembler(): string | null {
  for (const as of process.arch === 'arm64' ? ['as', 'aarch64-linux-gnu-as'] : ['aarch64-linux-gnu-as'])
    try {
      execFileSync(as, ['--version'], { stdio: 'ignore' });
      return as;
    } catch {
      /* not installed */
    }
  return null;
}

const as = assembler();
const work = join(dirname(fileURLToPath(import.meta.url)), '../out/a64-asm');
// spec scripts whose modules cover the scalar instruction set: integers, floats, conversions, memory, calls,
// tables, bulk memory, multi-value
const SCRIPTS: [suite: 'v1' | 'v2', name: string][] = [
  ['v1', 'i32'], ['v1', 'i64'], ['v1', 'f32'], ['v1', 'f64'], ['v1', 'conversions'],
  ['v1', 'address'], ['v1', 'memory_trap'], ['v1', 'call_indirect'], ['v1', 'br_table'], ['v1', 'select'], ['v1', 'left-to-right'],
  ['v2', 'bulk'], ['v2', 'table_copy'], ['v2', 'func'], ['v2', 'conversions'], ['v2', 'simd_address'],
  // NEON: every SIMD script (each SIMD instruction appears in one)
  ...readdirSync(specDir('v2')).filter(f => /^simd_.*\.json$/.test(f)).map(f => ['v2', f.slice(0, -5)] as ['v2', string]),
];

test('a64: spec modules compile to text that assembles, both builds', { skip: as ? false : 'no AArch64 assembler' }, () => {
  mkdirSync(work, { recursive: true });
  let n = 0;
  for (const [suite, name] of SCRIPTS) {
    const dir = specDir(suite);
    const script = JSON.parse(readFileSync(join(dir, `${name}.json`), 'utf8')) as { commands: { type: string; filename?: string }[] };
    const files = [...new Set(script.commands.filter(c => c.type === 'module').map(c => c.filename!))];
    for (const file of files)
      for (const checked of [false, true]) {
        let asm: string;
        try {
          asm = compileWasm(new Uint8Array(readFileSync(join(dir, file))), { features: FEATURES[suite], checked, target: 'a64', verify: true, name: file }).asm;
        } catch (e) {
          if (e instanceof UnsupportedError) continue; // modules every engine refuses (none expected)
          throw e;
        }
        const s = join(work, `${suite}-${file}${checked ? '.checked' : ''}.s`);
        writeFileSync(s, asm);
        execFileSync(as!, [s, '-o', s.replace(/\.s$/, '.o')]);
        n++;
      }
  }
  assert.ok(n > 100, `${n} modules assembled`);
});
