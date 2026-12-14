import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { GC_ROOT, inlineCalls, keepGcRoots, mid, verifyMid } from '@go-go-golems/ctk-mid';
import { wasmBinary } from '@go-go-golems/ctk-backend/wasm';
import { instantiateWeb } from '@go-go-golems/ctk-run/web';
import { nativeInstance } from '@go-go-golems/ctk-run/instance';
import { streamX64 } from '@go-go-golems/ctk-backend';
import { NATIVE_SRC, buildHost, buildRuntime, compileToSo, hostTarget, linkArgs } from '@go-go-golems/ctk-run/native';

for (const indirect of [false, true]) test(`Mid ${indirect ? 'indirect' : 'direct'} tail call returns to an ordinary caller with a private target`, () => {
  const m = mid.program();
  const target = m.declare('target', ['i32'], ['i32']);
  const forward = m.declare('forward', ['i32'], ['i32']);
  const answer = m.declare('answer', ['i32'], ['i32']);
  m.define(target, (b, x) => b.ret(b['i32.add'](x, b['i32.const'](3))));
  m.define(forward, (b, x) => {
    if (indirect) {
      const sig = m.typeIndex(['i32'], ['i32']);
      b['tail.call_indirect'](x, b['i32.const'](m.tableIndex('target')), { sig, table: 0 });
    } else b['tail.call'](x, { func: target });
    b.ret(b['i32.const'](0));
  });
  m.define(answer, (b, x) => b.ret(b['i32.add'](b.call(x, { func: forward, ty: 'i32' }), b['i32.const'](100))));
  m.exportFunction('answer', answer);
  const p = m.finish();
  // Inlining must preserve the +100 continuation, even when the callee
  // explicitly requests inlining. No frontend has annotated this Mid program.
  const optimized = p.ir.clone();
  optimized.fn('forward').meta.alwaysInline = true;
  const stats = inlineCalls(optimized);
  optimized.apply(verifyMid);
  const edited = instantiateWeb(wasmBinary({ ...p, ir: optimized }));
  assert.equal((edited.exports.answer as (x: number) => number)(1), 104);
  assert.equal(stats.alwaysRefused, 1);
  const web = instantiateWeb(wasmBinary(p));
  assert.equal((web.exports.answer as (x: number) => number)(1), 104);
  const dir = mkdtempSync(join(tmpdir(), 'ctk-tail-'));
  try {
    buildRuntime(dir);
    const host = buildHost(dir);
    const run = (so: string) => {
      const input = `instantiate 0 ${so}\ninvoke 0 x${Buffer.from('answer').toString('hex')} 1\n`;
      assert.equal(execFileSync(host, { input, encoding: 'utf8' }).trim(), 'ok\nok 68');
    };
    const native = nativeInstance(p, dir);
    try {
      assert.deepEqual(native.invoke('answer', [1], { params: ['i32'], results: ['i32'] }), [104]);
    } finally {
      native.close();
    }
    const so = join(dir, 'normal.so');
    compileToSo({ module: p.module, ir: p.ir.clone() }, so, dir);
    run(so);
    if (hostTarget() === 'x64') {
      const assembly: string[] = [];
      const stream = streamX64(p.module, p.ir, lines => assembly.push(lines));
      stream.emit(p.ir);
      stream.finish(p.module);
      const asm = join(dir, 'stream.s'), streamed = join(dir, 'stream.so');
      writeFileSync(asm, assembly.join('\n'));
      execFileSync('cc', linkArgs(asm, streamed, dir));
      run(streamed);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('nested tail drivers restore suspended requests and preserve exception roots through a trap', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ctk-tail-'));
  try {
    const binary = join(dir, 'driver');
    const source = fileURLToPath(new URL('./tail-driver.c', import.meta.url));
    execFileSync('cc', ['-O2', '-Wall', '-I' + NATIVE_SRC, source, '-o', binary]);
    execFileSync(binary);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('tail jumps reuse the caller’s area for alternating widths and recheck an indirect signature after traps', () => {
  const m = mid.program();
  // Nine integers require stack arguments on both x64 and AArch64.
  const args = Array<'i32'>(9).fill('i32');
  const narrow = m.declare('narrow', ['i32', 'i32'], ['i32']);
  const wide = m.declare('wide', args, ['i32']);
  const run = m.declare('run', ['i32', 'i32'], ['i32']);
  const first = m.tableIndex('wide');
  const wrong = m.tableIndex('narrow');
  const sig = m.typeIndex(args, ['i32']);
  m.define(narrow, (b, index, n) => {
    const fields = Array.from({ length: 7 }, (_, i) => b['i32.add'](n, b['i32.const'](i + 1)));
    b['tail.call_indirect'](index, n, ...fields, index, { table: 0, sig });
    b.ret(b['i32.const'](0));
  });
  m.define(wide, (b, index, n, ...fields) => {
    const again = b.block('again'), done = b.block('done');
    b.br(n, again.to(), done.to());
    b.at(again);
    b['tail.call'](index, b['i32.sub'](n, b['i32.const'](1)), { func: narrow });
    b.ret(b['i32.const'](0));
    b.at(done);
    b.ret(fields.reduce((x, y) => b['i32.add'](x, y)));
  });
  m.define(run, (b, index, n) => {
    // Keep the caller's own data live while the chain writes stack arguments.
    const result = b.call(index, n, { func: narrow, ty: 'i32' });
    b.ret(b['i32.add'](result, n));
  });
  m.exportFunction('run', run);
  const program = m.finish();
  const empty = program.module.tables[0].limits.min;
  program.module.tables[0].limits = { min: empty + 1, max: empty + 1 };
  const dir = mkdtempSync(join(tmpdir(), 'ctk-tail-'));
  try {
    const vm = nativeInstance(program, dir);
    try {
      const invoke = (slot: number, n: number) => vm.invoke('run', [slot, n],
        { params: ['i32', 'i32'], results: ['i32'] })[0];
      assert.equal(invoke(first, 65537), 65537 + 28);
      assert.throws(() => invoke(wrong, 2), /indirect call type mismatch/);
      assert.throws(() => invoke(empty, 2), /uninitialized element/);
      assert.throws(() => invoke(-1, 2), /undefined element/);
      assert.equal(invoke(first, 14), 42);
    } finally {
      vm.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a ninth vector survives sibling jumps and multi-result imported transfers', () => {
  const args = Array<'v128'>(9).fill('v128');
  const m = mid.program();
  const target = m.declare('last', args, ['v128']);
  const forward = m.declare('forward', args, ['v128']);
  m.define(target, (b, ...vs) => b.ret(vs[8]));
  m.define(forward, (b, ...vs) => {
    b['tail.call'](...vs.reverse(), { func: target });
    b.ret(vs[0]);
  });
  m.exportFunction('forward', forward);

  // Cross an instance boundary with four result words and an imported
  // target. This requires the driver and preserves the hidden result area.
  const provider = mid.program();
  const pair = provider.declare('pair', args, ['v128', 'v128']);
  provider.define(pair, (b, ...vs) => b.ret(vs[8], vs[0]));
  provider.exportFunction('pair', pair);
  const consumer = mid.program();
  const imported = consumer.importFunction('provider', 'pair', args, ['v128', 'v128']);
  const relay = consumer.declare('relay', args, ['v128', 'v128']);
  consumer.define(relay, (b, ...vs) => {
    b['tail.call'](...vs, { func: imported });
    b.ret(vs[0], vs[0]);
  });
  consumer.exportFunction('relay', relay);

  const dir = mkdtempSync(join(tmpdir(), 'ctk-tail-'));
  try {
    const host = buildHost(dir);
    const paths = [m, provider, consumer].map((builder, i) => {
      const so = join(dir, i + '.so');
      compileToSo(builder.finish(), so, dir, { verify: true });
      return so;
    });
    const bits = ['112233445566778899aabbccddeeff00', '2', '3', '4', '5', '6', '7', '8', 'fedcba98765432100123456789abcdef'];
    const token = (name: string) => 'x' + Buffer.from(name).toString('hex');
    const input = [`instantiate 0 ${paths[0]}`, `invoke 0 ${token('forward')} ${bits.join(' ')}`,
      `instantiate 1 ${paths[1]}`, `register 1 ${token('provider')}`, `instantiate 2 ${paths[2]}`,
      `invoke 2 ${token('relay')} ${bits.join(' ')}`, ''].join('\n');
    assert.deepEqual(execFileSync(host, [], { input, encoding: 'utf8' }).trim().split('\n'),
      ['ok', 'ok ' + bits[0], 'ok', 'ok', 'ok', 'ok ' + bits[8] + ' ' + bits[0]]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

for (const indirect of [false, true]) test(`a ${indirect ? 'table' : 'direct'} tail transfer exposes a live caller root to the collector`, () => {
  // One root-stack word. The collector relocates the address it finds there.
  const sp = 64;
  const m = mid.program({
    globals: [sp, sp + 8].map(value => ({ type: { type: 'i32', mutable: true }, init: [{ op: 'i32.const', value }] })),
    mems: [{ limits: { min: 1 } }],
  });
  const gc = m.declare('collect', [], []);
  const forward = m.declare('forward', [], []);
  const caller = m.declare('caller', ['i32'], ['i32']);
  m.define(gc, b => {
    const slot = b['i32.const'](sp);
    const old = b['i32.load'](slot, { offset: 0, align: 2 });
    b['i32.store'](slot, b['i32.add'](old, b['i32.const'](8)), { offset: 0, align: 2 });
    b.ret();
  });
  m.define(forward, b => {
    if (indirect) b['tail.call_indirect'](b['i32.const'](m.tableIndex('collect')), { sig: m.typeIndex([], []), table: 0 });
    else b['tail.call']({ func: gc });
    b.ret();
  });
  m.define(caller, (b, ptr) => {
    GC_ROOT.set(ptr, true);
    b.call({ func: forward, ty: '' });
    b.ret(ptr);
  });
  m.exportFunction('caller', caller);
  const p = m.finish();
  keepGcRoots(p.ir, { mode: 'precise', collectors: ['collect'], rootStack: { sp: 0, limit: 1 } });
  p.ir.apply(verifyMid);
  const invoke = instantiateWeb(wasmBinary(p)).exports.caller as (ptr: number) => number;
  assert.equal(invoke(128), 136);
  assert.equal(invoke(256), 264); // reservation was released and the new root replaced the old one
});
