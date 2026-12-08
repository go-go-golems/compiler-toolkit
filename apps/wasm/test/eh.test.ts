import assert from 'node:assert/strict';
import { test } from 'node:test';
import { encode } from '@go-go-golems/ctk-backend/wasm';
import { Trap, WasmException } from '@go-go-golems/ctk-mid';
import type { Func, WasmModule } from '@go-go-golems/ctk-mid';
import { compileWasm } from '../src/compile.ts';
import { compile, instantiate } from '../src/runtime.ts';

const empty = { params: [], results: [] };
const payload = { params: ['i32'], results: [] } as const;
const code = (type: number, body: Func['body']): Func => ({ type, locals: [], body });

function fixture(): WasmModule {
  return {
    types: [empty, { params: [...payload.params], results: [] }, { params: [], results: ['i32'] }],
    imports: [], funcs: [0, 0, 2, 0, 2], tags: [1], tables: [], mems: [], globals: [],
    exports: [
      { name: 'catch', kind: 'func', index: 2 }, { name: 'uncaught', kind: 'func', index: 1 },
      { name: 'null', kind: 'func', index: 3 }, { name: 'reraise', kind: 'func', index: 4 },
    ],
    start: null, elems: [], dataCount: null, datas: [], names: new Map(), customs: [],
    codes: [
      code(0, [{ op: 'i32.const', value: 42 }, { op: 'throw', x: 0 }]),
      code(0, [{ op: 'call', x: 0 }]),
      code(2, [
        { op: 'block', bt: 'i32' },
        { op: 'try_table', catches: [{ kind: 'catch', tag: 0, label: 0 }] },
        { op: 'call', x: 1 }, { op: 'end' }, { op: 'unreachable' }, { op: 'end' },
      ]),
      code(0, [
        { op: 'try_table', catches: [{ kind: 'catch_all', label: 0 }] },
        { op: 'ref.null', ref: 'exnref' }, { op: 'throw_ref' }, { op: 'end' },
      ]),
      code(2, [
        { op: 'block', bt: 'i32' },
        { op: 'try_table', catches: [{ kind: 'catch', tag: 0, label: 0 }] },
        { op: 'block', bt: 'exnref' },
        { op: 'try_table', catches: [{ kind: 'catch_all_ref', label: 0 }] },
        { op: 'call', x: 0 }, { op: 'end' }, { op: 'unreachable' }, { op: 'end' },
        { op: 'throw_ref' }, { op: 'end' },
        { op: 'unreachable' }, { op: 'end' },
      ]),
    ],
  };
}

test('Wasm exceptions cross calls, can be thrown again, and are distinct from traps', () => {
  const bytes = encode(fixture());
  const inst = instantiate(compile(bytes));
  assert.deepEqual(inst.invoke('catch', []), [42]);
  assert.deepEqual(inst.invoke('reraise', []), [42]);
  assert.throws(() => inst.invoke('uncaught', []), e => e instanceof WasmException && e.tag === inst.tags[0]);
  assert.throws(() => inst.invoke('null', []), e => e instanceof Trap && e.message.includes('null exception reference'));
  assert.deepEqual(inst.invoke('catch', []), [42]);
  for (const target of ['x64', 'a64'] as const) assert.match(compileWasm(bytes, { target, verify: true }).asm, /ctkw_exn_raise/);
});
