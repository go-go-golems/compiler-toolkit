import assert from 'node:assert/strict';
import { test } from 'node:test';
import { tk } from '@go-go-golems/compiler-toolkit';
import { WasmException, verifyMid } from '@go-go-golems/ctk-mid';
import { compile, instantiate } from '../src/runtime.ts';
import { I, wasm } from './asm.ts';

test('exceptions unwind calls, preserve local state and can be rethrown', () => {
  const data = wasm({
    types: [[['i32'], []], [[], []], [[], ['i32', 'exnref']], [[], ['i32']]],
    tags: [{ type: 0, export: 'error' }],
    funcs: [
      { type: 0, body: [I.get(0), [0x08, 0]], export: 'raise' },
      { type: 1, body: [I.i32(13), I.call(0)] },
      { type: 3, locals: ['i32'], body: [
        I.block('i32'),
        I.block(2),
        [0x1f, 0x40, 1, 1, 0, 0], // catch_ref into the inner block
        I.i32(29), I.set(0), I.call(1), I.end, I.unreachable,
        I.end, [0x0a], // the rethrow is outside the handler
        I.end,
      ], export: 'rethrow' },
      { type: 3, locals: ['i32'], body: [
        I.block('i32'),
        [0x1f, 0x40, 1, 0, 0, 0],
        I.i32(29), I.set(0), I.call(1), I.end, I.unreachable,
        I.end, I.get(0), I['i32.add'],
      ], export: 'catch' },
      { type: 1, locals: ['exnref'], body: [I.get(0), [0x0a]], export: 'null' },
    ],
  });
  const compiled = compile(data);
  compiled.ir.apply(tk.std.verifySSA);
  compiled.ir.apply(verifyMid);
  const inst = instantiate(compiled);
  assert.deepEqual(inst.invoke('catch', []), [42]);
  const tag = inst.export('error')?.value;
  for (const [name, args] of [['raise', [13]], ['rethrow', []]] as const)
    assert.throws(() => inst.invoke(name, [...args]), error =>
      error instanceof WasmException && error.tag === tag && error.payload.length === 1 && error.payload[0] === 13);
  assert.throws(() => inst.invoke('null', []), { name: 'Trap', message: 'null exception reference' });
  assert.deepEqual(inst.invoke('catch', []), [42]);
});
