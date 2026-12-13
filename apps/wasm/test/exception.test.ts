import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { encode } from '@go-go-golems/ctk-backend/wasm';
import { tk } from '@go-go-golems/compiler-toolkit';
import { WASM3, WasmException, verifyMid } from '@go-go-golems/ctk-mid';
import { decode } from '../src/binary.ts';
import { buildHost, buildRuntime, compileToSo, NATIVE_SRC } from '@go-go-golems/ctk-run/native';
import { compile } from '../src/compile.ts';
import { instantiate } from '@go-go-golems/ctk-run';
import { runScriptNative } from '../src/spec/native.ts';
import { runScript } from '../src/spec/runner.ts';
import type { Command, JsonValue } from '../src/spec/runner.ts';
import { I, v128const, wasm } from './asm.ts';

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


async function compareEngines(data: Uint8Array, commands: Command[]): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), 'ctkw-exception-'));
  try {
    writeFileSync(join(dir, 'exception.wasm'), data);
    writeFileSync(join(dir, 'exception.json'), JSON.stringify({ commands }));
    const interp = runScript('exception', { suite: 'eh', dir });
    assert.deepEqual(interp.failures, []);
    assert.equal(interp.passed, commands.length);
    const host = buildHost(dir);
    const native = await runScriptNative('exception', { suite: 'eh', dir, work: dir, libDir: dir, host, verify: true });
    assert.deepEqual(native.failures, []);
    assert.equal(native.passed, commands.length);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('mixed payloads and saved exception references agree across the interpreter and native engine', async () => {
  const bytes = Array.from({ length: 16 }, (_, i) => i * 13);
  const m = decode(wasm({
    types: [[['v128', 'i64', 'f64'], []], [[], ['v128', 'i64', 'f64']], [[], []], [[], ['exnref']], [['exnref'], []], [[], ['i32']]],
    tags: [{ type: 0 }, { type: 2 }, { type: 4 }],
    funcs: [
      { type: 0, body: [I.get(0), I.get(1), I.get(2), [0x08, 0]] },
      { type: 1, body: [
        I.block(1),
        [0x1f, 0x40, 1, 0, 0, 0],
        v128const(bytes), I.i64(-9n), I.f64bits(-0.5), I.call(0), I.end, I.unreachable,
        I.end,
      ] },
      { type: 1, body: [I.call(1)], export: 'payload' },
      { type: 2, locals: ['exnref'], body: [
        I.block('exnref'),
        [0x1f, 0x40, 1, 3, 0], [0x08, 1], I.end, I.unreachable,
        I.end, I.set(0), I.i32(0), I.get(0), [0x26, 0],
      ], export: 'save' },
      { type: 2, locals: ['exnref'], body: [
        I.block('exnref'), [0x1f, 0x40, 1, 3, 0],
        I.i32(0), [0x25, 0], [0x08, 2], I.end, I.unreachable, I.end,
        I.set(0), I.i32(0), I.get(0), [0x26, 0],
      ], export: 'wrap' },
      { type: 2, body: [
        I.block('exnref'), [0x1f, 0x40, 1, 3, 0], [0x08, 1], I.end, I.unreachable, I.end, I.drop,
      ], export: 'discard' },
      { type: 5, body: [
        I.block(), [0x1f, 0x40, 1, 0, 1, 0],
        I.block('exnref'), [0x1f, 0x40, 1, 0, 2, 0], I.i32(0), [0x25, 0], [0x0a],
        I.end, I.unreachable, I.end, [0x0a],
        I.end, I.unreachable, I.end, I.i32(42),
      ], export: 'unwrap' },
      { type: 2, body: [I.i32(0), [0x25, 0], [0x0a]], export: 'rethrow' },
      { type: 3, body: [[0xd0, 0x69]], export: 'null_ref' },
    ],
  }));
  m.tables.push({ elem: 'exnref', limits: { min: 1 } });
  const call = (line: number, field: string, type: string, expected?: JsonValue[], text?: string): Command => ({
    line, type, action: { type: 'invoke', field, args: [] }, expected, text,
  });
  const commands: Command[] = [
    { line: 1, type: 'module', filename: 'exception.wasm' },
    call(2, 'rethrow', 'assert_trap', undefined, 'null exception reference'),
    call(3, 'payload', 'assert_return', [
      { type: 'v128', lane_type: 'i8', value: bytes.map(String) },
      { type: 'i64', value: '-9' },
      { type: 'f64', value: '13826050856027422720' },
    ]),
    call(4, 'save', 'assert_return', []),
    call(5, 'rethrow', 'assert_exception'),
    call(6, 'wrap', 'assert_return', []),
    // Enough dropped references to trigger a native collection before the next call reads the table.
    ...Array.from({ length: 300 }, (_, index) => call(7 + index, 'discard', 'assert_return', [])),
    call(307, 'unwrap', 'assert_return', [{ type: 'i32', value: '42' }]),
    call(308, 'unwrap', 'assert_return', [{ type: 'i32', value: '42' }]),
    call(309, 'null_ref', 'assert_return', [{ type: 'exnref', value: 'null' }]),
  ];
  await compareEngines(encode(m), commands);
});

test('legacy catches, rethrow and delegate use the same exception edges', () => {
  const tryI32 = [0x06, 0x7f];
  const catchTag = [0x07, 0];
  const catchAll = [0x19];
  const raise = [0x08, 0];
  const data = wasm({
    types: [[['i32'], []], [[], ['i32']]],
    tags: [{ type: 0 }],
    funcs: [
      { type: 1, export: 'payload', body: [tryI32, I.i32(42), raise, catchTag, I.end] },
      { type: 1, export: 'delegate', body: [
        tryI32, tryI32, tryI32, I.i32(42), raise, [0x18, 1],
        catchAll, I.i32(0), I.end,
        catchTag, I.end,
      ] },
      { type: 1, export: 'rethrow', body: [
        tryI32, tryI32, I.i32(42), raise,
        catchAll, I.block(), [0x09, 1], I.end, I.unreachable, I.end,
        catchTag, I.end,
      ] },
      { type: 1, export: 'plain', body: [tryI32, I.i32(42), catchAll, I.i32(0), I.end] },
    ],
  });
  const compiled = compile(data);
  compiled.ir.apply(tk.std.verifySSA);
  compiled.ir.apply(verifyMid);
  const inst = instantiate(compiled);
  for (const name of ['payload', 'delegate', 'rethrow', 'plain']) assert.deepEqual(inst.invoke(name, []), [42], name);
  const bad = wasm({ types: [[[], []]], funcs: [{ type: 0, body: [[0x09, 0]] }] });
  assert.throws(() => compile(bad), /invalid rethrow label/);
});


test('tail calls run at constant call depth and discard the replaced frame handlers', async () => {
  const params = [...Array.from({ length: 9 }, () => 'i32' as const), ...Array.from({ length: 9 }, () => 'f64' as const)];
  const results = ['i32', 'f64', 'v128'] as const;
  const vec = Array.from({ length: 16 }, (_, i) => i * 11);
  const data = wasm({
    types: [[params, [...results]], [[], [...results]], [[], ['i32']], [['i32'], []]],
    tags: [{ type: 3 }],
    table: [1],
    funcs: [
      { type: 0, body: [
        I.get(0), I.if(), I.get(0), I.i32(1), I['i32.sub'],
        ...params.slice(1).map((_, i) => I.get(i + 1)), I.i32(0), [0x13, 0, 0],
        I.end, I.get(8), I.get(17), v128const(vec),
      ] },
      { type: 0, body: [...params.map((_, i) => I.get(i)), [0x12, 0]] },
      { type: 1, body: [
        I.i32(20000), ...Array.from({ length: 8 }, (_, i) => I.i32(i + 9)),
        ...Array.from({ length: 9 }, (_, i) => I.f64bits(i - 8.5)), I.call(0),
      ], export: 'recurse' },
      { type: 2, body: [I.i32(42), [0x08, 0]] },
      { type: 2, body: [[0x1f, 0x7f, 1, 0, 0, 0], [0x12, 3], I.end], export: 'discard_handler' },
      { type: 2, body: [[0x1f, 0x7f, 1, 0, 0, 0], I.call(4), I.end], export: 'outer_handler' },
    ],
  });
  await compareEngines(data, [
    { line: 1, type: 'module', filename: 'exception.wasm' },
    {
      line: 2, type: 'assert_return', action: { type: 'invoke', field: 'recurse' },
      expected: [
        { type: 'i32', value: '16' },
        { type: 'f64', value: '13826050856027422720' },
        { type: 'v128', lane_type: 'i8', value: vec.map(String) },
      ],
    },
    { line: 3, type: 'assert_exception', action: { type: 'invoke', field: 'discard_handler' } },
    { line: 4, type: 'assert_return', action: { type: 'invoke', field: 'outer_handler' }, expected: [{ type: 'i32', value: '42' }] },
  ]);
});

test('tag payloads may widen typed function references but may not remove nullability', async () => {
  const source = decode(wasm({
    types: [[[], []], [['funcref'], []], [[], ['funcref']]],
    tags: [{ type: 1 }],
    funcs: [
      { type: 0, body: [], export: 'dummy' },
      { type: 2, export: 'typed', body: [[0x1f, 2, 1, 0, 0, 0], [0xd2, 0], [0x08, 0], I.end] },
    ],
  }));
  source.types[1].params = ['(ref 0)'];
  source.types[2].results = ['(ref null 0)'];
  const bytes = encode(source);
  assert.deepEqual(decode(bytes).types, source.types);
  await compareEngines(bytes, [
    { line: 1, type: 'module', filename: 'exception.wasm' },
    { line: 2, type: 'assert_return', action: { type: 'invoke', field: 'typed' }, expected: [{ type: 'funcref' }] },
  ]);
  source.types[1].params = ['(ref null 0)'];
  source.types[2].results = ['(ref 0)'];
  assert.throws(() => compile(encode(source)), /type mismatch/);
});

test('direct and indirect tail calls can reach native imports with no array entry', () => {
  const data = wasm({
    types: [[['i32', 'f64'], ['i32']], [[], ['i32']]],
    imports: [{ module: 'test', name: 'add', type: 0 }],
    table: [0],
    funcs: [
      { type: 1, body: [I.i32(40), I.f64bits(2), [0x12, 0]], export: 'direct' },
      { type: 1, body: [I.i32(40), I.f64bits(2), I.i32(0), [0x13, 0, 0]], export: 'indirect' },
    ],
  });
  const dir = mkdtempSync(join(tmpdir(), 'ctkw-native-tail-'));
  try {
    buildRuntime(dir);
    const so = join(dir, 'module.so');
    compileToSo(compile(data), so, dir);
    const source = join(dir, 'host.c');
    const host = join(dir, 'host');
    writeFileSync(source, `
#include "runtime.h"
#include <assert.h>
#include <dlfcn.h>

static uint32_t add(uint32_t left, double right) { return left + (uint32_t)right; }

int main(int argc, char **argv) {
  assert(argc == 2);
  void *library = dlopen(argv[1], RTLD_NOW | RTLD_LOCAL);
  assert(library);
  const ctkw_module *module = dlsym(library, "ctkw_module_desc");
  assert(module);
  const ctkw_type *type = &module->types[0];
  ctkw_func add_func = { .code = add, .typeid = ctkw_type_id(type), .type = type };
  ctkw_extern imports[] = {{CTKW_FUNC, &add_func}};
  ctkw_instance *instance;
  char error[200];
  assert(ctkw_instantiate(module, imports, &instance, error, sizeof(error)) == CTKW_OK);
  const char *names[] = { "direct", "indirect" };
  const size_t lengths[] = { 6, 8 };
  for (size_t i = 0; i < 2; i++) {
    ctkw_extern func;
    uint64_t slots[1] = {0};
    assert(ctkw_export(instance, names[i], lengths[i], &func));
    assert(ctkw_call(func.ptr, slots) == 0);
    assert(slots[0] == 42);
  }
}
`);
    execFileSync('cc', ['-I', NATIVE_SRC, source, `-L${dir}`, '-lctkwasm', '-ldl', `-Wl,-rpath,${dir}`, '-o', host]);
    execFileSync(host, [so]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a long call reclaims the exception references it drops, and keeps those it holds', () => {
  // keep(n) holds a reference in a local while churn(n) catches and drops n more (catch_all_ref), then rethrows the one
  // it held; legacy(n) catches n exceptions in a legacy try whose arm can rethrow (the shape of clang's setjmp). Both
  // run inside one host call, so only a collection during the call (the runtime's stack scan) bounds the records.
  const data = wasm({
    types: [[['i32'], []], [[], ['i32']], [['i32'], ['i32']], [[], ['i32', 'exnref']], [[], ['exnref']]],
    tags: [{ type: 0 }],
    funcs: [
      { type: 0, body: [
        I.loop(), I.block(4), [0x1f, 0x40, 1, 3, 0], I.get(0), [0x08, 0], I.end, I.unreachable, I.end, I.drop,
        I.get(0), I.i32(1), I['i32.sub'], I.tee(0), I.br_if(0), I.end,
      ], export: 'churn' },
      { type: 2, locals: ['exnref'], body: [
        I.block(3), [0x1f, 0x40, 1, 1, 0, 0], I.i32(1234), [0x08, 0], I.end, I.unreachable, I.end,
        I.set(1), I.drop, I.get(0), I.call(0),
        I.block('i32'), [0x1f, 0x40, 1, 0, 0, 0], I.get(1), [0x0a], I.end, I.unreachable, I.end,
      ], export: 'keep' },
      { type: 0, body: [
        I.loop(), [0x06, 0x40], I.get(0), [0x08, 0], [0x07, 0], I['i32.eqz'], I.if(), [0x09, 1], I.end, I.end,
        I.get(0), I.i32(1), I['i32.sub'], I.tee(0), I.br_if(0), I.end,
      ], export: 'legacy' },
    ],
  });
  const inst = instantiate(compile(data));
  assert.deepEqual(inst.invoke('keep', [1000]), [1234]);
  assert.deepEqual(inst.invoke('legacy', [1000]), []);
  const dir = mkdtempSync(join(tmpdir(), 'ctkw-exn-reclaim-'));
  try {
    const host = buildHost(dir);
    const so = join(dir, 'module.so');
    compileToSo(compile(data), so, dir);
    const hex = (s: string) => Buffer.from(s).toString('hex');
    const n = 100000;
    const out = execFileSync(host, {
      input: [`instantiate 0 ${so}`, `invoke 0 ${hex('keep')} ${n.toString(16)}`, 'exnstats', `invoke 0 ${hex('legacy')} ${n.toString(16)}`, 'exnstats', ''].join('\n'),
      encoding: 'utf8',
    }).trim().split('\n');
    assert.equal(out[0], 'ok');
    assert.equal(out[1], `ok ${(1234).toString(16)}`);
    assert.equal(out[3], 'ok');
    const peak = (line: string) => Number(line.split(' ')[2]);
    // without a collection during the call the peak would be n: every record dropped stays until the call returns
    assert.ok(peak(out[2]!) < 1000, `peak after keep: ${out[2]}`);
    assert.ok(peak(out[4]!) < 1000, `peak after legacy: ${out[4]}`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
