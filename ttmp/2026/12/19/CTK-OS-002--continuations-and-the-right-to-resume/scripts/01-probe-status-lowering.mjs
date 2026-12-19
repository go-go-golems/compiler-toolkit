// Ticket probe, hand-written Mid: (1) what tk.std.liveness keeps at the two sites of the design's example; (2) the
// status-return lowering resumed frame by frame, alternating native and WebAssembly engines at every stop.
// Run from the repository root: node --conditions=ctk-source <this file>
import { tk } from '@go-go-golems/compiler-toolkit';
import { mid, verifyMid, MidControl } from '@go-go-golems/ctk-mid';
import { nativeInstance } from '@go-go-golems/ctk-run/instance';
import { wasmBinary } from '@go-go-golems/ctk-backend/wasm';
const I = 'i32', k = (b, n) => b['i32.const'](n);

// ---- 1. the design's fixture, and what liveness says at its two sites
function fixture(cond, finalUsesN) {
  const m = mid.program(), names = new Map();
  const mark = m.importFunction('os', 'suspend', [], []);
  const outer = m.declare('outer', [I], [I]), inner = m.declare('inner', [I], [I]);
  const sites = {};
  m.define(outer, (b, n) => {
    const mul = b['i32.add'](n, k(b, 1)); const x = b.call(n, { func: inner, ty: I });
    names.set(n, 'n').set(mul, 'multiplier').set(x, 'x'); sites.outer = x;
    const p = b['i32.mul'](mul, x); b.ret(finalUsesN ? b['i32.add'](p, n) : p);
  });
  m.define(inner, (b, n) => {
    const L = new MidControl(b).label('test', [I, I]), test = L.block, body = b.block('body'), park = b.block('park'), adv = b.block('advance'), done = b.block('done');
    const [i, s] = L.params; b.jump(test.to(k(b, 0), k(b, 0)));
    b.at(test); b.br(b['i32.lt_s'](i, n), body.to(), done.to());
    b.at(body); const s1 = b['i32.add'](s, i); b.br(cond(b, i), park.to(), adv.to());
    b.at(park); sites.inner = b.call({ func: mark, ty: '' }); b.jump(adv.to());
    b.at(adv); b.jump(test.to(b['i32.add'](i, k(b, 1)), s1));
    b.at(done); b.ret(s);
    names.set(n, 'n').set(i, 'i').set(s, 's').set(s1, 's1');
  });
  return { ir: m.ir, sites, names };
}
for (const fin of [false, true]) {
  const f = fixture((b, i) => b['i32.eq'](i, k(b, 5)), fin);
  for (const fn of ['outer', 'inner']) {
    const facts = tk.std.liveness(f.ir.fns.get ? f.ir.fns.get(fn) : f.ir.fns.find(x => x.name === fn), { coverage: 'all' });
    const c = f.sites[fn]; const kept = facts.across(new Set([c])).get(c);
    console.log(fin ? 'return multiplier*x + n |' : 'return multiplier*x     |', fn, 'saves', kept.map(v => f.names.get(v) ?? '?' + v.kind).join(', '));
  }
}

// ---- 2. the alternative: native call + status check; frames are written only when a stop really happens
const FR = { offset: 0, align: 2 };
function unwinding(parkWhen) {
  const m = mid.program({ mems: [{ limits: { min: 1 } }], exports: [{ name: 'memory', kind: 'memory', index: 0 }] });
  const loop = m.declare('inner', [I, I, I], [I]), outer = m.declare('outer', [I], [I]);
  const aI = m.declare('inner.afterStop', [I, I, I], [I]), aO = m.declare('outer.afterInner', [I, I], [I]);
  const push = (b, ...ws) => { const top = b['i32.load'](k(b, 0), FR); ws.forEach((w, j) => b['i32.store'](top, w, { offset: 16 + 4 * j, align: 2 })); b['i32.store'](k(b, 0), b['i32.add'](top, k(b, 16)), FR); };
  const result = (b, v) => { b['i32.store'](k(b, 4), v, FR); b.ret(k(b, 0)); };
  m.define(loop, (b, n, i0, s0) => {
    const L = new MidControl(b).label('test', [I, I]), test = L.block, body = b.block('body'), park = b.block('park'), adv = b.block('adv'), done = b.block('done');
    const [i, s] = L.params; b.jump(test.to(i0, s0));
    b.at(test); b.br(b['i32.lt_s'](i, n), body.to(), done.to());
    b.at(body); const s1 = b['i32.add'](s, i); b.br(parkWhen(b, i), park.to(), adv.to());
    b.at(park); push(b, k(b, 2), n, i, s1); b.ret(k(b, 1));
    b.at(adv); b.jump(test.to(b['i32.add'](i, k(b, 1)), s1));
    b.at(done); result(b, s);
  });
  m.define(outer, (b, n) => {
    const mul = b['i32.add'](n, k(b, 1)), st = b.call(n, k(b, 0), k(b, 0), { func: loop, ty: I });
    const up = b.block('up'), ok = b.block('ok'); b.br(st, up.to(), ok.to());
    b.at(up); push(b, k(b, 1), mul, k(b, 0), k(b, 0)); b.ret(k(b, 1));
    b.at(ok); result(b, b['i32.mul'](mul, b['i32.load'](k(b, 4), FR)));
  });
  m.define(aI, (b, n, i, s) => b.ret(b.call(n, b['i32.add'](i, k(b, 1)), s, { func: loop, ty: I })));
  m.define(aO, (b, mul, x) => result(b, b['i32.mul'](mul, x)));
  for (const [n, h] of Object.entries({ outer, 'inner.afterStop': aI, 'outer.afterInner': aO })) m.exportFunction(n, h);
  const p = m.finish(); p.ir.apply(verifyMid); return p;
}
const engines = {
  native(p) { const vm = nativeInstance(p); return { call: (f, a) => vm.invoke(f, a, { params: a.map(() => I), results: [I] })[0], mem: (o, n) => vm.snapshot(o, n), close: () => vm.close() }; },
  wasm(p) { const e = new WebAssembly.Instance(new WebAssembly.Module(wasmBinary(p))).exports; return { call: (f, a) => e[f](...a), mem: (o, n) => new DataView(e.memory.buffer.slice(o, o + n)), close() {} }; },
};
const frames = vm => { const top = vm.mem(0, 4).getInt32(0, true), d = vm.mem(16, Math.max(top, 4)), out = []; for (let o = 0; o < top; o += 16) out.push([0, 4, 8, 12].map(j => d.getInt32(o + j, true))); return out; };
function run(p, n, route) {       // a fresh engine after every stop: innermost frame first
  let crossings = 0, stops = 0, at = 0, chain = [], images = [];
  const open = () => engines[route[at++ % route.length]](p);
  let vm = open(); const call = (f, a) => { crossings++; return vm.call(f, a); };
  let st = call('outer', [n]);
  for (;;) {
    if (st) { stops++; chain = [...frames(vm), ...chain]; images.push(JSON.stringify(chain)); chain = JSON.parse(images.at(-1)); vm.close(); vm = open(); }
    else if (!chain.length) { const r = vm.mem(4, 4).getInt32(0, true); vm.close(); return { r, crossings, stops, images }; }
    const x = st ? 0 : vm.mem(4, 4).getInt32(0, true), [site, a, b, c] = chain.shift();
    st = site === 2 ? call('inner.afterStop', [a, b, c]) : call('outer.afterInner', [a, x]);
  }
}
const once = unwinding((b, i) => b['i32.eq'](i, k(b, 5))), many = unwinding((b, i) => b['i32.eq'](b['i32.and'](i, k(b, 3)), k(b, 1)));
for (const n of [0, 5, 6, 10]) { const r = run(once, n, ['native', 'wasm']); console.log('stop at 5  n', n, 'result', r.r, 'stops', r.stops, 'host calls', r.crossings, r.images.join(' ')); }
for (const n of [10, 40]) { const r = run(many, n, ['native', 'wasm']), w = (n + 1) * n * (n - 1) / 2; console.log('stop often n', n, 'result', r.r, r.r === w ? 'ok' : 'WRONG want ' + w, 'stops', r.stops, 'host calls', r.crossings); }
