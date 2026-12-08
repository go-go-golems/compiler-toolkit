// The exception-handling proposal (3.0) end to end on the interpreter: the tag section and tag imports and exports,
// exnref, throw, throw_ref, try_table, and how an exception travels — inside a function, across a call, across a module
// boundary, and out of an export when nobody catches it. The spec's own scripts (`npm run spec -- eh`, the pin in
// src/spec/data.ts) are the broad test; these are the small exact ones, and the ones the scripts cannot say (a tag's
// identity through an import, an uncaught exception at the boundary, no pending check without EH).
//
// The label of a catch clause is resolved in the context *outside* the try_table (its own label is not counted): inside
// `(block $h (try_table (catch $e $h) …))` the clause says 0.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decode } from '../src/binary.ts';
import { validate } from '../src/validate.ts';
import { compile, instantiate, WasmException } from '../src/runtime.ts';
import type { Extern } from '../src/runtime.ts';
import { CompileError, WASM2, WASM_EH } from '@go-go-golems/ctk-mid';
import { E, I, wasm } from './asm.ts';

const refuses = (f: () => unknown, kind: 'malformed' | 'invalid', message: string) =>
  assert.throws(f, (e: unknown) => e instanceof CompileError && e.kind === kind && e.message.startsWith(message));

/** an instance of one module, with the modules it imports from by name */
function run(m: Uint8Array, imports: Record<string, Map<string, Extern>> = {}) {
  const resolve = (module: string, field: string) => imports[module]?.get(field);
  return instantiate(compile(m, WASM_EH), resolve);
}
const isException = (e: unknown) => e instanceof WasmException;

test('the tag section, tag imports and exports, exnref locals', () => {
  const m = decode(
    wasm({
      types: [
        [[], []],
        [['i32'], []],
        [[], ['exnref']],
      ],
      importTags: [{ module: 'test', name: 't', type: 1 }],
      tags: [{ type: 0, export: 'e0' }, { type: 1 }],
      funcs: [{ type: 2, locals: ['exnref'], body: [I.get(0)], export: 'f' }],
    }),
    { features: WASM_EH },
  );
  assert.deepEqual(m.tags, [0, 1]);
  assert.deepEqual(m.imports.map(i => i.desc.kind), ['tag']);
  assert.deepEqual(m.exports, [
    { name: 'f', kind: 'func', index: 0 },
    { name: 'e0', kind: 'tag', index: 1 },
  ]);
  validate(m, WASM_EH);
});

test('a tag section is malformed without the exception-handling feature', () => {
  const bytes = wasm({ types: [[[], []]], tags: [{ type: 0 }], funcs: [] });
  refuses(() => decode(bytes, { features: WASM2 }), 'malformed', 'malformed section id');
  decode(bytes, { features: WASM_EH });
});

test('invalids: a tag with results, an unknown tag, a clause whose label does not have the tag’s parameters', () => {
  refuses(
    () => validate(decode(wasm({ types: [[[], ['i32']]], tags: [{ type: 0 }], funcs: [] }), { features: WASM_EH }), WASM_EH),
    'invalid',
    'non-empty tag result type',
  );
  refuses(
    () => validate(decode(wasm({ types: [[[], []]], funcs: [{ type: 0, body: [E.throw(0)] }] }), { features: WASM_EH }), WASM_EH),
    'invalid',
    'unknown tag 0',
  );
  // (func (try_table (catch 0 0))) with (tag (param i32)): label 0 is the function's, whose results are []
  refuses(
    () =>
      validate(
        decode(
          wasm({
            types: [[[], []], [['i32'], []]],
            tags: [{ type: 1 }],
            funcs: [{ type: 0, body: [E.try_table(null, [{ kind: 'catch', tag: 0, label: 0 }]), I.end] }],
          }),
          { features: WASM_EH },
        ),
        WASM_EH,
      ),
    'invalid',
    'type mismatch',
  );
});

test('throw and catch: the payload reaches the label the clause names', () => {
  // (func (result i32) (block $h (result i32) (try_table (result i32) (catch $e $h) (throw $e (i32.const 42)))
  //   (return)) (i32.const 0))
  const m = wasm({
    types: [[['i32'], []], [[], ['i32']]],
    tags: [{ type: 0 }],
    funcs: [
      {
        type: 1,
        body: [I.block('i32'), E.try_table('i32', [{ kind: 'catch', tag: 0, label: 0 }]), I.i32(42), E.throw(0), I.end, I.return, I.end],
        export: 'f',
      },
    ],
  });
  assert.deepEqual(run(m).invoke('f', []), [42]);
});

test('a payload keeps its type: i32, i64 and f64 through catch', () => {
  // an f32 or f64 payload slot holds the bits of the value (the translator reinterprets); the interpreter gets the
  // value back with the same bits
  const f = (tag: number, value: number[][], result: 'i32' | 'i64' | 'f64') => ({
    type: 4 + ['i32', 'i64', 'f64'].indexOf(result),
    body: [I.block(result), E.try_table(result, [{ kind: 'catch', tag, label: 0 }]), ...value, E.throw(tag), I.end, I.return, I.end],
    export: result,
  });
  const m = wasm({
    types: [
      [[], []],
      [['i32'], []],
      [['i64'], []],
      [['f64'], []],
      [[], ['i32']],
      [[], ['i64']],
      [[], ['f64']],
    ],
    tags: [{ type: 1 }, { type: 2 }, { type: 3 }],
    funcs: [f(0, [I.i32(-7)], 'i32'), f(1, [I.i64(-9007199254740993n)], 'i64'), f(2, [I.f64bits(2.5)], 'f64')],
  });
  const inst = run(m);
  assert.deepEqual(inst.invoke('i32', []), [-7]);
  assert.deepEqual(inst.invoke('i64', []), [-9007199254740993n]);
  assert.deepEqual(inst.invoke('f64', []), [0x4004000000000000n]); // 2.5
});

test('an exception crosses a call, and a caught one is spent', () => {
  // (func $g (throw $e (i32.const 7)))
  // (func (result i32) (block (result i32) (try_table (result i32) (catch $e 0) (call $g) (i32.const 1)) (return))
  //   (i32.const 2))
  // $g returns i32 and throws; the block's result is the catch's label type, i.e. the tag's parameters
  const catching = (callee: number): number[][] => [
    I.block('i32'),
    E.try_table('i32', [{ kind: 'catch', tag: 0, label: 0 }]),
    I.call(callee),
    I.end,
    I.return,
    I.end,
  ];
  const m = wasm({
    types: [[['i32'], []], [[], ['i32']]],
    tags: [{ type: 0 }],
    funcs: [
      { type: 1, body: [I.i32(7), E.throw(0)] }, // $g: (result i32)
      { type: 1, body: catching(0), export: 'f' },
      { type: 1, body: [I.call(0)], export: 'h' },
    ],
  });
  const inst = run(m);
  assert.deepEqual(inst.invoke('f', []), [7]);
  assert.throws(() => inst.invoke('h', []), isException);
  // an uncaught exception leaves no state behind: the next call finds no pending exception
  assert.throws(() => inst.invoke('h', []), isException);
  assert.deepEqual(inst.invoke('f', []), [7]);
});

test('catch_ref takes the exception and throw_ref throws it again', () => {
  // (func (result exnref) (block (result exnref) (try_table (catch_all_ref 0) (throw $e)) (unreachable)))
  const fromCatch = (clauses: Parameters<typeof E.try_table>[1]): number[][] => [
    I.block('exnref'),
    E.try_table(null, clauses),
    E.throw(0),
    I.end,
    I.unreachable,
    I.end,
  ];
  const m = wasm({
    types: [[[], []], [[], ['i32']], [[], ['exnref']]],
    tags: [{ type: 0 }],
    funcs: [
      { type: 1, body: [...fromCatch([{ kind: 'catch_all_ref', label: 0 }]), I.drop, I.i32(5)], export: 'caught' },
      { type: 0, body: [...fromCatch([{ kind: 'catch_all_ref', label: 0 }]), E.throw_ref], export: 'rethrow' },
      // an exnref is a value like any other: it comes out of the block and out of the function
      { type: 2, body: fromCatch([{ kind: 'catch_ref', tag: 0, label: 0 }]), export: 'ref' },
    ],
  });
  const inst = run(m);
  assert.deepEqual(inst.invoke('caught', []), [5]);
  assert.throws(() => inst.invoke('rethrow', []), isException);
  const got = inst.invoke('ref', []);
  assert.equal(got.length, 1);
  assert.notEqual(got[0], null);
});

test('a tag’s identity is the instance’s: an alias of an import is the same tag, a local tag of the same type is not', () => {
  // module M: (tag (export "e0")) (func (export "throw") (throw $e0))
  const exporter = run(
    wasm({
      types: [[[], []]],
      tags: [{ type: 0, export: 'e0' }],
      funcs: [{ type: 0, body: [E.throw(0)], export: 'throw' }],
    }),
  );
  // the importer has M's tag under two names (0 and 1) and a local tag of the same type (2); its function catches one
  // of them around a call to M's throw
  const importer = (tag: number) =>
    wasm({
      types: [[[], []], [[], ['i32']]],
      imports: [{ module: 'M', name: 'throw', type: 0 }],
      importTags: [
        { module: 'M', name: 'e0', type: 0 },
        { module: 'M', name: 'e0', type: 0 },
      ],
      tags: [{ type: 0 }],
      funcs: [
        {
          type: 1,
          body: [I.block(), E.try_table(null, [{ kind: 'catch', tag, label: 0 }]), I.call(0), I.end, I.i32(1), I.return, I.end, I.i32(2)],
          export: 'f',
        },
      ],
    });
  const imports = { M: exporter.exports };
  assert.deepEqual(run(importer(0), imports).invoke('f', []), [2]); // the imported tag
  assert.deepEqual(run(importer(1), imports).invoke('f', []), [2]); // its alias: the same tag
  assert.throws(() => run(importer(2), imports).invoke('f', []), isException); // a local tag of the same type is another
});

test('a tail call in a try_table leaves the handler behind', () => {
  // (func $throw (throw $e)); (func (result i32) (block (try_table (catch $e 0) (return_call $throw)) (i32.const 1))
  //   (i32.const 2))
  // (func $g (result i32) (throw $e (i32.const 7)))
  // (func (result i32) (block (result i32) (try_table (result i32) (catch $e 0) (call|return_call $g)) (return)))
  const body = (call: number[][]): number[][] => [
    I.block('i32'),
    E.try_table('i32', [{ kind: 'catch', tag: 0, label: 0 }]),
    ...call,
    I.end,
    I.return,
    I.end,
  ];
  const m = wasm({
    types: [[['i32'], []], [[], ['i32']]],
    tags: [{ type: 0 }],
    funcs: [
      { type: 1, body: [I.i32(7), E.throw(0)] },
      { type: 1, body: body([E.return_call(0)]), export: 'tail' },
      { type: 1, body: body([I.call(0)]), export: 'call' },
    ],
  });
  const inst = run(m);
  assert.deepEqual(inst.invoke('call', []), [7]);
  assert.throws(() => inst.invoke('tail', []), isException);
});

test('a module without exception handling translates no pending check', () => {
  const plain = wasm({ types: [[[], ['i32']], [[], ['i32']]], funcs: [{ type: 0, body: [I.i32(1)] }, { type: 1, body: [I.call(0)], export: 'f' }] });
  // the exported function is index 1 (no name section: fnNames are f0, f1)
  const kinds = new Set([...compile(plain, WASM2).ir.fn('f1').values()].map((v: { kind: string }) => v.kind));
  assert.equal([...kinds].some(k => k.startsWith('eh.')), false);
  // the same call in a module that has exception handling is checked
  const withEh = wasm({
    types: [[[], []], [[], ['i32']]],
    tags: [{ type: 0 }],
    funcs: [{ type: 1, body: [I.i32(1)] }, { type: 1, body: [I.call(0)], export: 'f' }],
  });
  const ehKinds = new Set([...compile(withEh, WASM_EH).ir.fn('f1').values()].map((v: { kind: string }) => v.kind));
  assert.equal([...ehKinds].some(k => k.startsWith('eh.')), true);
});

// ------------------------------------------------------------------ the legacy form (try, catch, catch_all, rethrow,
// delegate): the one clang 18 emits for setjmp/longjmp. apps/wasm/test/asm.ts E has the encodings.

test('legacy try/catch: the tag is compared and the clause body runs', () => {
  // (func (result i32) (try (result i32) (call $throw) (i32.const 1) (catch $e) (i32.const 42)))
  const m = wasm({
    types: [[[], []], [[], ['i32']]],
    tags: [{ type: 0 }, { type: 0 }],
    funcs: [
      { type: 1, body: [E.throw(0)] },
      { type: 1, body: [E.try('i32'), I.call(0), E.catch(0), I.i32(42), I.end], export: 'caught' },
      // the same with catch_all
      { type: 1, body: [E.try('i32'), I.call(0), E.catch_all, I.i32(43), I.end], export: 'all' },
      // another tag than the clause's: the exception leaves
      { type: 1, body: [E.try('i32'), E.throw(0), E.catch(1), I.i32(44), I.end], export: 'other' },
      // nothing thrown: the try's own value
      { type: 1, body: [E.try('i32'), I.i32(45), E.catch(0), I.i32(46), I.end], export: 'none' },
    ],
  });
  const inst = run(m);
  assert.deepEqual(inst.invoke('caught', []), [42]);
  assert.deepEqual(inst.invoke('all', []), [43]);
  assert.deepEqual(inst.invoke('none', []), [45]);
  assert.throws(() => inst.invoke('other', []), isException);
});

test('legacy catch: the tag’s parameters are on the stack of the clause body', () => {
  // (tag $e (param i32)); (func (result i32) (try (result i32) (throw $e (i32.const 7)) (catch $e) ))
  const m = wasm({
    types: [[['i32'], []], [[], ['i32']]],
    tags: [{ type: 0 }],
    funcs: [{ type: 1, body: [E.try('i32'), I.i32(7), E.throw(0), E.catch(0), I.end], export: 'payload' }],
  });
  assert.deepEqual(run(m).invoke('payload', []), [7]);
});

test('legacy rethrow: the clause rethrows the exception it caught, and an outer try catches it', () => {
  // (func (result i32) (try (result i32)
  //    (try (call $throw) (i32.const 1) (catch_all) (rethrow 0))
  //    (catch $e) (i32.const 5)))
  const m = wasm({
    types: [[[], []], [[], ['i32']]],
    tags: [{ type: 0 }],
    funcs: [
      { type: 1, body: [E.throw(0)] },
      {
        type: 1,
        body: [E.try('i32'), E.try(), I.call(0), I.drop, E.catch_all, E.rethrow(0), I.end, I.i32(2), E.catch(0), I.i32(5), I.end],
        export: 'rethrow',
      },
    ],
  });
  assert.deepEqual(run(m).invoke('rethrow', []), [5]);
  // rethrow 0 with no catch body around it: invalid
  refuses(
    () =>
      validate(
        decode(
          wasm({ types: [[[], []], [[], ['i32']]], tags: [{ type: 0 }], funcs: [{ type: 1, body: [E.try('i32'), E.rethrow(0), E.catch_all, I.i32(5), I.end] }] }),
          { features: WASM_EH },
        ),
        WASM_EH,
      ),
    'invalid',
    'unknown label',
  );
});

test('legacy delegate: the body’s exceptions go to the handler the label names', () => {
  // (func (result i32) (try (result i32)
  //    (try (call $throw) (i32.const 1) delegate 0)
  //    (catch $e) (i32.const 9)))
  // and one that delegates out of the function
  const m = wasm({
    types: [[[], []], [[], ['i32']]],
    tags: [{ type: 0 }],
    funcs: [
      { type: 1, body: [E.throw(0)] },
      {
        type: 1,
        body: [E.try('i32'), E.try(), I.call(0), I.drop, E.delegate(0), I.end, I.i32(2), E.catch(0), I.i32(9), I.end],
        export: 'outer',
      },
      { type: 1, body: [E.try('i32'), I.call(0), E.delegate(0), I.end], export: 'out' },
    ],
  });
  const inst = run(m);
  assert.deepEqual(inst.invoke('outer', []), [9]);
  assert.throws(() => inst.invoke('out', []), isException);
});
