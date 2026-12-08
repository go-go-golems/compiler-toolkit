// The decoder and the validator: what they read, and the messages they refuse modules with.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decode } from '../src/binary.ts';
import { validate } from '../src/validate.ts';
import { CompileError, WASM1, WASM2 } from '@go-go-golems/ctk-mid';
import { I, wasm } from './asm.ts';
import { encode } from '@go-go-golems/ctk-backend/wasm';
import { compile, instantiate, TagInst } from '../src/runtime.ts';

const refuses = (f: () => unknown, kind: 'malformed' | 'invalid', message: string) =>
  assert.throws(f, (e: unknown) => e instanceof CompileError && e.kind === kind && e.message.startsWith(message));

test('decodes types, functions, exports and code', () => {
  const bytes = wasm({
    types: [[['i32', 'i32'], ['i32']]],
    funcs: [{ type: 0, locals: ['i64'], body: [I.get(0), I.get(1), I['i32.add']], export: 'add' }],
  });
  const m = decode(bytes);
  assert.deepEqual(m.types, [{ params: ['i32', 'i32'], results: ['i32'] }]);
  assert.deepEqual(m.exports, [{ name: 'add', kind: 'func', index: 0 }]);
  assert.deepEqual(m.codes[0].locals, ['i64']);
  assert.deepEqual(
    m.codes[0].body.map(i => i.op),
    ['local.get', 'local.get', 'i32.add'],
  );
  validate(m);
});

test('constants: i64 as a signed BigInt, f32 as its bits', () => {
  const m = decode(
    wasm({
      types: [[[], ['i64']], [[], ['f32']]],
      funcs: [
        { type: 0, body: [I.i64(-1n)] },
        { type: 1, body: [I.f32bits(0x7fa00001)] },
      ],
    }),
  );
  assert.equal(m.codes[0].body[0].value, -1n);
  assert.equal(m.codes[1].body[0].value, 0x7fa00001);
});

test('decodes a tag section and validates the tag type and throw operands', () => {
  const bytes = new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 5, 1, 0x60, 1, 0x7f, 0,       // (i32) -> ()
    3, 2, 1, 0,                      // one function of type 0
    13, 3, 1, 0, 0,                  // one tag of type 0
    10, 8, 1, 6, 0, 0x41, 0, 0x08, 0, 0x0b, // i32.const 0; throw 0
  ]);
  const m = decode(bytes);
  assert.deepEqual(m.tags, [{ type: 0 }]);
  assert.equal(m.codes[0].body[1].op, 'throw');
  validate(m);
  refuses(() => decode(bytes, { features: WASM1 }), 'malformed', 'malformed section id');
  refuses(() => decode(bytes, { features: WASM2 }), 'malformed', 'malformed section id');

  const invalidTag = decode(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 5, 1, 0x60, 0, 1, 0x7f,
    13, 3, 1, 0, 0,
  ]));
  refuses(() => validate(invalidTag), 'invalid', 'tag type must not have results');
});

test('decodes tag imports and exports as a separate index space', () => {
  const bytes = new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 4, 1, 0x60, 0, 0,
    2, 8, 1, 1, 109, 1, 116, 4, 0, 0,
    7, 5, 1, 1, 116, 4, 0,
  ]);
  const m = decode(bytes);
  assert.deepEqual(m.imports[0].desc, { kind: 'tag', tag: { type: 0 } });
  assert.deepEqual(m.exports, [{ name: 't', kind: 'tag', index: 0 }]);
  validate(m);
  const t = new TagInst(m.types[0]);
  const instance = instantiate(compile(bytes), () => ({ kind: 'tag', value: t }));
  assert.equal(instance.export('t')?.value, t);
});

test('decodes exnref null and try_table control structure', () => {
  const exn = decode(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 5, 1, 0x60, 0, 1, 0x69,
    3, 2, 1, 0,
    10, 6, 1, 4, 0, 0xd0, 0x69, 0x0b,
  ]));
  assert.equal(exn.codes[0].body[0].op, 'ref.null');
  assert.equal(exn.codes[0].body[0].ref, 'exnref');
  validate(exn);

  const table = decode(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 4, 1, 0x60, 0, 0,
    3, 2, 1, 0,
    10, 8, 1, 6, 0, 0x1f, 0x40, 0, 0x0b, 0x0b,
  ]));
  assert.deepEqual(table.codes[0].body.map(i => i.op), ['try_table', 'end']);
  assert.deepEqual(table.codes[0].body[0].catches, []);
  validate(table);

  const caught = decode(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 9, 2, 0x60, 0, 1, 0x7f, 0x60, 1, 0x7f, 0,
    3, 2, 1, 0,
    13, 3, 1, 0, 1,
    10, 13, 1, 11, 0, 0x1f, 0x7f, 1, 0, 0, 0, 0x41, 7, 0x0b, 0x0b,
  ]));
  assert.deepEqual(caught.codes[0].body[0].catches, [{ kind: 'catch', tag: 0, label: 0 }]);
  validate(caught);
  const roundTrip = decode(encode(caught));
  assert.deepEqual(roundTrip.tags, caught.tags);
  assert.deepEqual(roundTrip.codes[0].body[0].catches, caught.codes[0].body[0].catches);
});

test('malformed binaries', () => {
  refuses(() => decode(new Uint8Array([0x00, 0x61])), 'malformed', 'unexpected end');
  refuses(() => decode(new Uint8Array([0x00, 0x61, 0x73, 0x6e, 1, 0, 0, 0])), 'malformed', 'magic header not detected');
  refuses(() => decode(new Uint8Array([0x00, 0x61, 0x73, 0x6d, 2, 0, 0, 0])), 'malformed', 'unknown binary version');
  // a function section with a type index in 6 LEB128 bytes
  const head = [0x00, 0x61, 0x73, 0x6d, 1, 0, 0, 0];
  refuses(
    () => decode(new Uint8Array([...head, 0x03, 0x07, 0x01, 0x80, 0x80, 0x80, 0x80, 0x80, 0x00])),
    'malformed',
    'integer representation too long',
  );
  // a section id past the tag section
  refuses(() => decode(new Uint8Array([...head, 0x0e, 0x00])), 'malformed', 'malformed section id');
  // the data count section is 2.0 (bulk memory)
  refuses(() => decode(new Uint8Array([...head, 0x0c, 0x01, 0x00]), { features: WASM1 }), 'malformed', 'malformed section id');
  decode(new Uint8Array([...head, 0x0c, 0x01, 0x00]), { features: WASM2 });
  // sign extension is 2.0
  const ext = wasm({ types: [[['i32'], ['i32']]], funcs: [{ type: 0, body: [I.get(0), [0xc0]] }] });
  refuses(() => decode(ext, { features: WASM1 }), 'malformed', 'illegal opcode');
  validate(decode(ext));
});

test('invalid modules', () => {
  const v = (body: number[][], results: ('i32' | 'i64')[] = ['i32'], params: ('i32' | 'i64')[] = []) =>
    validate(decode(wasm({ types: [[params, results]], funcs: [{ type: 0, body }] })));
  refuses(() => v([I.i64(1n)]), 'invalid', 'type mismatch');
  refuses(() => v([I.get(3)]), 'invalid', 'unknown local 3');
  refuses(() => v([I.br(2)]), 'invalid', 'unknown label 2');
  refuses(() => v([I.call(9)]), 'invalid', 'unknown function 9');
  refuses(() => v([I.i32(1), I.i32(2)]), 'invalid', 'type mismatch');
  // unreachable code is validated with an unknown stack: `unreachable` then an add of nothing is valid…
  v([I.unreachable, I['i32.add']]);
  // …but not an add of an i64
  refuses(() => v([I.unreachable, I.i64(1n), I['i32.add']]), 'invalid', 'type mismatch');
});
