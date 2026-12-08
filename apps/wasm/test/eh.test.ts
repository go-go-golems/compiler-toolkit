// Exception handling (the final proposal): the decoder, the validator, the translation and the interpreter.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CompileError, WASM2, tagTypes } from '@go-go-golems/ctk-mid';
import type { Features } from '@go-go-golems/ctk-mid';
import { decode } from '../src/binary.ts';
import { validate } from '../src/validate.ts';
import { Exn, Instance, WasmException, compile, instantiate } from '../src/runtime.ts';
import { I, T, wasm } from './asm.ts';
import { Trap } from '@go-go-golems/ctk-mid';

const EH: Features = { ...WASM2, exceptions: true };

const refuses = (f: () => unknown, kind: 'malformed' | 'invalid', message: string) =>
  assert.throws(f, (e: unknown) => e instanceof CompileError && e.kind === kind && e.message.startsWith(message));

test('decodes a tag section, tag imports and exports, and exnref', () => {
  const bytes = wasm({
    types: [
      [['i32'], []], // 0: the tag's type
      [[], ['i32']], // 1: a function
    ],
    importTags: [{ module: 'm', name: 'imported', type: 0 }],
    tags: [0],
    funcs: [{ type: 1, body: [I.i32(0)], export: 'f' }],
  });
  const m = decode(bytes, { features: EH });
  assert.deepEqual(tagTypes(m), [{ params: ['i32'], results: [] }, { params: ['i32'], results: [] }]);
  assert.deepEqual(m.tags, [0]);
  validate(m, EH);
  // without the feature, the tag section is malformed, as are exnref and the instructions
  refuses(() => decode(wasm({ types: [[[], ['i32']]], tags: [0], funcs: [{ type: 1, body: [I.i32(0)] }] })), 'malformed', 'malformed section id');
  refuses(() => decode(wasm({ types: [[[], ['i32']]], importTags: [{ module: 'm', name: 'x', type: 0 }], funcs: [{ type: 1, body: [I.i32(0)] }] })), 'malformed', 'malformed import kind');
  const exnLocal = wasm({ types: [[[], ['exnref']]], funcs: [{ type: 0, locals: ['exnref'], body: [] }] });
  refuses(() => decode(exnLocal), 'malformed', 'malformed value type');
  decode(exnLocal, { features: EH });
  refuses(() => decode(wasm({ types: [[[], []]], funcs: [{ type: 0, body: [I.throw_ref] }] })), 'malformed', 'illegal opcode');
  decode(wasm({ types: [[[], []]], tags: [0], funcs: [{ type: 0, body: [I.throw(0), I.ref_null('exnref'), I.throw_ref] }] }), { features: EH });
});

test('validates tags and the exception instructions', () => {
  // a tag's type may not have results
  refuses(
    () => validate(decode(wasm({ types: [[[], ['i32']]], tags: [0], funcs: [{ type: 0, body: [] }] }), { features: EH }), EH),
    'invalid',
    'invalid tag type',
  );
  // an unknown tag index
  refuses(
    () => validate(decode(wasm({ types: [[[], []]], tags: [0], funcs: [{ type: 0, body: [I.throw(1)] }] }), { features: EH }), EH),
    'invalid',
    'unknown tag 1',
  );
  // a catch clause's label must take the tag's parameters (and the exnref of catch_ref): this tag wants two i32s
  refuses(
    () =>
      validate(
        decode(
          wasm({
            types: [
              [['i32', 'i32'], []],
              [[], ['i32']],
            ],
            tags: [0],
            funcs: [{ type: 1, body: [I.try_table('i32', [[0, 0, 0]]), I.i32(0), I.end] }],
          }),
          { features: EH },
        ),
        EH,
      ),
    'invalid',
    'type mismatch',
  );
  // the same module with the clause inside a block that matches
  validate(
    decode(
      wasm({
        types: [
          [['i32'], []],
          [[], ['i32']],
        ],
        tags: [0],
        funcs: [
          {
            type: 1,
            body: [I.block('i32'), I.try_table('i32', [[0, 0, 0]]), I.i32(0), I.drop, I.i32(0), I.end, I.end],
          },
        ],
      }),
      { features: EH },
    ),
    EH,
  );
  // catch_all must be last
  refuses(
    () =>
      validate(
        decode(
          wasm({
            types: [
              [[], []],
              [[], []],
            ],
            tags: [0],
            funcs: [{ type: 1, body: [I.block(), I.try_table(null, [[2, 0], [0, 0, 0]]), I.end, I.end] }],
          }),
          { features: EH },
        ),
        EH,
      ),
    'invalid',
    'catch_all must be last',
  );
});

// the interpreter: a thrower of tag 1 with an i32 payload, and catchers
const throwCatch = () =>
  instantiate(
    compile(
      wasm({
        types: [
          [['i32'], []], // 0: the tag
          [[], ['i32']], // 1
        ],
        tags: [0],
        funcs: [
          { type: 1, body: [I.i32(42), I.throw(0)], export: 'throw42' },
          {
            type: 1,
            body: [I.block('i32'), I.try_table('i32', [[0, 0, 0]]), I.call(0), I.end, I.end],
            export: 'catch',
          },
        ],
      }),
      EH,
    ),
  );

test('the interpreter catches a throw across a call', () => {
  const inst = throwCatch();
  assert.deepEqual(inst.invoke('catch', []), [42]);
  // uncaught: the exception leaves the exported function
  assert.throws(() => inst.invoke('throw42', []), (e: unknown) => e instanceof WasmException && (e as WasmException).exn instanceof Exn);
});

test('the interpreter: catch_all_ref, a saved exnref, throw_ref, and identity', () => {
  const inst = instantiate(
    compile(
      wasm({
        types: [
          [['i32'], []], // 0: the tag
          [[], ['i32']], // 1
        ],
        tags: [0],
        funcs: [
          { type: 1, body: [I.i32(5), I.throw(0)], export: 'thrower' },
          {
            type: 1,
            locals: ['exnref'],
            body: [
              // x = (block (result exnref) (drop (try_table (result i32) catch_all_ref → 0 (call thrower))); ref.null)
              I.block('exnref'),
              I.try_table('i32', [[3, 0]]),
              I.call(0),
              I.end,
              I.drop,
              I.ref_null('exnref'),
              I.end,
              I.set(0),
              // rethrow it and catch the payload: 5
              I.block('i32'),
              I.try_table('i32', [[0, 0, 0]]),
              I.get(0),
              I.throw_ref,
              I.i32(-1),
              I.end,
              I.end,
            ],
            export: 'rethrow',
          },
        ],
      }),
      EH,
    ),
  );
  assert.deepEqual(inst.invoke('rethrow', []), [5]);
});

test('the interpreter: an outer try_table catches what an inner one does not', () => {
  const inst = instantiate(
    compile(
      wasm({
        types: [
          [['i32'], []], // 0: the tag with an i32 payload
          [[], []], // 1: another tag, no payload
          [[], ['i32']], // 2
        ],
        tags: [0, 1],
        funcs: [
          {
            type: 2,
            body: [
              I.block('i32'), // $out, label 3 from the inner body
              I.try_table('i32', [[0, 0, 0]]), // outer: catch tag 0 → $out
              I.block(), // $void, label 1 from the inner body
              I.try_table('i32', [[0, 1, 0]]), // inner: catch tag 1 → $void
              I.i32(99),
              I.throw(0),
              I.i32(0), // dead
              I.end, // inner try_table
              I.drop, // dead
              I.end, // $void
              I.i32(-7), // the outer fall-through's result (not reached here)
              I.end, // outer try_table
              I.end, // $out
            ],
            export: 'nested',
          },
        ],
      }),
      EH,
    ),
  );
  assert.deepEqual(inst.invoke('nested', []), [99]);
});

test('the interpreter: throw_ref of null traps; exnref locals, globals and parameters', () => {
  const inst = instantiate(
    compile(
      wasm({
        types: [
          [[], ['i32']], // 0
          [['exnref'], ['i32']], // 1
        ],
        globals: [{ type: 'exnref', mutable: true, init: I.ref_null('exnref') }],
        funcs: [
          { type: 0, body: [I.ref_null('exnref'), I.throw_ref], export: 'nullthrow' },
          { type: 1, body: [I.get(0), I.ref_is_null], export: 'isnull' },
        ],
      }),
      EH,
    ),
  );
  assert.throws(() => inst.invoke('nullthrow', []), (e: unknown) => e instanceof Trap && e.message.startsWith('null'));
  assert.deepEqual(inst.invoke('isnull', [null]), [1]);
});
