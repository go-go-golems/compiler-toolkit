// The collector (CTK-JS-005 design-doc/01 §7.2, §7.3): random object graphs built in a module's heap from the host,
// collected, and compared with what the roots reached before (the same graph, the same values, unreachable objects
// gone, every heap pointer in the new space); and the heap verifier on deliberately broken heaps. On mid's interpreter
// and WebAssembly. Programs under the stress mode are test/stress/gc-*.test.ts's.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tk } from '@go-go-golems/compiler-toolkit';
import { emitModule, encode } from '@go-go-golems/ctk-backend/wasm';
import type { WasmModule } from '@go-go-golems/ctk-mid';
import { ABORT, GLOBAL, HeapView, Image, RuntimeModule, compileRtq, fieldOffset, interpreterContext, root, runtimeSources } from '../src/index.ts';
import { classShapes, keepRoots } from '../src/rtq/gc.ts';
import { rng } from './rng.ts';
import type { Rng } from './rng.ts';

const ROOT_STACK = 4096;
const SEMISPACE = 64 << 10;

interface GcModule {
  m: RuntimeModule;
  ir: ReturnType<RuntimeModule['finish']>['ir'];
  shell: WasmModule;
  names: string[];
  /** an image FixedArray of 8 slots (undefined), its tagged pointer */
  holder: number;
}

/** the runtime lowered into a module with an image and a root stack: a module that collects */
function gcModule(verify = true): GcModule {
  const m = new RuntimeModule(undefined, { pages: 1, maxPages: 1024, start: 0 });
  const image = new Image();
  m.image = image;
  image.tableIndex = n => (m.has(n) ? m.tableIndex(n) : 0);
  m.gc = { verify, semispace: SEMISPACE };
  compileRtq(runtimeSources(), m);
  const holder = image.fixedArray(new Array(8).fill(root('undefined')));
  const { datas, end } = image.finish();
  m.datas.push(...datas);
  const base = Math.ceil(end / 8) * 8;
  m.memory.rootStack = { base, size: ROOT_STACK };
  m.memory.start = base + ROOT_STACK;
  m.gc.image = { end, objects: image.objects };
  const { ir, shell, names } = m.finish();
  keepRoots(ir, m);
  ir.apply(tk.std.verifySSA);
  return { m, ir, shell, names, holder };
}

/** a module on an engine: its functions, memory and globals */
interface Running {
  call(fn: string, args: unknown[]): unknown;
  dv(): DataView;
  global(i: number): number;
  setGlobal(i: number, v: number): void;
}
function onInterpreter(x: GcModule): Running {
  const ctx = interpreterContext(x.ir, x.names, x.m);
  return {
    call: (fn, args) => (x.ir.run(fn, args, ctx) as unknown[])[0],
    dv: () => ctx.dv,
    global: i => Number(ctx.globals[i].value),
    setGlobal: (i, v) => void (ctx.globals[i].value = v),
  };
}
const WASM = new WeakMap<GcModule, object>();
function onWasm(x: GcModule): Running {
  const W = (globalThis as unknown as { WebAssembly: { Module: new (b: Uint8Array) => object; Instance: new (m: object) => { exports: Record<string, any> } } }).WebAssembly;
  const exported = Object.values(GLOBAL).filter(g => g !== GLOBAL.abort && g !== GLOBAL.pending_exception);
  const shell = { ...x.shell, exports: [...x.shell.exports, ...exported.map(g => ({ name: `g${g}`, kind: 'global' as const, index: g }))] };
  // the module's code once per module (emitting it is most of the cost), an instance per call
  let compiled = WASM.get(x);
  if (!compiled) WASM.set(x, (compiled = new W.Module(encode(emitModule(shell as WasmModule, x.ir.clone()).module))));
  const exports = new W.Instance(compiled).exports;
  const g = (i: number) => (i === GLOBAL.abort ? exports.abort : exports[`g${i}`]);
  return {
    call: (fn, args) => exports[fn](...args),
    dv: () => new DataView(exports.memory.buffer),
    global: i => Number(g(i).value),
    setGlobal: (i, v) => void (g(i).value = v),
  };
}

// ---------------------------------------------------------------- objects made from the host, and read back
const word = (dv: DataView, at: number): bigint => dv.getBigInt64(at, true);
const setWord = (dv: DataView, at: number, w: bigint) => dv.setBigInt64(at, w, true);
const smi = (n: number): bigint => BigInt(n) << 32n;
const OBJECTS = fieldOffset('FixedArray', 'objects');
const LENGTH = fieldOffset('FixedArrayBase', 'length');

/** a bump allocator in the module's current space, as the runtime's (top moves past each object) */
class Maker {
  declare r: Running;
  constructor(r: Running) {
    this.r = r;
  }
  alloc(size: number): number {
    const at = this.r.global(GLOBAL.top);
    this.r.setGlobal(GLOBAL.top, at + Math.ceil(size / 8) * 8);
    return at;
  }
  number(x: number): bigint {
    const at = this.alloc(16);
    setWord(this.r.dv(), at, BigInt(root('HeapNumber')));
    this.r.dv().setFloat64(at + 8, x, true);
    return BigInt(at + 1);
  }
  array(n: number): bigint {
    const at = this.alloc(OBJECTS + 8 * n);
    const dv = this.r.dv();
    setWord(dv, at, BigInt(root('FixedArray')));
    dv.setInt32(at + LENGTH, n, true);
    for (let i = 0; i < n; i++) setWord(dv, at + OBJECTS + 8 * i, smi(i));
    return BigInt(at + 1);
  }
  string(s: string): bigint {
    const top = this.r.global(GLOBAL.top);
    const h = new HeapView(this.r.dv()).useSpace(top, this.r.global(GLOBAL.gc_space_end));
    const t = h.string(s) as bigint;
    this.r.setGlobal(GLOBAL.top, Math.ceil(h.next / 8) * 8);
    return t;
  }
  cons(first: bigint, second: bigint, length: number): bigint {
    const cls = 'ConsOneByteString';
    const at = this.alloc(32);
    const dv = this.r.dv();
    setWord(dv, at, BigInt(root(cls)));
    dv.setUint32(at + fieldOffset(cls, 'hashField'), 0, true);
    dv.setInt32(at + fieldOffset(cls, 'length'), length, true);
    setWord(dv, at + fieldOffset(cls, 'first'), first);
    setWord(dv, at + fieldOffset(cls, 'second'), second);
    return BigInt(at + 1);
  }
}

/** the graph a tagged value reaches, as text: shared objects by their first visit's number, image and root objects by
 * address (they do not move) */
function canon(r: Running, t: bigint, seen = new Map<number, number>()): string {
  if ((t & 0xffffffffn) === 0n) return `smi ${t >> 32n}`;
  const at = Number(t) - 1;
  const space = r.global(GLOBAL.gc_space);
  if (at < space) return `fixed@${at}`;
  if (seen.has(at)) return `#${seen.get(at)}`;
  seen.set(at, seen.size);
  const h = new HeapView(r.dv());
  const cls = h.classOf(t);
  const dv = r.dv();
  if (cls === 'HeapNumber') return `num ${dv.getFloat64(at + 8, true)}`;
  if (cls === 'FixedArray') {
    const n = dv.getInt32(at + LENGTH, true);
    return `[${Array.from({ length: n }, (_, i) => canon(r, word(dv, at + OBJECTS + 8 * i), seen)).join(', ')}]`;
  }
  if (cls === 'ConsOneByteString') return `cons(${canon(r, word(dv, at + 16), seen)}, ${canon(r, word(dv, at + 24), seen)})`;
  return `${cls} ${JSON.stringify(h.readString(t))}`;
}

/** every heap pointer the roots reach is in the current space */
function allInSpace(r: Running, t: bigint, seen = new Set<number>()): boolean {
  if ((t & 0xffffffffn) === 0n) return true;
  const at = Number(t) - 1;
  const space = r.global(GLOBAL.gc_space);
  if (at < space - ROOT_STACK) return true;
  if (at < space || at >= r.global(GLOBAL.top)) return false;
  if (seen.has(at)) return true;
  seen.add(at);
  const h = new HeapView(r.dv());
  const cls = h.classOf(t);
  const dv = r.dv();
  if (cls === 'FixedArray') return Array.from({ length: dv.getInt32(at + LENGTH, true) }, (_, i) => word(dv, at + OBJECTS + 8 * i)).every(w => allInSpace(r, w, seen));
  if (cls === 'ConsOneByteString') return allInSpace(r, word(dv, at + 16), seen) && allInSpace(r, word(dv, at + 24), seen);
  return true;
}

/** a random graph of numbers, strings, cons strings and arrays (cycles included); its roots. The strings keep their
 * invariants (the verifier's rule 4): a cons string's halves are strings and its length their sum, at least 13 */
function randomGraph(mk: Maker, g: Rng, n: number): bigint[] {
  const objs: bigint[] = [];
  const arrays: bigint[] = [];
  const strings = new Map<bigint, number>();
  const string = (s: string) => {
    const t = mk.string(s);
    strings.set(t, s.length);
    return t;
  };
  for (let i = 0; i < n; i++) {
    const k = g.int(4);
    if (k === 0) objs.push(mk.number(g.next() * 1000 - 500));
    else if (k === 1) objs.push(string(`s${i}-${'x'.repeat(g.int(20))}`));
    else if (k === 2 && strings.size > 0) {
      const a = string(`a${i}`.padEnd(13, '-'));
      const halves = [...strings.keys()];
      const b = halves[g.int(halves.length)]!;
      const c = mk.cons(a, b, 13 + strings.get(b)!);
      strings.set(c, 13 + strings.get(b)!);
      objs.push(c);
    } else {
      const a = mk.array(1 + g.int(5));
      objs.push(a);
      arrays.push(a);
    }
  }
  // the arrays' elements: any object, Smis, image objects; so some objects are unreachable and some shared or cyclic
  const dv = mk.r.dv();
  for (const a of arrays) {
    const at = Number(a) - 1;
    const len = dv.getInt32(at + LENGTH, true);
    for (let i = 0; i < len; i++) {
      const c = g.int(6);
      setWord(dv, at + OBJECTS + 8 * i, c === 0 ? smi(g.int(100)) : c === 1 ? BigInt(root('null')) : objs[g.int(objs.length)]);
    }
  }
  return Array.from({ length: 4 }, () => objs[g.int(objs.length)]);
}

/** the root stack's top set to `top`, as a reservation does: the limit (the end of the part in use) at least as high */
function reserveTo(r: Running, top: number): void {
  r.setGlobal(GLOBAL.root_sp, top);
  if (r.global(GLOBAL.root_limit) < top) r.setGlobal(GLOBAL.root_limit, top);
}

const ENGINES: [string, (x: GcModule) => Running][] = [
  ['interpreter', onInterpreter],
  ['WebAssembly', onWasm],
];
const module = gcModule();

for (const [name, run] of ENGINES)
  test(`${name}: a collection keeps exactly the graph the roots reach (root stack, image card, pending exception)`, () => {
    for (let seed = 1; seed <= 6; seed++) {
      const r = run(module);
      const mk = new Maker(r);
      const g = rng(seed);
      const roots = randomGraph(mk, g, 60);
      // roots: the root stack's words, an image array's slot through the write barrier, the pending exception
      const base = module.m.memory.rootStack!.base;
      roots.slice(0, 2).forEach((t, i) => setWord(r.dv(), base + 8 * i, t));
      reserveTo(r, base + 16);
      const slot = Number(module.holder) - 1 + OBJECTS + 8 * 3;
      setWord(r.dv(), slot, roots[2]);
      r.call('WriteBarrier', [slot]);
      const pending = roots[3];
      const before = [canon(r, word(r.dv(), base)), canon(r, word(r.dv(), base + 8)), canon(r, word(r.dv(), slot))];
      // the pending exception is a global: canon it through a root-stack word the collector updates too
      setWord(r.dv(), base + 16, pending);
      reserveTo(r, base + 24);
      before.push(canon(r, pending));
      const oldSpace = r.global(GLOBAL.gc_space);
      const count = r.global(GLOBAL.gc_count);
      r.call('CollectGarbage', [0]);
      assert.notEqual(r.global(GLOBAL.gc_space), oldSpace, 'the spaces swapped');
      assert.equal(r.global(GLOBAL.gc_count), count + 1, 'gc_count counts the collection');
      const after = [base, base + 8, slot, base + 16].map(at => word(r.dv(), at));
      assert.deepEqual(after.map(t => canon(r, t)), before, `seed ${seed}: the same graph`);
      assert.ok(after.every(t => allInSpace(r, t)), `seed ${seed}: every pointer in the new space`);
      // nothing else was copied: the bytes in the space are those of the reachable objects (a second collection copies
      // the same amount)
      const live = r.global(GLOBAL.top) - r.global(GLOBAL.gc_space);
      r.call('CollectGarbage', [0]);
      assert.equal(r.global(GLOBAL.top) - r.global(GLOBAL.gc_space), live, `seed ${seed}: only reachable objects survive`);
      assert.deepEqual([base, base + 8, slot, base + 16].map(at => canon(r, word(r.dv(), at))), before);
      // the old space is zapped
      const old = r.global(GLOBAL.gc_other);
      assert.equal(r.dv().getUint8(old + 8), 0xf1);
    }
  });

for (const [name, run] of ENGINES)
  test(`${name}: the space grows when the copies fill more than half of it`, () => {
    const r = run(module);
    const mk = new Maker(r);
    const base = module.m.memory.rootStack!.base;
    // live data of 3/4 of a semispace, held by one array on the root stack
    const n = Math.floor((SEMISPACE * 3) / 4 / 1024);
    const a = mk.array(n);
    for (let i = 0; i < n; i++) setWord(r.dv(), Number(a) - 1 + OBJECTS + 8 * i, mk.array(126));
    setWord(r.dv(), base, a);
    reserveTo(r, base + 8);
    const before = canon(r, a);
    r.call('CollectGarbage', [0]);
    assert.ok(r.global(GLOBAL.gc_other_end) - r.global(GLOBAL.gc_other) >= 2 * SEMISPACE, 'the next to-space is twice as large');
    r.call('CollectGarbage', [0]);
    assert.equal(r.global(GLOBAL.gc_space_end) - r.global(GLOBAL.gc_space), 2 * SEMISPACE);
    assert.equal(canon(r, word(r.dv(), base)), before);
  });

let unverifiedModule: GcModule | undefined;
/** a module without the heap verifier: what a collection does when nothing checks it afterwards */
const unverified = () => (unverifiedModule ??= gcModule(false));

for (const [name, run] of ENGINES)
  test(`${name}: the root stack above the top: cleared by a collection up to the limit, which goes down to the top; RootStackOverflow raises it (CTK-JS-017 §2.2)`, () => {
    // without the verifier: its own frames (VerifyObject's) reserve words above the top after the clearing
    const x = unverified();
    const r = run(x);
    const mk = new Maker(r);
    const base = x.m.memory.rootStack!.base;
    const end = base + ROOT_STACK;
    assert.equal(r.global(GLOBAL.root_limit), base, 'the limit starts at the base');
    // three words written by a frame that then returned to one word
    const objs = [mk.array(1), mk.string('kept'), mk.array(2)];
    objs.forEach((o, i) => setWord(r.dv(), base + 8 * i, o));
    reserveTo(r, base + 24);
    r.setGlobal(GLOBAL.root_sp, base + 8);
    const kept = canon(r, objs[0]);
    r.call('CollectGarbage', [0]);
    assert.equal(canon(r, word(r.dv(), base)), kept, 'the word below the top is updated');
    assert.ok(allInSpace(r, word(r.dv(), base)));
    assert.deepEqual([word(r.dv(), base + 8), word(r.dv(), base + 16)], [0n, 0n], 'the words above the top are zero');
    assert.equal(r.global(GLOBAL.root_limit), base + 8, 'the limit is the top');
    // a reservation past the limit: room up to the end (the slack is larger than this root stack)
    r.call('RootStackOverflow', [base + 64]);
    assert.equal(r.global(GLOBAL.root_limit), end);
    let outcome = 'returned';
    try {
      r.call('RootStackOverflow', [end + 8]);
    } catch {
      outcome = `abort ${r.global(GLOBAL.abort)}`;
    }
    assert.equal(outcome, `abort ${ABORT.rootStackOverflow}`);
  });

for (const [name, run] of ENGINES)
  test(`${name}: survivors that do not fit the next space abort as heap exhausted; nothing is copied past its end (PR #49 review)`, () => {
    const x = unverified();
    const r = run(x);
    const mk = new Maker(r);
    const base = x.m.memory.rootStack!.base;
    // live data of 3/4 of a semispace, held by one array on the root stack (as in the growth test)
    const n = Math.floor((SEMISPACE * 3) / 4 / 1024);
    const a = mk.array(n);
    for (let i = 0; i < n; i++) setWord(r.dv(), Number(a) - 1 + OBJECTS + 8 * i, mk.array(126));
    setWord(r.dv(), base, a);
    reserveTo(r, base + 8);
    // the state a failed MemoryGrow leaves PrepareNextSpace in: the next to-space is an older, smaller one
    r.setGlobal(GLOBAL.gc_other_end, r.global(GLOBAL.gc_other) + SEMISPACE / 4);
    let outcome = 'collected';
    try {
      r.call('CollectGarbage', [0]);
    } catch {
      outcome = `abort ${r.global(GLOBAL.abort)}`;
    }
    assert.equal(outcome, `abort ${ABORT.heapExhausted}`);
  });

// ---------------------------------------------------------------- the verifier on broken heaps
/** what VerifyHeap does with a heap: 'ok', or the abort's reason after its trap */
function verify(r: Running): string {
  try {
    r.call('VerifyHeap', [0]);
    return 'ok';
  } catch {
    return `abort ${r.global(GLOBAL.abort)}`;
  }
}
const BROKEN = `abort ${ABORT.heapVerify}`;

for (const [name, run] of ENGINES)
  test(`${name}: the heap verifier finds each broken heap`, () => {
    const fresh = () => {
      const r = run(module);
      const mk = new Maker(r);
      const a = mk.array(3);
      const s = mk.string('a string that is long enough');
      setWord(r.dv(), Number(a) - 1 + OBJECTS, s);
      const base = module.m.memory.rootStack!.base;
      setWord(r.dv(), base, a);
      reserveTo(r, base + 8);
      return { r, a, s, base };
    };
    assert.equal(verify(fresh().r), 'ok', 'a sound heap');
    // a dangling field: a pointer into the middle of an object
    let h = fresh();
    setWord(h.r.dv(), Number(h.a) - 1 + OBJECTS + 8, h.s + 8n);
    assert.equal(verify(h.r), BROKEN, 'a pointer into an object');
    // a forwarding word in a field
    h = fresh();
    setWord(h.r.dv(), Number(h.a) - 1 + OBJECTS + 8, h.s + 2n);
    assert.equal(verify(h.r), BROKEN, 'a forwarding word');
    // a pointer into the other space
    h = fresh();
    setWord(h.r.dv(), Number(h.a) - 1 + OBJECTS + 8, BigInt(h.r.global(GLOBAL.gc_other) + 1));
    assert.equal(verify(h.r), BROKEN, 'a pointer into the other space');
    // an image field that points into the heap, on a clean card (a store without the write barrier)
    h = fresh();
    setWord(h.r.dv(), Number(module.holder) - 1 + OBJECTS, h.s);
    assert.equal(verify(h.r), BROKEN, 'a clean card');
    h.r.call('WriteBarrier', [Number(module.holder) - 1 + OBJECTS]);
    assert.equal(verify(h.r), 'ok', 'the same store with the barrier');
    // a root-stack word that is not a valid pointer
    h = fresh();
    setWord(h.r.dv(), h.base, 12345n);
    assert.equal(verify(h.r), BROKEN, 'a root-stack word that is neither a Smi nor a pointer');
    // a word above the top and below the limit (a returned frame's, which a later frame may leave unwritten) that is
    // not a valid pointer (CTK-JS-017 design-doc/01 §2.2)
    h = fresh();
    h.r.setGlobal(GLOBAL.root_limit, h.base + 16);
    setWord(h.r.dv(), h.base + 8, h.s);
    assert.equal(verify(h.r), 'ok', 'a valid pointer above the top');
    setWord(h.r.dv(), h.base + 8, BigInt(h.r.global(GLOBAL.gc_other) + 1));
    assert.equal(verify(h.r), BROKEN, 'a pointer into the other space above the top');
    // a map word that is not a map
    h = fresh();
    setWord(h.r.dv(), Number(h.s) - 1, h.a);
    assert.equal(verify(h.r), BROKEN, 'a map word that points to a FixedArray');
    // rule 4, a class's invariants: a cons string whose length is not its halves' sum (VerifyString)
    h = fresh();
    const mk = new Maker(h.r);
    const c = mk.cons(mk.string('first half'), mk.string('second half'), 21);
    setWord(h.r.dv(), Number(h.a) - 1 + OBJECTS + 8, c);
    assert.equal(verify(h.r), 'ok', 'a sound cons string');
    h.r.dv().setInt32(Number(c) - 1 + fieldOffset('ConsOneByteString', 'length'), 22, true);
    assert.equal(verify(h.r), BROKEN, "a cons string's length that is not the sum of its halves'");
  });

test('a class whose visitor misses a field: the field is left pointing into the zapped space, where its first use traps', () => {
  // a visitor generated from a declaration that lost ConsOneByteString.second (shapes are generated once and cached).
  // The verifier walks fields with the same visitors, so its rules 2 and 3 cannot see the field either: what catches
  // the mistake is the zap (design-doc/01 §5.6), which makes the stale pointer's first use trap in the stress mode, and
  // for a class with invariants that read the field, rule 4 (a cons string's length is its halves'). Built without the
  // verifier around collections, so that the collection completes and the zap can be seen.
  const cons = classShapes().find(s => s.name === 'ConsOneByteString')!;
  const saved = cons.tagged;
  cons.tagged = saved.slice(0, -1);
  let broken: GcModule;
  try {
    broken = gcModule(false);
  } finally {
    cons.tagged = saved;
  }
  const r = onInterpreter(broken);
  const mk = new Maker(r);
  const c = mk.cons(mk.string('first half'), mk.string('second half'), 21);
  const base = broken.m.memory.rootStack!.base;
  setWord(r.dv(), base, c);
  reserveTo(r, base + 8);
  r.call('CollectGarbage', [0]);
  const moved = Number(word(r.dv(), base)) - 1;
  const second = Number(word(r.dv(), moved + fieldOffset('ConsOneByteString', 'second'))) - 1;
  assert.ok(second >= r.global(GLOBAL.gc_other) && second < r.global(GLOBAL.gc_other_end), 'second still points into the old space');
  assert.equal(word(r.dv(), second), 0xf1f1f1f1f1f1f1f1n - 2n ** 64n, 'which is zapped: its map word is a pointer past memory');
  assert.equal(verify(r), BROKEN, "rule 4: the cons string's second half is no string of the length it needs");
  // the sound visitors update both halves
  const sound = onInterpreter(module);
  const mk2 = new Maker(sound);
  setWord(sound.dv(), base, mk2.cons(mk2.string('first half'), mk2.string('second half'), 21));
  reserveTo(sound, base + 8);
  sound.call('CollectGarbage', [0]);
  assert.equal(canon(sound, word(sound.dv(), base)), 'cons(SeqOneByteString "first half", SeqOneByteString "second half")');
});
