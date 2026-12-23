// Ticket study: what each way of making calls suspendable costs while nothing stops.
//
// One kernel, `for (i = 0; i < n; i++) acc = leaf(i, acc)`, where leaf can stop (it never does here), built by hand in
// Mid five ways, then optimized and compiled like any program:
//
//   plain       ordinary calls, the marker erased: the reference
//   status      ordinary calls; a callee also returns a status word, tested after each call (doc 02's choice)
//   global      the same, with the status in a mutable global instead of a result
//   trampoline  explicit frames in memory and a compiled dispatch loop: the driver of doc 01 §6 moved into Mid
//   host        doc 01 §6 as written: the driver is JavaScript, one engine call per transition
//
// node --conditions=ctk-source 02-lowering-costs.mjs check        results only, no clock (what may run on a laptop)
// node --conditions=ctk-source 02-lowering-costs.mjs time OUT     medians of 9 rounds (uu, through the timing service)
import { writeFileSync } from 'node:fs';
import { mid, verifyMid, MidControl } from '@go-go-golems/ctk-mid';
import { nativeInstance } from '@go-go-golems/ctk-run/instance';
import { nativeWindow } from '@go-go-golems/ctk-run/window';
import { wasmBinary } from '@go-go-golems/ctk-backend/wasm';

const I = 'i32', k = (b, n) => b['i32.const'](n), at = o => ({ offset: o, align: 2 });
const body = (b, i, acc) => b['i32.xor'](b['i32.mul'](b['i32.add'](acc, i), k(b, 0x9e3779b1 | 0)), b['i32.shr_u'](acc, k(b, 7)));
const expected = n => { let a = 1; for (let i = 0; i < n; i++) a = Math.imul(a + i | 0, 0x9e3779b1 | 0) ^ (a >>> 7); return a | 0; };
// leaf stops when i is -1, which the kernel never passes
const stops = (b, i) => b['i32.eq'](i, k(b, -1));
const loop = (b, n, step) => { // for (i = 0, acc = 1; i < n; i++) acc = step(i, acc)
  const c = new MidControl(b), head = c.label('head', [I, I]), go = c.label('go'), out = c.label('out');
  c.goto(head, k(b, 0), k(b, 1)); const [i, acc] = c.bind(head); c.branch(b['i32.lt_s'](i, n), go, out);
  c.bind(go); const next = step(c, i, acc); c.goto(head, b['i32.add'](i, k(b, 1)), next); c.bind(out); return acc;
};
const program = () => mid.program({ mems: [{ limits: { min: 1 } }], exports: [{ name: 'memory', kind: 'memory', index: 0 }], globals: [{ type: { type: I, mutable: true }, init: [{ op: 'i32.const', value: 0 }] }] });
const finish = (m, leaf) => { const p = m.finish(); for (const f of p.ir.fns) if (f.name === leaf) f.meta.noinline = true; p.ir.apply(verifyMid); mid.standard.run(p.ir); p.ir.apply(verifyMid); return p; };

const build = {
  plain() {
    const m = program(), leaf = m.declare('leaf', [I, I], [I]), run = m.declare('run', [I], [I]);
    m.define(leaf, (b, i, acc) => b.ret(body(b, i, acc)));
    m.define(run, (b, n) => b.ret(loop(b, n, (c, i, acc) => b.call(i, acc, { func: leaf, ty: I }))));
    m.exportFunction('run', run); return finish(m, 'leaf');
  },
  status() {
    const m = program(), leaf = m.declare('leaf', [I, I], [I, I]), run = m.declare('run', [I], [I]);
    m.define(leaf, (b, i, acc) => { const c = new MidControl(b), p = c.label('park'), ok = c.label('ok'); c.branch(stops(b, i), p, ok); c.cold(() => { c.bind(p); b['i32.store'](k(b, 0), i, at(0)); c.ret(k(b, 1), k(b, 0)); }); c.bind(ok); c.ret(k(b, 0), body(b, i, acc)); });
    m.define(run, (b, n) => b.ret(loop(b, n, (c, i, acc) => {
      const t = b.call(i, acc, { func: leaf, ty: 'i32,i32' }), st = b.proj(t, { index: 0, ty: I }), r = b.proj(t, { index: 1, ty: I });
      const up = c.label('unwind'), ok = c.label('ok'); c.branch(st, up, ok);
      c.bind(up); b['i32.store'](k(b, 0), i, at(8)); b['i32.store'](k(b, 0), n, at(12)); c.ret(k(b, -1)); c.bind(ok); return r;
    })));
    m.exportFunction('run', run); return finish(m, 'leaf');
  },
  global() {
    const m = program(), leaf = m.declare('leaf', [I, I], [I]), run = m.declare('run', [I], [I]);
    m.define(leaf, (b, i, acc) => { const c = new MidControl(b), p = c.label('park'), ok = c.label('ok'); c.branch(stops(b, i), p, ok); c.bind(p); b['i32.store'](k(b, 0), i, at(0)); b['global.set'](k(b, 1), { global: 0 }); c.ret(k(b, 0)); c.bind(ok); c.ret(body(b, i, acc)); });
    m.define(run, (b, n) => b.ret(loop(b, n, (c, i, acc) => {
      const r = b.call(i, acc, { func: leaf, ty: I }), up = c.label('unwind'), ok = c.label('ok'); c.branch(b['global.get']({ global: 0, ty: I }), up, ok);
      c.bind(up); b['i32.store'](k(b, 0), i, at(8)); b['i32.store'](k(b, 0), n, at(12)); c.ret(k(b, -1)); c.bind(ok); return r;
    })));
    m.exportFunction('run', run); return finish(m, 'leaf');
  },
  // Entries: 0 leaf(i, acc) with arguments at 16 and 20; 1 run.afterLeaf with its frame {i, n} at 24 and the result at 16.
  // An entry returns the next one to run, 2 when the answer is at 16.
  trampoline() {
    const m = program(), leaf = m.declare('leaf.start', [], [I]), start = m.declare('run.start', [I], [I]), after = m.declare('run.afterLeaf', [], [I]), run = m.declare('run', [I], [I]);
    const put = (b, o, v) => b['i32.store'](k(b, 0), v, at(o)), get = (b, o) => b['i32.load'](k(b, 0), at(o));
    m.define(leaf, b => { const i = get(b, 16), c = new MidControl(b), p = c.label('park'), ok = c.label('ok'); c.branch(stops(b, i), p, ok); c.bind(p); put(b, 0, i); c.ret(k(b, 3)); c.bind(ok); put(b, 16, body(b, i, get(b, 20))); c.ret(k(b, 1)); });
    const turn = (b, c, i, n, acc) => { const go = c.label('go'), out = c.label('out'); c.branch(b['i32.lt_s'](i, n), go, out); c.bind(go); put(b, 24, i); put(b, 28, n); put(b, 16, i); put(b, 20, acc); c.ret(k(b, 0)); c.bind(out); put(b, 16, acc); c.ret(k(b, 2)); };
    m.define(start, (b, n) => turn(b, new MidControl(b), k(b, 0), n, k(b, 1)));
    m.define(after, b => turn(b, new MidControl(b), b['i32.add'](get(b, 24), k(b, 1)), get(b, 28), get(b, 16)));
    m.define(run, (b, n) => {
      const c = new MidControl(b), next = c.label('next', [I]), a = c.label('leaf'), r = c.label('after'), out = c.label('out');
      c.goto(next, b.call(n, { func: start, ty: I })); const [e] = c.bind(next);
      b.switch(e, [[0, a.block.to()], [1, r.block.to()]], out.block.to());
      c.bind(a); c.goto(next, b.call({ func: leaf, ty: I })); c.bind(r); c.goto(next, b.call({ func: after, ty: I })); c.bind(out); c.ret(get(b, 16));
    });
    m.exportFunction('run', run);
    const p = m.finish(); for (const f of p.ir.fns) f.meta.noinline = true; p.ir.apply(verifyMid); mid.standard.run(p.ir); p.ir.apply(verifyMid); return p;
  },
};
/** one empty entry: what a transition of the host driver costs on its own */
const empty = () => { const m = mid.program({ mems: [{ limits: { min: 1 } }] }), f = m.declare('nothing', [], []); m.define(f, b => b.ret()); m.exportFunction('nothing', f); return m.finish(); };

const native = p => { const vm = nativeInstance(p); return { run: n => vm.invoke('run', [n], { params: [I], results: [I] })[0], close: () => vm.close() }; };
const wasm = p => { const e = new WebAssembly.Instance(new WebAssembly.Module(wasmBinary(p))).exports; return { run: n => e.run(n), close() {} }; };
const [mode, out] = process.argv.slice(2);
if (mode === 'check') {
  for (const [name, make] of Object.entries(build)) for (const [engine, open] of Object.entries({ native, wasm })) {
    const vm = open(make()); for (const n of [0, 1, 7, 1000]) if (vm.run(n) !== expected(n)) throw Error(`${name} on ${engine}: run(${n}) = ${vm.run(n)}, want ${expected(n)}`); vm.close();
  }
  console.log('every lowering computes the reference on native code and WebAssembly');
} else if (mode === 'time') {
  const N = 20_000_000; expected.cache = expected(N); const T = 20_000, rounds = 9, rows = [], ns = f => { const t = process.hrtime.bigint(); f(); return Number(process.hrtime.bigint() - t); };
  const vms = Object.entries(build).flatMap(([name, make]) => Object.entries({ native, wasm }).map(([engine, open]) => ({ name, engine, vm: open(make()), t: [] })));
  for (const v of vms) v.vm.run(100_000);
  const w = nativeWindow(empty(), [0]), frame = new BigInt64Array(1), inst = nativeInstance(empty()), tw = [], ti = [];
  for (let i = 0; i < 1e5; i++) w.invoke(0, frame);
  for (let r = 0; r < rounds; r++) {
    for (const v of r % 2 ? [...vms].reverse() : vms) v.t.push(ns(() => { if (v.vm.run(N) !== expected.cache) throw Error(v.name); }) / N);
    tw.push(ns(() => { for (let i = 0; i < T; i++) w.invoke(0, frame); }) / T); ti.push(ns(() => { for (let i = 0; i < T; i++) inst.invoke('nothing', [], { params: [], results: [] }); }) / T);
  }
  const mid5 = a => [...a].sort((x, y) => x - y)[a.length >> 1], row = (name, engine, t) => rows.push([name, engine, mid5(t).toFixed(3), Math.min(...t).toFixed(3), Math.max(...t).toFixed(3)].join('\t'));
  for (const v of vms) { row(v.name, v.engine, v.t); v.vm.close(); }
  row('one transition, in-process window', 'native', tw); row('one transition, nativeInstance pipe', 'native', ti); w.close(); inst.close();
  writeFileSync(out, ['lowering\tengine\tmedian_ns_per_call\tmin\tmax', ...rows].join('\n') + '\n');
} else throw Error('check or time OUT');
