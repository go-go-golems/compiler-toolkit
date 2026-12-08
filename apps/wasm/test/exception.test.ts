import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Func, Instr, WasmModule } from '@go-go-golems/ctk-mid';
import { decode } from '../src/binary.ts';
import { validate } from '../src/validate.ts';
import { encode } from '@go-go-golems/ctk-backend/wasm';
import { compile, instantiate, WasmException } from '../src/runtime.ts';

function bytes(types: WasmModule['types'], tags: WasmModule['tags'], codes: Func[], exports: WasmModule['exports']): Uint8Array {
  const m: WasmModule = {
    types, imports: [], funcs: codes.map(c => c.type), tables: [], mems: [], globals: [], tags,
    exports, start: null, elems: [], dataCount: null, codes, datas: [], names: new Map(), customs: [],
  };
  return encode(m);
}

const ins = (op: string, fields: Partial<Instr> = {}): Instr => ({ op, ...fields });

test('catches a local throw in try_table and branches with the tag payload', () => {
  const module = bytes(
    [{ params: [], results: ['i32'] }, { params: ['i32'], results: [] }],
    [{ type: 1 }],
    [{ type: 0, locals: [], body: [
      ins('try_table', { bt: 'i32', catches: [{ kind: 'catch', tag: 0, label: 0 }] }),
      ins('i32.const', { value: 7 }), ins('throw', { x: 0 }), ins('end'),
    ] }],
    [{ name: 'catch', kind: 'func', index: 0 }],
  );
  assert.deepEqual(instantiate(compile(module)).invoke('catch', []), [7]);
});

// Exercises the throw-catch-param cases from the official try_table tests
// (WebAssembly/spec test/core/exceptions/try_table.wast, commit b07507e80210a8640b7655355714b8e931a0b807).
for (const [type, value] of [
  ['i64', 0x123456789abcdef0n],
  ['f32', 0x3f800000],
  ['f64', 0x3ff0000000000000n],
] as const)
  test(`try_table catch preserves ${type} exception payload`, () => {
    const module = bytes(
      [{ params: [type], results: [type] }, { params: [type], results: [] }],
      [{ type: 1 }],
      [{ type: 0, locals: [], body: [
        ins('try_table', { bt: type, catches: [{ kind: 'catch', tag: 0, label: 0 }] }),
        ins('local.get', { x: 0 }), ins('throw', { x: 0 }), ins('end'),
      ] }],
      [{ name: 'catch', kind: 'func', index: 0 }],
    );
    assert.deepEqual(instantiate(compile(module)).invoke('catch', [value]), [value]);
  });

test('catch_all receives control for any tag and preserves the enclosing label values', () => {
  const module = bytes(
    [{ params: [], results: [] }, { params: ['i32'], results: [] }],
    [{ type: 1 }],
    [{ type: 0, locals: [], body: [
      ins('try_table', { catches: [{ kind: 'catch_all', label: 0 }] }),
      ins('i32.const', { value: 41 }), ins('throw', { x: 0 }), ins('end'),
    ] }],
    [{ name: 'catch_all', kind: 'func', index: 0 }],
  );
  assert.deepEqual(instantiate(compile(module)).invoke('catch_all', []), []);
});

test('a mismatched inner handler continues dispatching at the enclosing try_table', () => {
  const module = bytes(
    [{ params: [], results: ['i32'] }, { params: ['i32'], results: [] }],
    [{ type: 1 }, { type: 1 }],
    [{ type: 0, locals: [], body: [
      ins('try_table', { bt: 'i32', catches: [{ kind: 'catch', tag: 1, label: 0 }] }),
      ins('try_table', { catches: [{ kind: 'catch', tag: 0, label: 0 }] }),
      ins('i32.const', { value: 73 }), ins('throw', { x: 1 }), ins('end'),
      ins('i32.const', { value: 1 }), ins('end'),
    ] }],
    [{ name: 'outer', kind: 'func', index: 0 }],
  );
  assert.deepEqual(instantiate(compile(module)).invoke('outer', []), [73]);
});

test('catches an exception propagated across a Wasm call frame', () => {
  const module = bytes(
    [{ params: [], results: ['i32'] }, { params: [], results: ['i32'] }, { params: ['i32'], results: [] }],
    [{ type: 2 }],
    [
      { type: 0, locals: [], body: [
        ins('try_table', { bt: 'i32', catches: [{ kind: 'catch', tag: 0, label: 0 }] }),
        ins('call', { x: 1 }), ins('end'),
      ] },
      { type: 1, locals: [], body: [ins('i32.const', { value: 99 }), ins('throw', { x: 0 })] },
    ],
    [{ name: 'catch', kind: 'func', index: 0 }],
  );
  assert.deepEqual(instantiate(compile(module)).invoke('catch', []), [99]);
});

test('uncaught exceptions cross the exported boundary; catch_ref and throw_ref preserve identity', () => {
  const module = bytes(
    [
      { params: [], results: ['exnref'] },
      { params: [], results: ['exnref'] },
      { params: ['exnref'], results: [] },
      { params: [], results: [] },
    ],
    [{ type: 3 }],
    [
      { type: 0, locals: [], body: [
        ins('try_table', { bt: 'exnref', catches: [{ kind: 'catch_ref', tag: 0, label: 0 }] }),
        ins('call', { x: 1 }), ins('end'),
      ] },
      { type: 1, locals: [], body: [ins('throw', { x: 0 })] },
      { type: 2, locals: [], body: [ins('local.get', { x: 0 }), ins('throw_ref')] },
      { type: 0, locals: [], body: [
        ins('try_table', { bt: 'exnref', catches: [{ kind: 'catch_all_ref', label: 0 }] }),
        ins('call', { x: 1 }), ins('end'),
      ] },
    ],
    [
      { name: 'caught', kind: 'func', index: 0 },
      { name: 'thrower', kind: 'func', index: 1 },
      { name: 'throw_ref', kind: 'func', index: 2 },
      { name: 'caught_any', kind: 'func', index: 3 },
      { name: 'tag', kind: 'tag', index: 0 },
    ],
  );
  const decoded = decode(module);
  validate(decoded);
  assert.deepEqual(decoded.types[3], { params: [], results: [] });
  const instance = instantiate(compile(module));
  const caught = instance.invoke('caught', [])[0];
  assert.ok(caught instanceof WasmException);
  assert.equal((instance.export('tag')?.value), caught.tag);
  assert.throws(() => instance.invoke('throw_ref', [caught]), e => e === caught);
  assert.throws(() => instance.invoke('thrower', []), e => e instanceof WasmException && e.tag === caught.tag);
  const caughtByCatchAll = instance.invoke('caught_any', [])[0];
  assert.ok(caughtByCatchAll instanceof WasmException);
  assert.throws(() => instance.invoke('throw_ref', [caughtByCatchAll]), e => e === caughtByCatchAll);
});
