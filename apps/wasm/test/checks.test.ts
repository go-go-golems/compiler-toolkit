// The bounds-check optimization (opt/checks.ts) is exact: a module whose checks were merged, removed and hoisted into
// versioned loops returns what the module without checks returns, and traps at the same access, after the same stores.
// Each case runs a sequence of calls three ways and compares every outcome and the memory they leave: the reference
// interpreter (no checks), the interpreter after `bounds` and `checks` (in strict mode, where an access that no check
// covered is an error), and natively in the checked build (x86-64, through the spec host). The cases are the shapes
// the passes rely on: loops with induction variables counting up, down and to a bound; a value used after a versioned
// loop; nested loops; checks of one base with a store between them; addresses that wrap modulo 2^32.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tk } from '@go-go-golems/compiler-toolkit';
import { compile, instantiate } from '../src/runtime.ts';
import { Trap } from '../src/numeric.ts';
import { boundsChecks } from '../src/backend/legalize.ts';
import { checkOpt } from '../src/opt/index.ts';
import { runScript } from '../src/spec/runner.ts';
import { runScriptNative } from '../src/spec/native.ts';
import { buildHost } from '../src/native/build.ts';
import { I, wasm } from './asm.ts';

const PAGE = 65536;
const loop = (...body: number[][]): number[] => [...I.loop(), ...body.flat(), ...I.end];
// fill(base): for (i = 0; i != 256; i += 4) mem[base + i] = i + 1; return i
const fill = [
  loop(
    [...I.get(0), ...I.get(1), ...I['i32.add'], ...I.get(1), ...I.i32(1), ...I['i32.add'], ...I.store()],
    [...I.get(1), ...I.i32(4), ...I['i32.add'], ...I.tee(1), ...I.i32(256), ...I['i32.ne'], ...I.br_if(0)],
  ),
  I.get(1),
].flat();
// sum(base): s = 0; for (i = 0; i != 64; i += 4) s += mem[base + i]; return s + i  (s and i are used after the loop)
const sum = [
  loop(
    [...I.get(0), ...I.get(1), ...I['i32.add'], ...I.load(), ...I.get(2), ...I['i32.add'], ...I.set(2)],
    [...I.get(1), ...I.i32(4), ...I['i32.add'], ...I.tee(1), ...I.i32(64), ...I['i32.ne'], ...I.br_if(0)],
  ),
  [...I.get(2), ...I.get(1), ...I['i32.add']],
].flat();
// nest(base): for (j = 0; j != 4; j++) for (i = 0; i != 64; i += 8) mem[base + j*256 + i] = mem[base + j*256 + i + 4] + j
const nest = [
  loop(
    [...I.i32(0), ...I.set(2)],
    loop(
      [...I.get(0), ...I.get(1), ...I.i32(8), ...I['i32.shl'], ...I['i32.add'], ...I.get(2), ...I['i32.add'], ...I.tee(3)],
      [...I.get(3), ...I.load(4), ...I.get(1), ...I['i32.add'], ...I.store()],
      [...I.get(2), ...I.i32(8), ...I['i32.add'], ...I.tee(2), ...I.i32(64), ...I['i32.ne'], ...I.br_if(0)],
    ),
    [...I.get(1), ...I.i32(1), ...I['i32.add'], ...I.tee(1), ...I.i32(4), ...I['i32.ne'], ...I.br_if(0)],
  ),
  I.get(1),
].flat();
// down(base): i = 64; do { i -= 4; mem[base + i] = i } while (i != 0); return 7
const down = [
  [...I.i32(64), ...I.set(1)],
  loop(
    [...I.get(1), ...I.i32(-4), ...I['i32.add'], ...I.set(1)],
    [...I.get(0), ...I.get(1), ...I['i32.add'], ...I.get(1), ...I.store()],
    [...I.get(1), ...I.i32(0), ...I['i32.ne'], ...I.br_if(0)],
  ),
  I.i32(7),
].flat();
// ltu(base): i = 0; do { mem[base + i + 8] = i; i += 4 } while (i < 100); return i
const ltu = [
  loop(
    [...I.get(0), ...I.get(1), ...I['i32.add'], ...I.get(1), ...I.store(8)],
    [...I.get(1), ...I.i32(4), ...I['i32.add'], ...I.tee(1), ...I.i32(100), ...I['i32.lt_u'], ...I.br_if(0)],
  ),
  I.get(1),
].flat();
// table(x): for (i = 0; i != 32; i++) s += mem[((x + i) & 255) << 2]  (a masked index: a constant range)
const table = [
  loop(
    [...I.get(0), ...I.get(1), ...I['i32.add'], ...I.i32(255), ...I['i32.and'], ...I.i32(2), ...I['i32.shl'], ...I.load(), ...I.get(2), ...I['i32.add'], ...I.set(2)],
    [...I.get(1), ...I.i32(1), ...I['i32.add'], ...I.tee(1), ...I.i32(32), ...I['i32.ne'], ...I.br_if(0)],
  ),
  I.get(2),
].flat();
const add = (k: number) => [...I.i32(k), ...I['i32.add']];
const funcs: [name: string, locals: number, body: number[]][] = [
  ['fill', 1, fill],
  ['load', 0, [...I.get(0), ...I.load()]],
  // two stores (barriers), then two loads of one base that may wrap: x = -8 reads addresses 0 and 8
  ['wrap', 0, [...I.get(0), ...add(8), ...I.i32(7), ...I.store(), ...I.get(0), ...add(16), ...I.i32(9), ...I.store(), ...I.get(0), ...add(8), ...I.load(), ...I.get(0), ...add(16), ...I.load(), ...I['i32.add']]],
  // two loads of one base, the second always out of bounds: merged, the trap comes first, which nothing observes
  ['two', 0, [...I.get(0), ...I.load(), ...I.get(0), ...add(PAGE), ...I.load(), ...I['i32.add']]],
  // a store, then an access out of bounds: the store must happen
  ['st', 0, [...I.get(0), ...I.i32(42), ...I.store(), ...I.get(0), ...add(PAGE), ...I.i32(1), ...I.store(), ...I.i32(0)]],
  // offset=8 then offset=4 of one base (the second is covered); then (x + 8) and x with offset 8: not the same address under wrap
  ['dom', 0, [...I.get(0), ...I.load(8), ...I.get(0), ...I.load(4), ...I['i32.add'], ...I.get(0), ...add(8), ...I.load(), ...I['i32.add'], ...I.get(0), ...I.load(8), ...I['i32.add']]],
  ['sum', 2, sum],
  ['nest', 3, nest],
  ['down', 1, down],
  ['ltu', 1, ltu],
  ['table', 2, table],
];
const bytes = wasm({
  types: [[['i32'], ['i32']]],
  funcs: funcs.map(([name, locals, body]) => ({ type: 0, locals: Array(locals).fill('i32'), export: name, body: [body] })),
  memory: 1,
});

const calls: [string, number][] = [
  ['fill', 0], ['load', 252], ['fill', PAGE - 128], ['load', PAGE - 128], ['load', PAGE - 4], ['fill', PAGE - 256],
  ['wrap', -8], ['load', 0], ['load', 8], ['wrap', PAGE - 12], ['load', PAGE - 4], ['wrap', PAGE - 24],
  ['two', 0], ['two', -4],
  ['st', 100], ['load', 100],
  ['dom', 100], ['dom', -8], ['dom', PAGE - 12], ['dom', PAGE - 16], ['dom', PAGE - 9],
  ['sum', 0], ['sum', 200], ['sum', PAGE - 64], ['sum', PAGE - 60], ['sum', -64],
  ['nest', 1000], ['load', 1000], ['load', 1256], ['nest', PAGE - 800], ['load', PAGE - 800], ['load', PAGE - 32],
  ['down', 3000], ['load', 3060], ['down', PAGE - 32], ['load', PAGE - 4], ['load', PAGE - 32],
  ['ltu', 4000], ['load', 4104], ['ltu', PAGE - 100], ['load', PAGE - 92], ['load', PAGE - 4],
  ['table', 0], ['table', 250], ['table', 1 << 30],
];

type Outcome = { value: number } | { trap: string };
function run(c: ReturnType<typeof compile>): Outcome[] {
  const inst = instantiate(c);
  return calls.map(([f, x]) => {
    try {
      return { value: inst.invoke(f, [x | 0])[0] as number };
    } catch (e) {
      if (e instanceof Trap) return { trap: e.message };
      throw e;
    }
  });
}

const reference = run(compile(bytes));

test('check optimization: the cases trap where the unchecked module traps', () => {
  assert.ok(reference.some(o => 'trap' in o) && reference.some(o => 'value' in o));
});

test('check optimization on the interpreter: same outcomes, strict mode, valid SSA', () => {
  const c = compile(bytes);
  c.ir.apply(boundsChecks);
  c.ir.apply(checkOpt);
  c.ir.apply(tk.std.verifySSA);
  const kinds = c.ir.fns.flatMap(f => f.values().map(v => v.kind));
  assert.ok(kinds.includes('mem.checks'), 'some checks merged');
  assert.ok(kinds.includes('mem.inbounds'), 'some loops versioned');
  assert.deepEqual(run(c), reference);
});

test('check optimization natively (x86-64 checked build): same outcomes', async () => {
  const dir = join(dirname(fileURLToPath(import.meta.url)), '../out/test-checks');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'checks.wasm'), bytes);
  const commands: unknown[] = [{ type: 'module', line: 1, filename: 'checks.wasm' }];
  calls.forEach(([f, x], i) => {
    const action = { type: 'invoke', field: f, args: [{ type: 'i32', value: String(x >>> 0) }] };
    const o = reference[i];
    commands.push(
      'value' in o
        ? { type: 'assert_return', line: i + 2, action, expected: [{ type: 'i32', value: String(o.value >>> 0) }] }
        : { type: 'assert_trap', line: i + 2, action, text: o.trap, expected: [] },
    );
  });
  writeFileSync(join(dir, 'checks.json'), JSON.stringify({ commands }));
  // the interpreter runs the same script (a check of the script itself)
  const ri = runScript('checks', { suite: 'v2', dir, legalize: ['bounds', 'checks'] });
  assert.deepEqual(ri.failures, []);
  const work = join(dirname(fileURLToPath(import.meta.url)), '../out/native');
  const host = buildHost(work);
  for (const checked of [true, false]) {
    const r = await runScriptNative('checks', { suite: 'v2', dir, checked, work: join(dir, checked ? 'checked' : 'plain'), libDir: work, host, verify: true });
    assert.deepEqual(r.failures, []);
    assert.equal(r.passed, calls.length + 1);
  }
});

for (const [suite, name] of [
  ['v1', 'address'],
  ['v1', 'memory_trap'],
  ['v2', 'memory'],
  ['v2', 'float_memory'],
  ['v2', 'memory_copy'],
  ['v2', 'memory_fill'],
] as const)
  test(`check optimization: spec ${suite} ${name} on the interpreter`, () => {
    const r = runScript(name, { suite, legalize: ['bounds', 'checks'] });
    assert.deepEqual(r.failures, []);
    assert.ok(r.passed > 0);
  });
