// The decoder and the validator: what they read, and the messages they refuse modules with.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decode } from '../src/binary.ts';
import { validate } from '../src/validate.ts';
import { CompileError, WASM1, WASM2, WASM3 } from '@go-go-golems/ctk-mid';
import { I, wasm } from './asm.ts';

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
  // a section id past the last one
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


test('decodes exception tags, exnref and try_table clauses', () => {
  const bytes = wasm({
    types: [[[], []], [['exnref'], ['exnref']]],
    tags: [0],
    funcs: [{ type: 1, body: [I.get(0)] }],
  });
  const m = decode(bytes, { features: WASM3 });
  assert.deepEqual(m.tags, [0]);
  assert.equal(m.types[1].params[0], 'exnref');
  const tryBody = [0x1f, 0x40, 1, 0, 0, 0, 0x08, 0, 0x0b];
  const body = wasm({ types: [[[], []]], tags: [0], funcs: [{ type: 0, body: [tryBody] }] });
  const decoded = decode(body, { features: WASM3 });
  assert.equal(decoded.codes[0].body[0].op, 'try_table');
  assert.deepEqual(decoded.codes[0].body[0].catches, [{ kind: 'catch', tag: 0, label: 0 }]);
  validate(decoded, WASM3);
  const badTag = wasm({ types: [[[], ['i32']]], tags: [0], funcs: [] });
  refuses(() => validate(decode(badTag, { features: WASM3 }), WASM3), 'invalid', 'tag type must not have results');
});
