// This is a ticket driver. Scheme code, production lowerings and the collector are unmodified.
import assert from 'node:assert/strict';
import { tk } from '@go-go-golems/compiler-toolkit';
import { compiler, decode } from '@go-go-golems/ctk-scheme';
import { keepCollectorsCalled, mid, profileMid, readProfile, ROOT_SLOT_BYTES, verifyMid } from '@go-go-golems/ctk-mid';
import { instantiateWeb } from '@go-go-golems/ctk-run/web';
import { PAGE } from '@go-go-golems/ctk-run';
import { nativeInstance } from '@go-go-golems/ctk-run/instance';
import { traversal, cycle, merge, shared } from './12-programs.mjs';
import { rootStack } from '../../../../../../apps/scheme/src/heap.ts';

const heap = { stress: true, heapBytes: 4096, rootBytes: 1024 }; // heap.test.ts bounded stress space and root area
const verification = tk.seq(tk.std.verifySSA, verifyMid);

function staleControl(route) {
  const source = `(define (enter) 0)
    (let ((garbage (cons #f #f)) (pair (cons 42 '())))
      (enter)
      (car pair))`;
  const app = compiler(source, { file: 'stale.scm', heap }).get(route);
  const { ir } = app.program;
  const good = instantiateWeb(app.wasm()).exports;
  const raw = good.main();
  assert.equal(decode(raw), 42);
  assert.equal(good.__collections(), 1);
  // The sole live root was allocated after the discarded pair. Substitute its
  // pre-call SSA value for the reload, leaving the save and collection intact.
  const reads = ir.fn('main').values('i64.load').filter(x => x.attrs.volatile);
  assert.equal(reads.length, 1);
  const [call, before] = reads[0].origin();
  assert.equal(call.kind, 'call');
  reads[0].replaceWith(before);
  ir.apply(verification);
  const bad = instantiateWeb(app.wasm()).exports;
  const stale = bad.main();
  assert.equal(bad.__collections(), 1);
  assert.equal(stale, -1n); // every byte of the stale car was poisoned by the stress collector
  console.log(JSON.stringify({ route, control: 'stale', origin: call.loc.where, good: String(raw), stale: String(stale) }));
}

// Give each volatile root operation a diagnostic label before inlining. The
// inliner copies source locations and records the call being inlined as origin.
// Heap stores are not volatile in this lowering. Classify zeroing from the
// absence of a call origin, never from the stored value (which can be zero).
function annotate(app) {
  const ops = new Map();
  const fns = new Map(app.core.procedures.map(p => ['proc' + p.id, p]));
  const { ir } = app.program;
  for (const fn of ir.fns) {
    const owner = fns.get(fn.name);
    for (const v of fn.values()) {
      if (!v.attrs.volatile) continue;
      assert(['i64.store', 'i64.load'].includes(v.kind));
      const [call, value] = v.origin();
      const kind = !call ? 'zero' : v.kind === 'i64.store' ? 'save' : 'reload';
      const label = 'root-' + ops.size;
      const source = call?.loc?.where ?? owner?.at ?? fn.name;
      const site = { kind, function: owner?.name ?? fn.name, offset: v.attrs.offset, source,
        callee: !call ? null : call.kind === 'call' ? ir.meta.fnNames[call.attrs.func] : call.kind,
        value: value?.loc?.where ?? value?.ref };
      ops.set(label, site);
      v.loc = { where: source, text: label };
    }
  }
  return ops;
}

// Keep the observer outside the entire bounded copying heap. Read the *real*
// root-stack changes, including reservations in inlined calls. Count changed
// slots as the collector rewrites them, distinguishing roots from heap fields.
function observe(app) {
  const { ir, module } = app.program;
  const initial = index => module.globals[index].init[0].value;
  const base = initial(rootStack.sp), limit = initial(rootStack.limit);
  assert.equal(limit - base, heap.rootBytes);
  const counters = limit + 2 * heap.heapBytes;
  const peak = 0, atReturn = 4, moved = 8, bytes = 12;
  // Account for all three 32-bit observations before profileMid reserves pages.
  const pages = Math.ceil((counters + bytes) / PAGE);
  module.mems[0].limits = { min: pages, max: pages };
  ir.apply(tk.pass('scheme-observe').doc({ summary: 'Record peak and final frame depth and changed roots.' }).each(v => {
    function record(slot, value) {
      const b = v.fn.builder(v);
      const addr = b['i32.const'](counters), access = { align: 2, offset: slot };
      const old = b['i32.load'](addr, access);
      b['i32.store'](addr, value(b, old), access);
    }
    if (v.kind === 'global.set' && v.attrs.global === rootStack.sp) {
      record(peak, (b, old) => b.select(v.arg(0), old, b['i32.gt_u'](v.arg(0), old)));
    }
    if (v.fn.name === 'main' && v.kind === 'ret')
      record(atReturn, b => b['global.get']({ global: rootStack.sp, ty: 'i32' }));
    if (v.fn.name === 'collect' && v.kind === 'i64.store') {
      assert.equal(v.attrs.offset, 0);
      record(moved, (b, old) => {
        const inRoots = b['i32.lt_u'](v.arg(0), b['i32.const'](limit));
        const changed = b['i64.ne'](v.arg(1), b['i64.load'](v.arg(0), { offset: 0, align: 3 }));
        return b['i32.add'](old, b['i32.and'](inRoots, changed));
      });
    }
  }));
  const layout = profileMid(ir, module, { mode: 'blocks' });
  ir.apply(verification);
  return { layout, counters, bytes, read(stats, profile) {
    const u32 = off => stats.getUint32(off, true);
    assert.equal(u32(atReturn), base, 'main must release its root frame');
    return { peak: u32(peak) - base, moved: u32(moved),
      profile: readProfile(layout, new Uint8Array(profile.buffer, profile.byteOffset, profile.byteLength)) };
  } };
}

function count(app, ops, profile) {
  const blocks = new Map(profile.blocks.map(b => [b.fn + '/' + b.block, b.count]));
  const emitted = { zero: 0, save: 0, reload: 0 }, executed = { ...emitted };
  const edges = { self: 0, known: 0, indirect: 0, recurse: 0 };
  const names = app.program.ir.meta.fnNames;
  const sites = [];
  for (const fn of app.program.ir.fns) {
    const user = fn.name.startsWith('proc');
    const dom = user && tk.std.dominators(fn);
    for (const block of fn.blocks) {
      const times = blocks.get(fn.name + '/' + block.name) ?? 0;
      for (const v of block.values()) {
        if (v.attrs.volatile) {
          const site = ops.get(v.loc?.text);
          assert(site, 'volatile root location lost in ' + fn.name + '/' + block.name);
          emitted[site.kind]++;
          executed[site.kind] += times;
          if (times && site.kind !== 'zero') sites.push({ ...site, fn: fn.name, block: block.name, times });
        }
        if (user && v.kind === 'jump' && dom.dominates(v.targets[0], block)) edges.self += times;
        if (user && v.kind === 'call' && names[v.attrs.func] === fn.name) edges.recurse += times;
        if (v.kind === 'tail.call') edges.known += times;
        if (v.kind === 'tail.call_indirect') edges.indirect += times;
        if (v.kind.startsWith('tail.')) break; // syntactic return after it cannot execute
      }
    }
  }
  return { emitted, executed, edges, sites };
}

function onNative(app, trace) {
  const vm = nativeInstance(app.program);
  try {
    const [raw] = vm.invoke('main', [], { params: [], results: ['i64'] });
    // A non-scalar result in this corpus always uses memory. The configured
    // bounded heap fits in the original minimum of a single Wasm page.
    const result = decode(raw, raw & 3n ? vm.snapshot(0, PAGE) : undefined);
    const [collections] = vm.invoke('__collections', [], { params: [], results: ['i32'] });
    if (!trace) return { result, collections };
    const { layout, counters, bytes } = trace;
    const observations = trace.read(vm.snapshot(counters, bytes), vm.snapshot(layout.base, layout.bytes));
    return { result, collections, ...observations };
  } finally { vm.close(); }
}

function compile(item, route) {
  const app = compiler(item.source, { file: item.name + '.scm', heap }).get(route);
  const ops = annotate(app);
  const { ir } = app.program;
  keepCollectorsCalled(ir, ['collect']);
  mid.standard.run(ir);
  ir.apply(verification);
  const control = instantiateWeb(app.wasm()).exports;
  const result = decode(control.main(), new DataView(control.memory.buffer));
  assert.deepEqual(result, item.expected, item.name + ' before instrumentation');
  const collections = control.__collections();
  const limits = app.program.module.mems[0].limits;
  assert.equal(limits.min, limits.max);
  assert.equal(limits.min, 1);
  assert.deepEqual(onNative(app), { result, collections }, item.name + ' native without instrumentation');
  const trace = observe(app);
  const web = instantiateWeb(app.wasm()).exports;
  const value = decode(web.main(), new DataView(web.memory.buffer));
  assert.deepEqual(value, result);
  assert.equal(web.__collections(), collections);
  const snapshot = (offset, size) => new DataView(web.memory.buffer, offset, size);
  const { layout, counters, bytes } = trace;
  const { peak, moved, profile } = trace.read(snapshot(counters, bytes), snapshot(layout.base, layout.bytes));
  assert.equal(profile.functions.find(f => f.name === 'collect')?.calls ?? 0, collections);
  const { sites, ...counts } = count(app, ops, profile);
  const native = onNative(app, trace);
  assert.deepEqual({ ...native, profile: undefined }, { result, collections, peak, moved, profile: undefined });
  const actual = count(app, ops, native.profile);
  assert.deepEqual(actual, { sites, ...counts }, item.name + ' native and WebAssembly root sites');
  const summary = { name: item.name, route, value, collections, moved, peak, ...counts };
  console.log(JSON.stringify(summary));
  if (item.trace) console.log(JSON.stringify({ name: item.name, route, sites }));
  if (item === merge) {
    // choose executes twice through an escaping closure. Only the true path
    // executes touch. Its root reaches the same car instruction either way.
    const branch = sites.filter(s => s.function === 'choose' && s.callee !== 'collect');
    for (const op of ['save', 'reload']) {
      const visited = branch.filter(s => s.kind === op);
      assert(visited.length > 0 && visited.every(s => s.times === 1));
    }
  }
  assert(peak >= ROOT_SLOT_BYTES && peak <= heap.rootBytes);
  assert(moved > 0, item.name + ' must change the address of a live root');
  return summary;
}

const route = process.argv[2];
assert(['direct', 'checked'].includes(route));
console.log(JSON.stringify({ route, arch: process.arch, node: process.version, heap,
  plan: mid.standard.name, control: 'without instrumentation', engines: ['native', 'WebAssembly'] }));
staleControl(route);
compile(merge, route);
compile(cycle, route);
for (const kind of ['self', 'known', 'indirect', 'recurse']) {
  // Two steps exercise both directions in the mutual case. Then exceed the
  // capacity of the entire stack even if each step leaks a single root.
  // For the positive control use the last safe depth predicted by the two
  // calibration runs in 12-select-job.txt (56 fixed bytes plus 32 per call).
  const deep = kind === 'recurse' ? Math.floor((heap.rootBytes - 56) / 32) : heap.rootBytes / ROOT_SLOT_BYTES + 1;
  const [shallow, high] = [2, deep].map(n => {
    const outcome = compile(traversal(kind,n), route);
    assert.equal(outcome.edges[kind], n, kind + ' transfer did not survive optimization');
    assert(outcome.collections >= n + 1);
    return outcome;
  });
  if (kind === 'recurse') assert(high.peak > shallow.peak, 'ordinary recursion should retain suspended callers');
  else assert.equal(high.peak, shallow.peak, kind + ' should release its current frame before transfer');
}
compile(shared, route);
