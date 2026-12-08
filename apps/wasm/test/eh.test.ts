// Exception handling in the decoder and the validator: the tag section (13), tag imports and exports, exnref,
// throw, throw_ref and try_table with its four catch clauses, and what the validator refuses.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decode } from '../src/binary.ts';
import { validate } from '../src/validate.ts';
import { CompileError, WASM1, WASM2, WASM2_EH } from '@go-go-golems/ctk-mid';
import type { Features } from '@go-go-golems/ctk-mid';
import type { ModuleDef } from './asm.ts';
import { I, T, wasm } from './asm.ts';

/** decode with exception handling on (Wasm 3.0's features; WASM2, the v2 suite's draft, has no exception handling) */
const decodeEH = (bytes: Uint8Array, opts: { features?: Features } = {}) => decode(bytes, { features: WASM2_EH, ...opts });

const refuses = (f: () => unknown, kind: 'malformed' | 'invalid', message: string) =>
  assert.throws(f, (e: unknown) => e instanceof CompileError && e.kind === kind && e.message.startsWith(message));

/** a module with one tag "e" of type [] -> [] and tag 0 in scope */
const withTag = (funcs: ModuleDef['funcs'], extra: Partial<ModuleDef> = {}) =>
  wasm({
    types: [
      [[], []],
      [['i32'], []],
    ],
    tags: [{ type: 0, export: 'e' }],
    funcs,
    ...extra,
  });

test('the tag section decodes, and a tag exports with kind 4', () => {
  const m = decodeEH(withTag([{ type: 0, body: [] }]));
  assert.deepEqual(m.tags, [{ type: 0 }]);
  assert.deepEqual(m.exports, [{ name: 'e', kind: 'tag', index: 0 }]);
  validate(m);
});

test('a tag import precedes the tag section in the tag index space', () => {
  const bytes = wasm({
    types: [[[], []]],
    importTags: [{ module: 'm', name: 't', type: 0 }],
    tags: [{ type: 0 }],
    funcs: [{ type: 0, body: [I.throw(1)] }],
  });
  const m = decodeEH(bytes);
  assert.equal(m.imports[0].desc.kind, 'tag');
  assert.deepEqual(m.tags, [{ type: 0 }]);
  validate(m);
});

test('exnref is a value type: in a function type, a local and ref.null', () => {
  const m = decodeEH(
    wasm({
      types: [[[], ['exnref']]],
      funcs: [{ type: 0, locals: ['exnref'], body: [I.get(0), [0x1a], [0xd0, 0x69]] }],
    }),
  );
  assert.deepEqual(m.types[0].results, ['exnref']);
  assert.deepEqual(m.codes[0].locals, ['exnref']);
  assert.equal(m.codes[0].body.at(-1)!.ref, 'exnref');
  validate(m);
});

test('try_table decodes its block type, its catch clauses and its body, kept flat', () => {
  const m = decodeEH(
    withTag([
      {
        type: 0,
        body: [I.try_table(null, [I.catch(0, 0), I.catch_ref(0, 1), I.catch_all(2), I.catch_all_ref(3)]), I.throw(0), I.end],
      },
    ]),
  );
  const body = m.codes[0].body;
  assert.equal(body[0].op, 'try_table');
  assert.equal(body[0].bt, null);
  assert.deepEqual(body[0].catches, [
    { kind: 'catch', tag: 0, label: 0 },
    { kind: 'catch_ref', tag: 0, label: 1 },
    { kind: 'catch_all', label: 2 },
    { kind: 'catch_all_ref', label: 3 },
  ]);
  assert.deepEqual(
    body.slice(1).map(i => i.op),
    ['throw', 'end'],
  );
});

test('a catch clause with an unknown attribute byte is malformed', () => {
  const bytes = withTag([{ type: 0, body: [I.try_table(null, [[0x04, 0x00, 0x00]]), I.end] }]);
  refuses(() => decodeEH(bytes), 'malformed', 'malformed catch clause');
});

test('a tag attribute other than 0 is malformed', () => {
  const bytes = wasm({ types: [[[], []]], tags: [{ type: 0 }], funcs: [{ type: 0, body: [] }] });
  // find the tag section: its id, its size, then the vector's count and the tag's attribute byte
  let pos = 8;
  let at = -1;
  while (pos < bytes.length) {
    const id = bytes[pos];
    let size = 0;
    let shift = 0;
    let p = pos + 1;
    for (;;) {
      const b = bytes[p++];
      size |= (b & 0x7f) << shift;
      shift += 7;
      if (!(b & 0x80)) break;
    }
    if (id === 13) {
      at = p + 1; // past the vector count
      break;
    }
    pos = p + size;
  }
  assert.ok(at > 0, 'the tag section is in the module');
  const copy = bytes.slice();
  copy[at] = 0x01;
  refuses(() => decodeEH(copy), 'malformed', 'malformed tag attribute');
});

test('Wasm 1.0 refuses the tag section, throw and exnref', () => {
  const bytes = wasm({ types: [[[], []]], tags: [{ type: 0 }], funcs: [{ type: 0, body: [] }] });
  refuses(() => decodeEH(bytes, { features: WASM1 }), 'malformed', 'malformed section id');
  refuses(
    () => decodeEH(wasm({ types: [[[], []]], funcs: [{ type: 0, body: [I.throw(0)] }] }), { features: WASM1 }),
    'malformed',
    'illegal opcode',
  );
  refuses(
    () => decodeEH(wasm({ types: [[[], ['exnref']]], funcs: [{ type: 0, body: [[0xd0, 0x69]] }] }), { features: WASM1 }),
    'malformed',
    'malformed value type',
  );
});

test('the validator: throw takes the tag type parameters', () => {
  // tag 0 carries an i32 (type 1), so throw 0 needs an i32 on the stack
  const body = (vals: number[]): number[] => [...I.try_table(null, []), ...vals, ...I.throw(0), ...I.end];
  const good = wasm({ types: [[[], []], [['i32'], []]], tags: [{ type: 1 }], funcs: [{ type: 0, body: [body(I.i32(7))] }] });
  validate(decodeEH(good));
  const bad = wasm({ types: [[[], []], [['i32'], []]], tags: [{ type: 1 }], funcs: [{ type: 0, body: [body([])] }] });
  refuses(() => validate(decodeEH(bad)), 'invalid', 'type mismatch');
  // a tag whose type has results is not a tag type
  const badTag = wasm({ types: [[[], []], [[], ['i32']]], tags: [{ type: 1 }], funcs: [{ type: 0, body: [] }] });
  refuses(() => validate(decodeEH(badTag)), 'invalid', 'non-empty tag result type');
});

test('the validator: a throw_ref takes an exnref and is unreachable after', () => {
  const good = decodeEH(withTag([{ type: 0, body: [[0xd0, 0x69, ...I.throw_ref]] }]));
  validate(good);
  const bad = decodeEH(withTag([{ type: 0, body: [[...I.i32(1), ...I.throw_ref]] }]));
  refuses(() => validate(bad), 'invalid', 'type mismatch');
});

test('the validator: a catch clause label must have the tag parameters (and the exnref for _ref)', () => {
  // catch 1 0 outside the try_table, where label 0 is the function: its label types are the results ([] -> [])
  // so catch 1 0 needs the tag's parameters [] and catch_ref 1 0 needs [exnref]
  const mk = (clause: number[]) =>
    wasm({
      types: [[[], []]],
      tags: [{ type: 0 }],
      funcs: [{ type: 0, body: [[...I.try_table(null, [clause]), ...I.throw(0), ...I.end]] }],
    });
  validate(decodeEH(mk(I.catch(0, 0))));
  validate(decodeEH(mk(I.catch_all(0))));
  // catch_ref needs [exnref] at the label, and the function's label has [] results
  refuses(() => validate(decodeEH(mk(I.catch_ref(0, 0)))), 'invalid', 'type mismatch');
  refuses(() => validate(decodeEH(mk(I.catch_all_ref(0)))), 'invalid', 'type mismatch');
  // an unknown label and an unknown tag
  refuses(() => validate(decodeEH(mk(I.catch_all(9)))), 'invalid', 'unknown label 9');
  refuses(() => validate(decodeEH(mk(I.catch(4, 0)))), 'invalid', 'unknown tag 4');
});

test('the validator: try_table is a block whose results are its label types', () => {
  // a tag of type [] -> [] and a function [] -> [i32]: block (i32) { try_table (i32) [catch_all 0] { i32.const 1 } end } end
  const bytes = wasm({
    types: [[[], []], [[], ['i32']]],
    tags: [{ type: 0 }],
    funcs: [
      { type: 1, body: [[...I.block('i32'), ...I.try_table('i32', []), ...I.i32(1), ...I.end, ...I.end]] },
    ],
  });
  validate(decodeEH(bytes));
  // without the try_table's result the block is short one value
  const short = wasm({
    types: [[[], []], [[], ['i32']]],
    tags: [{ type: 0 }],
    funcs: [{ type: 1, body: [[...I.block('i32'), ...I.try_table(null, [I.catch_all(0)]), ...I.end, ...I.end]] }],
  });
  refuses(() => validate(decodeEH(short)), 'invalid', 'type mismatch');
});

test('the validator: catch_all_ref passes the exception to an enclosing label of type [exnref]', () => {
  const bytes = wasm({
    types: [[[], []], [[], ['exnref']]],
    tags: [{ type: 0 }],
    funcs: [
      {
        type: 0,
        body: [
          [
            ...I.block('exnref'),
            // a catch clause's label is resolved outside the try_table: label 0 is the enclosing block
            ...I.try_table(null, [I.catch_all_ref(0)]),
            ...I.throw(0),
            ...I.end,
            ...I.drop,
            ...I.i32(0),
            ...I.end,
            ...I.drop,
          ],
        ],
      },
    ],
  });
  // the block's end expects an exnref (pushed only on the catch path); the fallthrough pushes 0 (i32): type mismatch
  refuses(() => validate(decodeEH(bytes)), 'invalid', 'type mismatch');
  // with an exnref on the fallthrough instead, it validates
  const good = wasm({
    types: [[[], []], [[], ['exnref']]],
    tags: [{ type: 0 }],
    funcs: [
      {
        type: 0,
        body: [
          [
            ...I.block('exnref'),
            // a catch clause's label is resolved outside the try_table: label 0 is the enclosing block
            ...I.try_table(null, [I.catch_all_ref(0)]),
            ...I.throw(0),
            ...I.end,
            0xd0,
            0x69,
            ...I.end,
            ...I.drop,
          ],
        ],
      },
    ],
  });
  validate(decodeEH(good));
});
