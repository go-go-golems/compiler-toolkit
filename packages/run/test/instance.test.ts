import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { funcTypes, mid } from '@go-go-golems/ctk-mid';
import { PAGE } from '@go-go-golems/ctk-run';
import { nativeInstance } from '@go-go-golems/ctk-run/instance';
import { buildHost, compileToSo } from '@go-go-golems/ctk-run/native';
import { readSnapshot } from '../src/native/snapshot.ts';

test('native scalar packets preserve each declared width and every signed i64 bit', () => {
  const m = mid.program();
  const sig = { params: ['i64', 'i32', 'f64', 'f32'], results: ['i32', 'f64', 'i64', 'f32', 'i64'] } as const;
  const f = m.declare('packet', [...sig.params], [...sig.results]);
  m.define(f, (b, word, count, real, single) => b.ret(count, real, word, single, b['i64.const'](-1n)));
  m.exportFunction('packet', f);
  const program = m.finish();
  const instance = nativeInstance(program);
  try {
    assert.throws(() => instance.snapshot(0, 0), /no exported memory/);
    for (const word of [-(1n << 63n), -(1n << 53n) - 1n, 0n, (1n << 53n) + 1n, (1n << 63n) - 1n]) {
      const values: [number, number, bigint, number, bigint] =
        instance.invoke('packet', [word, -2147483648, -0, 1 / 3], sig);
      assert.deepEqual(values, [-2147483648, -0, word, Math.fround(1 / 3), -1n]);
    }
    const dynamic = funcTypes(program.module)[f];
    const values: (number | bigint)[] = instance.invoke('packet', [9n, 2, 3.25, -0], dynamic);
    assert.deepEqual(values, [2, 3.25, 9n, -0, -1n]);
    assert.throws(() => instance.invoke('packet', [0n], dynamic), /argument count/);
    assert.throws(() => instance.invoke('packet', [1n << 63n, 1, 2, 3], sig), /signed i64/);
    // @ts-expect-error A number cannot supply an i64, even when exactly representable.
    assert.throws(() => instance.invoke('packet', [1, 1, 2, 3], sig), /signed i64/);
    // @ts-expect-error The second argument is an i32.
    assert.throws(() => instance.invoke('packet', [1n, 1n, 2, 3], sig), /number for i32/);
    // @ts-expect-error The literal signature requires all four arguments.
    assert.throws(() => instance.invoke('packet', [1n, 1, 2], sig), /argument count/);
  } finally {
    instance.close();
  }
  instance.close();
  assert.throws(() => instance.invoke('packet', [0n, 0, 0, 0], sig), /closed/);
});

test('native calls reject mismatched declarations before changing instance state', () => {
  const m = mid.program({ globals: [{ type: { type: 'i32', mutable: true }, init: [{ op: 'i32.const', value: 0 }] }] });
  const inc = m.declare('increment', ['i32'], ['i32']);
  m.define(inc, (b, n) => {
    const count = b['i32.add'](b['global.get']({ global: 0, ty: 'i32' }), n);
    b['global.set'](count, { global: 0 });
    b.ret(count);
  });
  m.exportFunction('add', inc);
  const clear = m.declare('clear', [], []);
  m.define(clear, b => { b['global.set'](b['i32.const'](0), { global: 0 }); b.ret(); });
  m.exportFunction('clear', clear);
  const instance = nativeInstance(m.finish());
  try {
    const first: number[] = instance.invoke('add', [10], { params: ['i32'], results: ['i32'] });
    assert.deepEqual(first, [10]);
    assert.throws(() => instance.invoke('add', [1], { params: ['i32'], results: [] }), /result count/);
    assert.throws(() => instance.invoke('add', [1], { params: ['i32'], results: ['i64'] }), /signature/);
    assert.throws(() => instance.invoke('add', [1n], { params: ['i64'], results: ['i32'] }), /signature/);
    assert.throws(() => instance.invoke('add', [], { params: [], results: ['i32'] }), /argument count/);
    assert.deepEqual(instance.invoke('add', [1], { params: ['i32'], results: ['i32'] }), [11]);
    const empty: [] = instance.invoke('clear', [], { params: [], results: [] });
    assert.deepEqual(empty, []);
    assert.deepEqual(instance.invoke('add', [1], { params: ['i32'], results: ['i32'] }), [1]);
  } finally {
    instance.close();
  }
});

test('native snapshots own exactly the requested bytes across calls, growth and close', () => {
  const m = mid.program({ mems: [{ limits: { min: 0, max: 2 } }], exports: [{ kind: 'memory', index: 0, name: 'heap' }] });
  const grow = m.declare('grow', [], ['i32']);
  m.define(grow, b => b.ret(b['memory.grow'](b['i32.const'](1))));
  m.exportFunction('grow', grow);
  const write = m.declare('write', ['i32', 'i64'], []);
  m.define(write, (b, p, x) => {
    b['i64.store'](p, x, { offset: 0, align: 0 });
    b.ret();
  });
  m.exportFunction('write', write);
  const vm = nativeInstance(m.finish());
  const extend = () => vm.invoke('grow', [], { params: [], results: ['i32'] })[0];
  const store = (p: number, word: bigint) => vm.invoke('write', [p, word], { params: ['i32', 'i64'], results: [] });
  const word = -0x1020ff7f01020304n;
  let frozen: DataView;
  try {
    assert.equal(vm.snapshot(0, 0).byteLength, 0);
    assert.throws(() => vm.snapshot(0, 1), /outside native memory/);
    assert.equal(extend(), 0);
    assert.throws(() => vm.snapshot(PAGE, 1), /outside native memory/);
    assert.throws(() => vm.snapshot(PAGE + 1, 0), /outside native memory/);
    assert.equal(vm.snapshot(PAGE, 0).byteLength, 0);
    for (const x of [-1, 0.5, NaN, Infinity, 2 ** 32 + 1, Number.MAX_SAFE_INTEGER]) {
      assert.throws(() => vm.snapshot(x, 0), /wasm32 snapshot range/);
      assert.throws(() => vm.snapshot(0, x), /wasm32 snapshot range/);
    }
    assert.throws(() => vm.snapshot(2 ** 32, 1), /wasm32 snapshot range/);
    // @ts-expect-error A byte offset must be a number.
    assert.throws(() => vm.snapshot(0n, 1), /wasm32 snapshot range/);
    store(1, word);
    frozen = vm.snapshot(1, 8);
    assert.equal(frozen.byteOffset, 0);
    assert.equal(frozen.buffer.byteLength, 8);
    assert.equal(frozen.getBigInt64(0, true), word);
    const other = vm.snapshot(1, 8);
    other.setUint32(0, 0);
    assert.equal(vm.snapshot(1, 8).getBigInt64(0, true), word);
    assert.equal(extend(), 1);
    store(1, 42n);
    store(PAGE - 3, word);
    store(2 * PAGE - 8, 1234n);
    const span = vm.snapshot(1, 2 * PAGE - 1);
    assert.equal(span.getBigInt64(0, true), 42n);
    assert.equal(span.getBigInt64(PAGE - 4, true), word);
    assert.equal(span.getBigInt64(span.byteLength - 8, true), 1234n);
    assert.throws(() => vm.snapshot(1, 2 * PAGE), /outside native memory/);
    assert.equal(extend(), -1);
  } finally {
    vm.close();
  }
  assert.equal(frozen.getBigInt64(0, true), word);
  assert.throws(() => vm.snapshot(0, 0), /closed/);
});

test('native snapshot replies require complete ASCII hexadecimal bytes on every page', () => {
  for (const reply of ['ok ', 'ok 1', 'ok 123', 'ok 1z', 'ok ŦŦ', 'ok +f', 'ok 00 11', 'xx 00']) {
    assert.throws(() => readSnapshot(() => reply, 0, 1), /invalid native snapshot reply/);
  }
  const replies = ['ok ' + 'ff'.repeat(PAGE), 'ok 1'];
  assert.throws(() => readSnapshot(() => replies.shift()!, 0, PAGE + 1), /invalid native snapshot reply/);
});

test('the native host checks instance identity, memory visibility and ranges on its own', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ctk-snapshot-'));
  try {
    const host = buildHost(dir);
    const m = mid.program({ mems: [{ limits: { min: 1 } }] });
    const answer = m.declare('answer', [], ['i32']);
    m.define(answer, b => b.ret(b['i32.const'](42)));
    m.exportFunction('memory', answer); // A matching name cannot publish private storage.
    const { module, ir } = m.finish();
    const hidden = join(dir, 'hidden.so'), visible = join(dir, 'visible.so');
    compileToSo({ module, ir: ir.clone() }, hidden, dir);
    module.exports.push({ kind: 'memory', name: 'public', index: 0 });
    compileToSo({ module, ir: ir.clone() }, visible, dir);
    const requests = [
      'snapshot 1 0 1', 'snapshot 0 0 1', // uninstantiated and private
      'snapshot 4294967298 0 1', 'snapshot 2 0 +1', 'snapshot 2 1 -1', 'snapshot 2 x 1',
      'snapshot 2 0 1extra', 'snapshot 2 0', 'snapshot 2 0 1 2', 'snapshot 2 1 18446744073709551616',
      'snapshot 2 0 ' + (PAGE + 1), 'snapshot 2 1 ' + PAGE,
    ];
    const input = [`instantiate 0 ${hidden}`, `instantiate 2 ${visible}`, ...requests, 'snapshot 2 0 1', ''].join('\n');
    const lines = execFileSync(host, { input, encoding: 'utf8' }).trimEnd().split('\n');
    assert.deepEqual(lines.splice(0, 2), ['ok', 'ok']);
    assert.equal(lines.pop(), 'ok 00');
    assert.equal(lines.length, requests.length);
    lines.forEach((line, i) => assert.match(line, /^error /, requests[i]));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
