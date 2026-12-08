// The AArch64 backend on any machine (its immediate encodings are packages/backend's test/a64-imm.test.ts): whole
// modules compiled to AArch64 text and assembled (aarch64-linux-gnu-as on other machines, `as` on an AArch64
// one; skipped when neither is installed). Running the code is the native tests' job on an AArch64 machine
// (native.test.ts and differential.ts pick the machine's own target).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileWasm } from '../src/compile.ts';
import { UnsupportedError } from '@go-go-golems/ctk-mid';
import { compile } from '../src/runtime.ts';
import { I, simd, wasm } from './asm.ts';
import { outcomes, scriptAgrees } from './differential.ts';
import type { Calls } from './differential.ts';
import { FEATURES, runScript, specDir } from '../src/spec/runner.ts';
import { runScriptNative } from '../src/spec/native.ts';
import { buildHost } from '../src/native/build.ts';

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

// Addressing (select.ts shareAddresses, hoistInvariants): a load whose index is another load of the same block, both
// with displacements (the inner one's rewrite once left the outer group with an erased index: ctk-c's libc modules
// found it); a loop over an array at 0x10000 (a kbase out of the loop) beside a store at another displacement; a
// loop with a call, whose kbase must stay in it (the callee grows memory).
const at = (k: number) => [...I.i32(k), ...I['i32.add']];
const addrBytes = wasm({
  types: [[['i32'], ['i32']]],
  memory: 2,
  funcs: [
    {
      type: 0, // init: mem[a] = a, mem[0x10000 + a] = 3a for a < 4096
      locals: ['i32'],
      export: 'init',
      body: [
        I.loop(),
        [...I.get(1), ...I.get(1), ...I.store()],
        [...I.get(1), ...I.get(1), ...I.i32(3), ...I['i32.mul'], ...I.store(0x10000)],
        [...I.get(1), ...at(4), ...I.tee(1), ...I.i32(4096), ...I['i32.lt_u'], ...I.br_if(0)],
        I.end,
        I.i32(0),
      ],
    },
    // q = mem[p+4]; mem[q+8] + mem[q+12]: two accesses with index q share an ea, and q is itself rewritten first
    { type: 0, locals: ['i32'], export: 'chain', body: [[...I.get(0), ...I.load(4), ...I.tee(1), ...I.load(8), ...I.get(1), ...I.load(12), ...I['i32.add']]] },
    {
      type: 0, // sum of mem[0x10000 + 4i] for i < n, each also stored at 0x8000 + 4i
      locals: ['i32', 'i32'],
      export: 'sum',
      body: [
        I.loop(),
        [...I.get(1), ...I.i32(2), ...I['i32.shl'], ...I.get(1), ...I.i32(2), ...I['i32.shl'], ...I.load(0x10000), ...I.tee(2), ...I.store(0x8000)],
        [...I.get(2), ...I.get(1), ...I['i32.add'], ...I.set(2)],
        [...I.get(1), ...at(1), ...I.tee(1), ...I.get(0), ...I['i32.lt_u'], ...I.br_if(0)],
        I.end,
        [...I.i32(0x8000), ...I.load(4)],
      ],
    },
  ],
});
const addrCalls: Calls = [['init', 0], ['chain', 0], ['chain', 400], ['chain', 4080], ['chain', 65530], ['sum', 1], ['sum', 1000], ['sum', 1024]];

test('a64 addressing: loads as indices, displacements in registers, out of loops; natively on this machine', () => {
  for (const checked of [false, true]) compileWasm(addrBytes, { target: 'a64', checked, verify: true });
  // the scalar loop's addresses: the vectorizer (which takes `sum` since CTK-015 phase 4c) is off
  const asm = compileWasm(addrBytes, { target: 'a64', vectorize: false }).asm;
  assert.match(asm, /add (x\d+), x28, #16, lsl #12\n(?:.*\n)*?\.L__ctkw_f2_1:\n(?:.*\n)*?  ldr w\d+, \[\1, x\d+\]/, 'sum: [kbase, 4i], the kbase made before the loop');
  return scriptAgrees('a64-addressing', addrBytes, addrCalls, outcomes(compile(addrBytes), addrCalls));
});

// Array entries whose v128 parameter sits where no load immediate reaches (PR #12 review). After 33 i32s, `wide`'s first
// v128 is at [slots + 264]: not a multiple of 16 (ldr q) and past ldur's 255. Its second is at 288 (ldr q). `narrow`'s
// is at 8 (ldur). Each returns its i32 arguments plus the lanes of its v128s. The text assembles; a spec script with
// v128 arguments runs the module on the interpreter and natively on this machine (AArch64 on bling), both builds.
const lanes = (v: number) => [0, 1, 2, 3].flatMap(l => [...I.get(v), ...simd('i32x4.extract_lane', l), ...I['i32.add']]);
const entryBytes = wasm({
  types: [
    [[...Array(33).fill('i32'), 'v128', 'i32', 'v128'], ['i32']],
    [['i32', 'v128'], ['i32']],
  ],
  funcs: [
    { type: 0, locals: [], export: 'wide', body: [[...I.get(0), ...I.get(32), ...I['i32.add'], ...I.get(34), ...I['i32.add'], ...lanes(33), ...lanes(35)]] },
    { type: 1, locals: [], export: 'narrow', body: [[...I.get(0), ...lanes(1)]] },
  ],
});

test('a64 array entries: v128 arguments at any slot offset, assembled and run natively (PR #12 review)', { skip: as ? false : 'no AArch64 assembler' }, async () => {
  const asm = compileWasm(entryBytes, { target: 'a64', verify: true }).asm;
  assert.doesNotMatch(asm, /ldr q\d+, \[x19, #264\]/);
  mkdirSync(work, { recursive: true });
  const s = join(work, 'entries.s');
  writeFileSync(s, asm);
  execFileSync(as!, [s, '-o', s.replace(/\.s$/, '.o')]);

  const name = 'a64-entries';
  const dir = join(dirname(fileURLToPath(import.meta.url)), `../out/test-${name}`);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `${name}.wasm`), entryBytes);
  const i32 = (n: number) => ({ type: 'i32', value: String(n) });
  const v = (...l: number[]) => ({ type: 'v128', lane_type: 'i32', value: l.map(String) });
  const call = (field: string, args: unknown[], result: number, line: number) => ({ type: 'assert_return', line, action: { type: 'invoke', field, args }, expected: [i32(result)] });
  const commands = [
    { type: 'module', line: 1, filename: `${name}.wasm` },
    // 1 + 33 + 1000, plus 100 + 200 + 300 + 400, plus 1 + 2 + 3 + 4
    call('wide', [...Array.from({ length: 33 }, (_, i) => i32(i + 1)), v(100, 200, 300, 400), i32(1000), v(1, 2, 3, 4)], 2044, 2),
    call('narrow', [i32(5), v(10, 20, 30, 40)], 105, 3),
  ];
  writeFileSync(join(dir, `${name}.json`), JSON.stringify({ commands }));
  assert.deepEqual(runScript(name, { suite: 'v2', dir }).failures, []);
  const lib = join(dirname(fileURLToPath(import.meta.url)), '../out/native');
  const host = buildHost(lib);
  for (const checked of [false, true]) {
    const r = await runScriptNative(name, { suite: 'v2', dir, checked, work: join(dir, checked ? 'checked' : 'plain'), libDir: lib, host, verify: true });
    assert.deepEqual(r.failures, [], checked ? 'checked build' : 'plain build');
    assert.equal(r.passed, 3);
  }
});
