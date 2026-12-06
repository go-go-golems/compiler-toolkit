// The legalizations keep the IR executable: the spec scripts that exercise memory accesses pass on the interpreter
// after them (`npm run spec -- --legalize bounds` runs the whole suite so).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runScript } from '../src/spec/runner.ts';
import { compile } from '../src/runtime.ts';
import { boundsChecks } from '../src/backend/legalize.ts';

for (const [suite, name] of [
  ['v1', 'address'],
  ['v1', 'memory_trap'],
  ['v2', 'memory'],
  ['v2', 'float_memory'],
] as const)
  test(`bounds checks: spec ${suite} ${name}`, () => {
    const r = runScript(name, { suite, legalize: ['bounds'] });
    assert.deepEqual(r.failures, []);
    assert.ok(r.passed > 0);
  });

test('bounds checks: one mem.check before each access, with its offset and width', () => {
  const { ir } = compileTiny();
  ir.apply(boundsChecks);
  const kinds = ir.fns[0].values().map(v => (v.kind === 'mem.check' ? `check ${v.attrs.offset} ${v.attrs.bytes}` : v.kind));
  assert.deepEqual(kinds.filter(k => k.startsWith('check') || k.includes('load') || k.includes('store')), [
    'check 4 2',
    'i32.load16_u',
    'check 0 8',
    'f64.store',
  ]);
});

/** (func (param i32) (f64.store (local.get 0) (f64.convert_i32_u (i32.load16_u offset=4 (local.get 0))))) */
function compileTiny() {
  const body = [0x00, 0x20, 0x00, 0x20, 0x00, 0x2f, 0x01, 0x04, 0xb8, 0x39, 0x03, 0x00, 0x0b];
  const bytes = [
    0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00,
    0x01, 0x05, 0x01, 0x60, 0x01, 0x7f, 0x00, // type: (i32) -> ()
    0x03, 0x02, 0x01, 0x00, // func 0: type 0
    0x05, 0x03, 0x01, 0x00, 0x01, // memory 1 page
    0x0a, body.length + 2, 0x01, body.length, ...body,
  ];
  return compile(new Uint8Array(bytes));
}
