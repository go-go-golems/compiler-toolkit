// Ticket study: what a program pays for being able to stop, with the lowering os/courier generates (02 wrote it by hand).
//
// Three kernels that can stop and do not: `loop` calls a leaf n times (the optimizer inlines it), `fib` is all calls with
// values kept across them, `memory` is all loads and stores, at addresses it computes.
// Each is built three ways and optimized by mid.standard:
//   plain     no request in it
//   tested    the branch to the request is there and leads to a trap: the price of the kernel's own test
//   courier   the branch leads to a request, through planStops().lower()
// Then `stops`: what one stop and one move cost, on the example `tree`.
//
// node --conditions=ctk-source 05-courier-costs.mjs check      results, code sizes and frames; no clock
// node --conditions=ctk-source 05-courier-costs.mjs time OUT   medians of 9 rounds (uu, through the timing service)
import { writeFileSync } from 'node:fs';
import { mid, verifyMid, MidControl } from '@go-go-golems/ctk-mid';
import { nativeInstance } from '@go-go-golems/ctk-run/instance';
import { wasmBinary } from '@go-go-golems/ctk-backend/wasm';
import { Process, native, planStops, web } from '../../../../../../os/courier/src/index.ts';
import { tree, wat } from '../../../../../../os/courier/examples/programs.ts';

const I = 'i32', k = (b, n) => b['i32.const'](n);
/** goes to the request, or the trap, when `i` is -1: never here */
const gate = (b, c, kind, ask, i) => {
  if (kind === 'plain') return;
  const stop = c.label('stop'), ok = c.label('ok');
  c.branch(b['i32.eq'](i, k(b, -1)), stop, ok);
  c.cold(() => { c.bind(stop); if (kind === 'courier') { b.call({ func: ask, ty: '' }); c.goto(ok); } else b.unreachable(); });
  c.bind(ok);
};
const kernels = {
  loop(kind) {
    const m = mid.program(), ask = kind === 'courier' ? m.importFunction('os', 'suspend', [], []) : -1;
    const leaf = m.declare('leaf', [I, I], [I]), run = m.declare('run', [I], [I]);
    m.define(leaf, (b, i, acc) => { const c = new MidControl(b); gate(b, c, kind, ask, i); c.ret(b['i32.xor'](b['i32.mul'](b['i32.add'](acc, i), k(b, 0x9e3779b1 | 0)), b['i32.shr_u'](acc, k(b, 7)))); });
    m.define(run, (b, n) => {
      const c = new MidControl(b), head = c.label('head', [I, I]), go = c.label('go'), out = c.label('out');
      c.goto(head, k(b, 0), k(b, 1)); const [i, acc] = c.bind(head); c.branch(b['i32.lt_s'](i, n), go, out);
      c.bind(go); const next = b.call(i, acc, { func: leaf, ty: I }); c.goto(head, b['i32.add'](i, k(b, 1)), next); c.bind(out); c.ret(acc);
    });
    m.exportFunction('run', run); return m.finish();
  },
  memory(kind) { // for (i = acc = 0; i < n; i++) { at = 8 * (acc & 1023); acc = m[at] * K + i; m[at + 4] = acc; m[at] += acc }
    const m = mid.program({ mems: [{ limits: { min: 1 } }], exports: [{ name: 'memory', kind: 'memory', index: 0 }] }), ask = kind === 'courier' ? m.importFunction('os', 'suspend', [], []) : -1;
    const run = m.declare('run', [I], [I]), at = offset => ({ offset, align: 2 });
    m.define(run, (b, n) => {
      const c = new MidControl(b); gate(b, c, kind, ask, n);
      const head = c.label('head', [I, I]), go = c.label('go'), out = c.label('out');
      // every run starts from the same memory
      b['memory.fill'](k(b, 0), k(b, 0), k(b, 8192));
      c.goto(head, k(b, 0), k(b, 0)); const [i, acc] = c.bind(head); c.branch(b['i32.lt_s'](i, n), go, out);
      c.bind(go); const p = b['i32.shl'](b['i32.and'](acc, k(b, 1023)), k(b, 3)), old = b['i32.load'](p, at(0));
      const next = b['i32.add'](b['i32.mul'](old, k(b, 0x9e3779b1 | 0)), i); b['i32.store'](p, next, at(4)); b['i32.store'](p, b['i32.add'](b['i32.load'](p, at(0)), next), at(0));
      c.goto(head, b['i32.add'](i, k(b, 1)), next); c.bind(out); c.ret(acc);
    });
    m.exportFunction('run', run); return m.finish();
  },
  fib(kind) {
    const m = mid.program(), ask = kind === 'courier' ? m.importFunction('os', 'suspend', [], []) : -1, fib = m.declare('fib', [I], [I]);
    m.define(fib, (b, n) => {
      const c = new MidControl(b); gate(b, c, kind, ask, n);
      const small = c.label('small'), big = c.label('big'); c.branch(b['i32.lt_s'](n, k(b, 2)), small, big);
      c.bind(small); c.ret(n); c.bind(big);
      c.ret(b['i32.add'](b.call(b['i32.sub'](n, k(b, 1)), { func: fib, ty: I }), b.call(b['i32.sub'](n, k(b, 2)), { func: fib, ty: I })));
    });
    m.exportFunction('run', fib); return m.finish();
  },
};
const want = {
  loop: n => { let a = 1; for (let i = 0; i < n; i++) a = Math.imul(a + i | 0, 0x9e3779b1 | 0) ^ (a >>> 7); return a | 0; },
  memory: n => { const m = new Int32Array(1024); let a = 0; for (let i = 0; i < n; i++) { const p = a & 1023; a = Math.imul(m[p], 0x9e3779b1 | 0) + i | 0; m[p] += a; } return a; },
  fib: n => { let a = 0, b = 1; while (n--) [a, b] = [b, a + b]; return a; },
};
const calls = { loop: n => n, memory: n => n, fib: n => 2 * want.fib(n + 1) - 1 };
const make = (kernel, kind) => {
  const p = kernels[kernel](kind);
  if (kind === 'courier') return { program: planStops(p).lower().program, entry: 'start:run' };
  p.ir.apply(verifyMid); mid.standard.run(p.ir); p.ir.apply(verifyMid);
  return { program: p, entry: 'run' };
};
const start = (engine, { program, entry }) => {
  const parks = entry !== 'run', last = r => { const a = [].concat(r); if (parks && a[0]) throw Error('it stopped'); return a[a.length - 1]; };
  if (engine === 'native') { const vm = nativeInstance(program); return { run: n => last(vm.invoke(entry, [n], { params: [I], results: parks ? [I, I] : [I] })), close: () => vm.close() }; }
  const e = new WebAssembly.Instance(new WebAssembly.Module(wasmBinary(program))).exports; return { run: n => last(e[entry](n)), close() {} };
};
const all = Object.keys(kernels).flatMap(kernel => ['plain', 'tested', 'courier'].flatMap(kind => ['native', 'wasm'].map(engine => ({ kernel, kind, engine }))));
const treeRun = (open, guest, move) => { let p = Process.start(guest, open, 'tree', [7]), n = 0; while (p.request) { n++; if (move) p = Process.thaw(guest, open, p.freeze()); p.reply([1]); } p.close(); return n; };

const [mode, out] = process.argv.slice(2);
if (mode === 'check') {
  for (const v of all) { const vm = start(v.engine, make(v.kernel, v.kind)); for (const n of [0, 1, 7, 20]) if (vm.run(n) !== want[v.kernel](n)) throw Error(`${v.kernel} ${v.kind} ${v.engine}: run(${n}) = ${vm.run(n)}`); vm.close(); }
  console.log('both kernels compute the reference, three ways, on native code and WebAssembly\n');
  console.log(['program', 'values', 'able to stop', 'wasm bytes', 'able to stop'].join('\t'));
  for (const [name, p] of Object.entries({ loop: kernels.loop('courier'), memory: kernels.memory('courier'), fib: kernels.fib('courier'), tree: tree(), wc: await wat('wc.wat') })) {
    const g = planStops(p).lower(), { values } = g; mid.standard.run(p.ir);
    console.log([name, values.before, values.after, wasmBinary(p).length, wasmBinary(g.program).length].join('\t'));
  }
  console.log(['\ndepth', 'stops', 'frames written', 'whole stacks would be'].join('\t'));
  const guest = planStops(tree()).lower();
  for (const d of [2, 4, 6, 8, 10]) {
    const p = Process.start(guest, web, 'tree', [d]); let whole = 0;
    while (p.request) { whole += JSON.parse(new TextDecoder().decode(p.image())).frames.length; p.reply([1]); }
    console.log([d, p.counters.stops, p.counters.frames, whole].join('\t'));
  }
} else if (mode === 'time') {
  const N = { loop: 20_000_000, memory: 10_000_000, fib: 32 }, answer = Object.fromEntries(Object.entries(N).map(([q, n]) => [q, want[q](n)])), rows = [];
  const ns = f => { const t = process.hrtime.bigint(); f(); return Number(process.hrtime.bigint() - t); }, middle = a => [...a].sort((x, y) => x - y)[a.length >> 1];
  const vms = all.map(v => ({ ...v, vm: start(v.engine, make(v.kernel, v.kind)), t: [] })); for (const v of vms) v.vm.run(v.kernel === 'fib' ? 22 : 100_000);
  const guest = planStops(tree()).lower(), stops = [['a stop and its reply', web, 'wasm', false, 1], ['a stop and its reply', native, 'native', false, 1], ['a move to a fresh engine', web, 'wasm', true, 1]].map(([name, open, engine, move]) => ({ name, open, engine, move, t: [] }));
  for (const s of stops) treeRun(s.open, guest, s.move);
  for (let r = 0; r < 9; r++) {
    for (const v of r % 2 ? [...vms].reverse() : vms) v.t.push(ns(() => { if (v.vm.run(N[v.kernel]) !== answer[v.kernel]) throw Error(v.kernel); }) / calls[v.kernel](N[v.kernel]));
    for (const s of stops) { let n = 0; const t = ns(() => (n = treeRun(s.open, guest, s.move))); s.t.push(t / n); }
  }
  const row = (a, b, c, t) => rows.push([a, b, c, middle(t).toFixed(3), Math.min(...t).toFixed(3), Math.max(...t).toFixed(3)].join('\t'));
  for (const v of vms) { row(v.kernel, v.kind, v.engine, v.t); v.vm.close(); } for (const s of stops) row('tree(7)', s.name, s.engine, s.t);
  writeFileSync(out, ['kernel\tbuilt\tengine\tmedian_ns\tmin\tmax', ...rows].join('\n') + '\n');
} else throw Error('check or time OUT');
