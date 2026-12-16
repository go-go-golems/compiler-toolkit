import assert from 'node:assert/strict';
import { chmodSync, linkSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyBuilder } from '@go-go-golems/compiler-toolkit';
import { mid } from '@go-go-golems/ctk-mid';
import { linkWindows } from '@go-go-golems/ctk-run';
import { nativeWindow, windowStore } from '@go-go-golems/ctk-run/window';
import { withWindowImage } from '../src/native/window-image.ts';

const mems = [{ limits: { min: 1, max: 1 } }];
const lane = (word: number) => ({ offset: word * 8, align: 3 });

function kernels() {
  const p = mid.program({ mems, exports: [{ name: 'memory', kind: 'memory', index: 0 }] });
  const next = p.declare('next', [], []), dispatch = p.declare('dispatch', [], []);
  p.exportFunction('dispatch', dispatch);
  p.exportFunction('next', next);
  // Define in reverse order. Invocation and width follow the function index.
  p.define(dispatch, b => {
    const zero = b['i32.const'](0), base = b['i32.const'](8);
    const pc = b['i64.load'](zero, lane(0)), x = b['i64.load'](base, lane(0));
    const valid = b.block('valid'), first = b.block('first'), second = b.block('second'), other = b.block('other');
    b.br(b['i64.ge_u'](pc, b['i64.const'](1n << 32n)), other.to(), valid.to());
    b.at(valid);
    b.switch(b['i32.wrap_i64'](pc), [[0, first.to()], [1, second.to()]], other.to());
    b.at(first);
    b['i64.store'](base, b['i64.mulh_s'](x, x), lane(1));
    b.ret();
    b.at(second);
    b['i64.store'](base, b['i64.mul'](x, x), lane(1));
    b.ret();
    b.at(other);
    b['i64.store'](base, b['i64.const'](-1n), lane(1));
    b.ret();
  });
  p.define(next, b => {
    const zero = b['i32.const'](0);
    b['i64.store'](zero, b['i64.add'](b['i64.load'](zero, lane(0)), b['i64.const'](1n)), lane(0));
    b.ret();
  });
  return p.finish();
}

test('native windows use defined indices, offset views and dense guarded dispatch', () => {
  const unit = kernels(), before = unit.ir.revision;
  const widths = [1, 3], code = nativeWindow(unit, widths);
  widths[1] = 1;
  try {
    assert.ok(code.bytes > 0);
    assert.equal(unit.ir.revision, before);
    const x = -(1n << 62n) + 3n;
    const data = BigInt64Array.of(-2n, 0n, x, 0n, -3n);
    const frame = data.subarray(1, 4);
    for (const [pc, answer] of [[0n, x * x >> 64n], [1n, BigInt.asIntN(64, x * x)], [2n, -1n], [1n << 32n, -1n], [-1n, -1n]]) {
      frame[0] = pc;
      code.invoke(1, frame);
      assert.deepEqual([...data], [-2n, pc, x, answer, -3n]);
      code.invoke(0, frame);
      assert.deepEqual([...data], [-2n, pc + 1n, x, answer, -3n]);
    }
    assert.throws(() => code.invoke(1, data.subarray(1, 3)), /BigInt64Array/);
  } finally { code.close(); }
  code.close();
  assert.throws(() => code.invoke(0, new BigInt64Array(1)), /closed/);
});

function leaf(body: (b: AnyBuilder) => void) {
  const p = mid.program({ mems });
  const f = p.declare('leaf', [], []);
  p.exportFunction('leaf', f);
  p.define(f, body);
  return p.finish();
}

function mappings(): number {
  // Count executable mappings of the compiler-produced images, including
  // already-unlinked files. The one process-local .node loader stays resident.
  return readFileSync('/proc/self/maps', 'utf8').split('\n')
    .filter(line => line.includes('/ctk-window-') && line.includes('.so') && line.includes('r-xp')).length;
}

test('the same image can be opened, called and released beyond the spec host slot limit', () => {
  const before = mappings();
  withWindowImage(kernels(), [1, 3], open => {
    const calls = 4096 + 1; // MAX_INST in src/native/host.c, plus one.
    const frame = BigInt64Array.of(0n);
    for (let n = 0; n < calls; n++) {
      const code = open();
      try {
        if (n === 0) assert.equal(mappings(), before + 1);
        code.invoke(0, frame);
      } finally { code.close(); }
      if (n === 0) assert.equal(mappings(), before);
    }
    assert.equal(frame[0], BigInt(calls));
    assert.equal(mappings(), before);
  });
});

test('published methods retain their own receiver after the opener and file are gone', () => {
  const before = mappings();
  const [a, b] = withWindowImage(kernels(), [1, 3], open => [open(), open()]);
  const { invoke, close } = b;
  a.close();
  try {
    const frame = BigInt64Array.of(41n);
    invoke(0, frame);
    assert.equal(frame[0], 42n);
    assert.equal(mappings(), before + 1);
  } finally { close(); }
  assert.equal(mappings(), before);
  assert.throws(() => invoke(0, BigInt64Array.of(0n)), /closed/);
});

test('independently compiled modules own separate mappings and release them immediately', () => {
  const before = mappings();
  const unit = kernels(), first = nativeWindow(unit, [1, 3]);
  try {
    mid.standard.run(unit.ir);
    const second = nativeWindow(unit, [1, 3]);
    try {
      assert.equal(mappings(), before + 2);
      const frame = BigInt64Array.of((1n << 63n) - 1n);
      first.invoke(0, frame);
      first.close();
      assert.equal(mappings(), before + 1);
      second.invoke(0, frame);
      assert.equal(frame[0], -(1n << 63n) + 1n);
      assert.throws(() => first.invoke(0, frame), /closed/);
    } finally { second.close(); }
  } finally { first.close(); }
  assert.equal(mappings(), before);
});

test('the addon validates indices and actual backing storage at every call', () => {
  const code = nativeWindow(kernels(), [1, 3]);
  try {
    const frame = BigInt64Array.of(1n, -3n, 0n);
    for (const index of [-1, 0.5, 2, NaN, Infinity, 2 ** 32])
      assert.throws(() => code.invoke(index, frame), /function index/);
    // @ts-expect-error Unsigned words have a different element type.
    assert.throws(() => code.invoke(1, new BigUint64Array(3)), /BigInt64Array/);
    // @ts-expect-error Plain arrays have no backing store for a native call.
    assert.throws(() => code.invoke(1, [1n, -3n, 0n]), /BigInt64Array/);
    assert.throws(() => code.invoke(1, new BigInt64Array(new SharedArrayBuffer(frame.byteLength))), /BigInt64Array/);
    const short = frame.subarray(0, 2);
    Object.defineProperty(short, 'length', { value: 3 });
    assert.throws(() => code.invoke(1, short), /BigInt64Array/);
    const detached = frame.slice();
    structuredClone(detached.buffer, { transfer: [detached.buffer] });
    assert.throws(() => code.invoke(1, detached), /BigInt64Array/);
    assert.deepEqual([...frame], [1n, -3n, 0n]);
    code.invoke(1, frame);
    assert.deepEqual([...frame], [1n, -3n, 9n]);
  } finally { code.close(); }
});

test('a window requires complete function metadata, no guest state and a representable word count', () => {
  const bare = () => leaf(b => b.ret());
  const state = /requires one memory/;
  const unit = bare();
  for (const words of [[], [1, 2], [-1], [NaN], [1.5], [65536 / 8 + 1], [2 ** 32]])
    assert.throws(() => nativeWindow(unit, words), /word count/);
  for (const edit of [
    (m: typeof unit.module) => m.mems = [],
    (m: typeof unit.module) => m.imports.push({ module: 'host', name: 'call', desc: { kind: 'func', type: 0 } }),
    (m: typeof unit.module) => m.start = 0,
    (m: typeof unit.module) => m.tables.push({ elem: 'funcref', limits: { min: 0 } }),
    (m: typeof unit.module) => m.tags.push(0),
    (m: typeof unit.module) => m.globals.push({ type: { type: 'i32', mutable: true }, init: [{ op: 'i32.const', value: 0 }] }),
    (m: typeof unit.module) => m.datas.push({ mode: 'passive', memory: 0, bytes: new Uint8Array(1) }),
    (m: typeof unit.module) => m.elems.push({ mode: 'passive', table: 0, type: 'funcref', init: [] }),
  ]) {
    const program = bare();
    edit(program.module);
    assert.throws(() => nativeWindow(program, [1]), state);
  }
  const missing = bare();
  missing.module.exports.length = 0;
  assert.throws(() => nativeWindow(missing, [1]), /exported/);
  const wrongIndex = bare();
  wrongIndex.module.exports[0].index = 1;
  assert.throws(() => nativeWindow(wrongIndex, [1]), /invalid native window export/);
  const wrongType = bare();
  wrongType.module.types[0].params.push('i32');
  assert.throws(() => nativeWindow(wrongType, [1]), /exported/);
  const badBody = leaf(b => b.ret(b['i64.const'](0n)));
  assert.throws(() => nativeWindow(badBody, [1]), /verify-mid: leaf/);
});

test('a masked byte index addresses only aligned subarray lanes before and after optimization', () => {
  for (const plan of [mid.baseline, mid.standard]) {
    const program = leaf(b => {
      const control = b['i64.load'](b['i32.const'](0), lane(0));
      const address = b['i32.and'](b['i32.wrap_i64'](control), b['i32.const'](24));
      const x = b['i64.load'](address, lane(1));
      b['i64.store'](address, b['i64.add'](x, b['i64.const'](1n)), lane(1));
      b.ret();
    });
    plan.run(program.ir);
    const w = nativeWindow(program, [5]);
    try {
      const storage = BigInt64Array.of(3n, 0n, 10n, 20n, 30n, 40n, 5n);
      const frame = storage.subarray(1, 6);
      for (const index of [0n, 8n, 17n, -1n, 1n << 31n, (1n << 32n) + 24n]) {
        frame[0] = index;
        w.invoke(0, frame);
      }
      assert.deepEqual([...storage], [3n, (1n << 32n) + 24n, 12n, 21n, 31n, 42n, 5n]);
      assert.throws(() => w.invoke(0, frame.subarray(0, 4)), /BigInt64Array/);
    } finally { w.close(); }
  }
});

test('masked addressing rejects unaligned, unknown or overflowing bounds', () => {
  for (const [bits, offset] of [[1, 0], [7, 1], [8, 8], [-8, 0], [0, 2 ** 32], [undefined, 0]]) {
    const p = leaf(b => {
      const x = b['i32.wrap_i64'](b['i64.load'](b['i32.const'](0), lane(0)));
      const mask = bits === undefined ? x : b['i32.const'](bits);
      b['i64.load'](b['i32.and'](x, mask), { offset, align: 3 });
      b.ret();
    });
    assert.throws(() => nativeWindow(p, [2]), /masked aligned/);
  }
});

test('unsupported effects, traps, sparse switches and unchecked or out-of-range addresses fail before loading', () => {
  const before = mappings();
  const reject = (body: (b: AnyBuilder) => void, reason: RegExp) => {
    assert.throws(() => nativeWindow(leaf(body), [1]), reason);
  };
  reject(b => { b.call({ func: 0, ty: '' }); b.ret(); }, /leaf: .*call/);
  reject(b => { b['memory.grow'](b['i32.const'](1)); b.ret(); }, /leaf: .*memory.grow/);
  reject(b => { b['global.get']({ global: 0, ty: 'i64' }); b.ret(); }, /leaf: .*global.get/);
  reject(b => { b['i32.load'](b['i32.const'](0), { offset: 0, align: 2 }); b.ret(); }, /leaf: .*i32.load/);
  reject(b => { b['i64.div_s'](b['i64.const'](1n), b['i64.const'](0n)); b.ret(); }, /leaf: .*i64.div_s/);
  reject(b => b.unreachable(), /leaf: .*unreachable/);
  reject(b => {
    const done = b.block('done');
    b.switch(b['i32.const'](1), [[1, done.to()]], done.to());
    b.at(done);
    b.ret();
  }, /dense cases/);
  reject(b => {
    const x = b['i64.load'](b['i32.const'](0), lane(0));
    b['i64.store'](b['i32.wrap_i64'](x), x, lane(0));
    b.ret();
  }, /leaf: i64.store requires fixed/);
  for (const [base, offset, align] of [[0, 8, 3], [0, -8, 3], [-8, 8, 3], [0, 2 ** 32, 3], [0, 0, 2], [0, 1, 3]])
    reject(b => { b['i64.load'](b['i32.const'](base), { offset, align }); b.ret(); }, /leaf: i64.load requires fixed/);
  assert.equal(mappings(), before);
});

test('a custom Mid plan cannot widen a previously valid store past its declared prefix', () => {
  const unit = kernels();
  const plan = mid.standard.derive('move-store');
  plan.steps().get('function/final-simplify').after(tk.pass('move').run(fn => {
    if (fn.name === 'next') fn.values('i64.store')[0].setAttr('offset', 8);
  }));
  plan.run(unit.ir);
  assert.throws(() => nativeWindow(unit, [1, 3]), /next: i64.store requires fixed/);
});

test('window stages expose target and link work and release a new image on observer failure', () => {
  const before = mappings(), names: string[] = [];
  assert.throws(() => tk.instrument({ after(e) {
    if (e.kind !== 'stage') return;
    names.push(e.name);
    if (e.name === 'window.loader' || e.name === 'window.open') assert.equal(e.result, undefined);
    if (e.name === 'window.open') {
      assert.equal(mappings(), before + 1);
      throw Error('observer stopped');
    }
  } }, () => nativeWindow(kernels(), [1, 3])), /observer stopped/);
  assert.equal(mappings(), before);
  assert(names.includes('window.target'));
  assert(names.indexOf('window.assemble') > names.indexOf('window.target'));
  assert(names.indexOf('window.open') > names.indexOf('window.assemble'));
});

test('disjoint windows own one checked native image through the last close', () => {
  const before = mappings();
  for (const first of [0, 1]) {
    const handles = linkWindows(nativeWindow, kernels(), [[1], [3]]);
    assert.equal(mappings(), before + 1);
    assert.equal(handles[0].bytes, handles[1].bytes);
    const word = BigInt64Array.of(41n), frame = BigInt64Array.of(1n, 3n, 0n);
    handles[0].invoke(0, word);
    handles[1].invoke(0, frame);
    assert.deepEqual([...word, ...frame], [42n, 1n, 3n, 9n]);
    assert.throws(() => handles[1].invoke(0, word), /BigInt64Array/);
    // The adjacent entry is valid in the parent, but belongs to another owner.
    assert.throws(() => handles[0].invoke(1, frame), /partition function index/);
    assert.throws(() => handles[1].invoke(-1, frame), /partition function index/);
    handles[first].close();
    handles[first].close();
    assert.equal(mappings(), before + 1);
    assert.throws(() => handles[first].invoke(0, frame), /closed/);
    handles[1 - first].invoke(0, frame);
    assert.equal(frame[0], first === 0 ? 1n : 2n);
    handles[1 - first].close();
    assert.equal(mappings(), before);
  }
});

test('window groups cover every function before invoking the linker', () => {
  const unit = kernels();
  for (const groups of [[], [[1]], [[1, 3], []], [[1], [3, 2]]]) {
    assert.throws(() => linkWindows(() => assert.fail('unexpected link'), unit, groups), /partition/);
  }
});

function privateStore(run: (path: string, budget: number) => void) {
  const path = mkdtempSync(join(tmpdir(), 'ctk-products-'));
  // PERF-03's largest individual library was 69,616 bytes, with a 32-byte
  // digest here. Leave one such slot for every distinct variant in this file.
  try { run(path, 7 * (69616 + 32)); }
  finally { rmSync(path, { recursive: true }); }
}

test('window reuse rechecks the input and opens independent mappings before eviction', () => privateStore((root, budget) => {
  const store = windowStore(root, 'toolchain-a', budget).doc(({ params }) => ({ summary: String(params.hits) }));
  const before = mappings(), names: string[] = [];
  const link = () => tk.instrument({ after(e) {
    if (e.kind === 'stage' && e.name.startsWith('window.')) names.push(e.name);
  } }, () => linkWindows(store.link, kernels(), [[1], [3]]));
  assert.equal(store.help().summary, '0');
  assert.deepEqual(readdirSync(root), []);
  const original = link();
  try {
    assert(names.includes('window.target') && names.includes('window.assemble'));
    assert(names.indexOf('window.publish') > names.indexOf('window.open'));
    names.length = 0;
    const copy = link();
    try {
      assert.equal(mappings(), before + 2);
      assert.equal(store.help().summary, '1');
      assert.equal(store.describe().published, 1);
      assert(names.includes('window.lookup') && names.includes('window.open'));
      assert(!names.includes('window.target') && !names.includes('window.assemble'));
      assert.throws(() => store.link(kernels(), [1, 2]), /inside the native window/);
      assert.equal(store.describe().absent, 1);
      assert.equal(store.evict(), original[0].bytes + 32);
      original[0].close();
      original[1].close();
      assert.equal(mappings(), before + 1);
      const frame = BigInt64Array.of(41n);
      copy[0].invoke(0, frame);
      assert.equal(frame[0], 42n);
      assert.throws(() => copy[0].invoke(1, frame), /partition function index/);
    } finally { for (const handle of copy) handle.close(); }
    for (const handle of link()) handle.close();
    assert.equal(store.describe().published, 2);
  } finally { for (const handle of original) handle.close(); }
  assert.equal(mappings(), before);
}));

test('identity binds build, features, ordered widths, exports and code', () => privateStore((root, budget) => {
  const store = windowStore(root, 'toolchain-a', budget);
  const program = kernels();
  store.link(program, [1, 3]).close();
  store.link(program, [3, 3]).close();
  const features = { ...program.features, simd: !program.features.simd };
  store.link({ ...program, features }, [1, 3]).close();
  const reordered = kernels();
  reordered.module.exports.reverse();
  store.link(reordered, [1, 3]).close();
  const build = windowStore(root, 'toolchain-b', budget);
  build.link(program, [1, 3]).close();
  assert.equal(build.describe().absent, 1);
  const value = (k: bigint) => leaf(b => {
    b['i64.store'](b['i32.const'](0), b['i64.const'](k), lane(0));
    b.ret();
  });
  for (const k of [11n, 12n, 11n]) {
    const h = store.link(value(k), [1]);
    try {
      const frame = BigInt64Array.of(0n);
      h.invoke(0, frame);
      assert.equal(frame[0], k);
    } finally { h.close(); }
  }
  assert.equal(store.describe().absent, 6);
  assert.equal(store.describe().hits, 1);
}));

test('invalid or exchanged products rebuild and a partial publication never becomes a hit', () => privateStore((root, budget) => {
  const store = windowStore(root, 'builder', budget);
  const link = (width = 1) => store.link(kernels(), [width, 3]).close();
  link();
  const [name] = readdirSync(root), file = join(root, name);
  const record = readFileSync(file);
  link(2);
  const other = join(root, readdirSync(root).find(n => n !== name)!);
  const changed = Buffer.from(record);
  changed[changed.length - 1] ^= 1;
  const corruptions = [record.subarray(0, 1), record.subarray(0, -1), changed, readFileSync(other)];
  for (const bytes of corruptions) {
    writeFileSync(file, bytes);
    link();
  }
  chmodSync(file, 0o644);
  link();
  assert.equal(store.describe().invalid, corruptions.length + 1);
  assert.equal(store.describe().hits, 0);
  link();
  assert.equal(store.describe().hits, 1);
  const pending = join(root, '.window.pending');
  writeFileSync(pending, record.subarray(0, 1));
  assert.equal(store.evict(), undefined);
  link();
  link(3);
  assert.equal(store.describe().hits, 2);
  assert.equal(store.describe().skipped, 1);
  unlinkSync(pending);
  link(3);
  assert.equal(store.describe().absent, 4);
}));

test('owner, alias and aggregate budget checks protect product publication', () => privateStore((root, budget) => {
  const store = windowStore(root, 'builder', budget);
  chmodSync(root, 0o755);
  assert.throws(() => store.link(kernels(), [1, 3]), /owner-only/);
  chmodSync(root, 0o700);
  const redirect = join(root, 'redirect');
  symlinkSync(root, redirect);
  assert.throws(() => windowStore(redirect + '/', 'builder', budget).link(kernels(), [1, 3]));
  unlinkSync(redirect);
  const h = store.link(kernels(), [1, 3]);
  h.close();
  const file = join(root, readdirSync(root)[0]), alias = join(root, 'unrelated');
  const tight = windowStore(root, 'builder', h.bytes + 32);
  tight.link(kernels(), [2, 3]).close();
  assert.equal(tight.describe().skipped, 1);
  assert.equal(readdirSync(root).length, 1);
  const smaller = windowStore(root, 'builder', h.bytes + 31);
  smaller.link(kernels(), [1, 3]).close();
  assert.equal(smaller.describe().invalid, 1);
  assert.equal(smaller.describe().skipped, 1);
  linkSync(file, alias);
  store.link(kernels(), [1, 3]).close();
  unlinkSync(file);
  symlinkSync(alias, file);
  store.link(kernels(), [1, 3]).close();
  assert.equal(store.describe().invalid, 2);
  assert.equal(store.describe().skipped, 2);
  assert.equal(store.evict(), 0);
  assert.equal(readFileSync(alias).length, h.bytes + 32);
}));
