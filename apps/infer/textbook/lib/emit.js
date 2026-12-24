// lib/emit.js: a tree of loops as WebAssembly. compiler-toolkit's Mid is a language of single machine-level instructions in SSA
// form; this file walks the tree and writes them, and the toolkit chooses locals, orders instructions and writes the bytes.
const { mid, MidControl, wasmBinary } = require('book:lib/mid'), L = require('book:lib/lin'), N = require('book:lib/notation'), { pointers } = require('book:lib/addresses'), { buffers } = require('book:lib/printers'), { LANES } = require('book:lib/loops');
const bits = (v) => new Uint32Array(new Float32Array([v]).buffer)[0];
// helpers over the builder b: short names for the instructions that kernels use
function tools(b) {
  const c = new MidControl(b), i = (n) => b['i32.const'](n | 0), add = (x, y) => b['i32.add'](x, y), mul = (x, n) => (n === 1 ? x : n === 0 ? i(0) : (n & (n - 1)) === 0 && n > 0 ? b['i32.shl'](x, i(Math.log2(n))) : b['i32.mul'](x, i(n)));
  const num = (v) => b['f32.const']({ bits: bits(v) }), splat = (x, shape = 'f32x4') => b['v128.splat'](x, { shape }), vec = (operation, x, y, shape = 'f32x4') => b['v128.binop'](x, y, { shape, operation }), un = (operation, x, shape = 'f32x4') => b['v128.unop'](x, { shape, operation });
  //#region loopWords
  // carried: the values that change; body(v, values) returns the next
  function loop(lo, hi, step, carried, body, sure = false) {
    const first = carried.map((x) => x.v);
    const types = carried.map((x) => x.type);
    const head = c.label('loop', ['i32', ...types]);     // parameters
    const done = c.label('done', types);
    // no steps at all? sure: the generator knows there are some
    if (!sure) c.branchOut(b['i32.ge_s'](lo, hi), done, ...first);
    c.goto(head, lo, ...first);
    const [v, ...now] = c.bind(head);
    const next = body(v, now), more = add(v, i(step));
    c.branchOut(b['i32.ge_s'](more, hi), done, ...next);
    c.goto(head, more, ...next);
    return c.bind(done);                    // the values at the end
  }
  //#endregion
  return { b, c, i, add, mul, num, splat, vec, un, loop };
}
const module_ = (name, params, body) => {
  const m = mid.program({}), f = m.declare(name, params.map(() => 'i32'), []); m.define(f, (b, ...args) => { const t = tools(b); body(t, ...args); t.c.ret(); }); m.exportFunction(name, f); const p = m.finish(); p.module.imports.push({ module: 'env', name: 'memory', desc: { kind: 'memory', mem: { limits: { min: 1, max: 65536 } } } }); mid.standard.run(p.ir); return wasmBinary(p);
};
// exp for four numbers: e^x = 2^n · e^r with |r| < 0.35, and a polynomial for e^r. Differs from the exact value by at most 2 units in the last place.
function expv(t, x) { const { b, num, splat, vec, un } = t, k = (v) => splat(num(v)), y = vec('min', vec('max', x, k(-87.3)), k(88.3)), n = un('nearest', vec('mul', y, k(1.44269504))), r = vec('sub', vec('sub', y, vec('mul', n, k(0.693359375))), vec('mul', n, k(-2.12194440e-4))); let p = k(1.9875691500e-4); for (const c of [1.3981999507e-3, 8.3334519073e-3, 4.1665795894e-2, 1.6666665459e-1, 5.0000001201e-1, 1, 1]) p = vec('add', vec('mul', p, r), k(c)); const e = b['v128.shift'](vec('add', un('trunc_sat_f32x4_s', n, 'i32x4'), splat(t.i(127), 'i32x4'), 'i32x4'), t.i(23), { shape: 'i32x4', operation: 'shl' }); return vec('mul', p, e); }
// buffers of other elements: a number is widened when it is loaded and narrowed when it is stored; between the two it is f32
const WIDTH = { f32: 4, i32: 4, i16: 2, i8: 1 };
function elements({ b, vec, un }, types) {
  const typeOf = (buf) => types[buf] ?? 'f32', low = (x, wide, narrow) => un(`extend_low_${narrow}_s`, x, wide), whole = (x) => un('trunc_sat_f32x4_s', x, 'i32x4');
  const LOAD = { f32: [(p, at) => b['f32.load'](p, at), (p, at) => b['v128.load'](p, at)], i32: [(p, at) => b['f32.convert_i32_s'](b['i32.load'](p, at)), (p, at) => un('convert_i32x4_s', b['v128.load'](p, at))], i8: [(p, at) => b['f32.convert_i32_s'](b['i32.load8_s'](p, at)), (p, at) => un('convert_i32x4_s', low(low(b['v128.load_zero'](p, { ...at, shape: 'i32x4' }), 'i16x8', 'i8x16'), 'i32x4', 'i16x8'))] };
  const STORE = { f32: [(p, v, at) => b['f32.store'](p, v, at), (p, v, at) => b['v128.store'](p, v, at)], i32: [(p, v, at) => b['i32.store'](p, b['i32.trunc_sat_f32_s'](v), at), (p, v, at) => b['v128.store'](p, whole(v), at)], i8: [(p, v, at) => b['i32.store8'](p, b['i32.trunc_sat_f32_s'](v), at), (p, v, at) => { const w = whole(v), h = vec('narrow_i32x4_s', w, w, 'i16x8'); b['v128.store_lane'](p, vec('narrow_i16x8_s', h, h, 'i8x16'), { ...at, shape: 'i32x4', lane: 0 }); }] };
  const lane = { f32: (p, v, at, k) => b['v128.load_lane'](p, v, { ...at, shape: 'f32x4', lane: k }), i32: (p, v, at, k) => b['v128.replace_lane'](v, LOAD.i32[0](p, at), { shape: 'f32x4', lane: k }), i8: (p, v, at, k) => b['v128.replace_lane'](v, LOAD.i8[0](p, at), { shape: 'f32x4', lane: k }) };
  return { width: (buf) => WIDTH[typeOf(buf)], load: (buf, p, at, wide) => LOAD[typeOf(buf)][wide ? 1 : 0](p, at), store: (buf, p, v, at, wide) => STORE[typeOf(buf)][wide ? 1 : 0](p, v, at), first: (buf, p, at) => (typeOf(buf) === 'f32' ? b['v128.load_zero'](p, { ...at, shape: 'f32x4' }) : b['v128.splat'](LOAD[typeOf(buf)][0](p, at), { shape: 'f32x4' })), lane: (buf, p, v, at, k) => lane[typeOf(buf)](p, v, at, k) };
}
function body(t, kernel, base, types = {}, sizes = {}) {
  const { b, c, i, add, mul, num, splat, vec, un, loop } = t, El = elements(t, types);
  const index = (x, env) => { let r = null; for (const [v, k] of Object.entries(x.t)) { const q = L.ATOMS.get(v), one = q ? (q.op === 'div' ? b['i32.shr_s'](index(q.x, env), i(Math.log2(q.n))) : b['i32.and'](index(q.x, env), i(q.n - 1))) : env.get(v); if (q && q.n & (q.n - 1)) throw new Error('division by a power of two only'); const m = k < 0 ? b['i32.sub'](i(0), mul(one, -k)) : mul(one, k); r = r ? add(r, m) : m; } return r ? (x.k ? add(r, i(x.k)) : r) : i(x.k); };
  const place = (a, env) => { const F = El.width(a.buf), align = Math.log2(F); return a.ptr ? [env.get(a.ptr), { offset: a.off * F, align }] : L.isConst(a.at) ? [base[a.buf], { offset: a.at.k * F, align }] : [add(base[a.buf], mul(index(a.at, env), F)), { offset: 0, align }]; };
  const value = (e, env) => {
    const wide = e.w === LANES; if (e.op === 'num') return wide ? splat(num(e.v)) : num(e.v); if (e.op === 'local') return env.get(e.name); if (e.op === 'load') { const [p, at] = place(e, env); return El.load(e.buf, p, at, wide); } if (e.op === 'splat') return splat(value(e.a, env));
    if (e.op === 'gather') return e.places.slice(1).reduce((v, q, k) => { const [p, at] = place(q, env); return El.lane(e.buf, p, v, at, k + 1); }, ((q) => { const [p, at] = place(q, env); return El.first(e.buf, p, at); })(e.places[0]));
    const op = e.op === 'round' ? 'nearest' : e.op, xs = N.kids(e).map((k) => value(k, env)), v4 = xs[0].type === 'v128' || isV(e); if (v4) return e.op === 'exp' ? expv(t, xs[0]) : xs[1] ? vec(op, ...xs) : un(op, xs[0]); if (e.op === 'exp') return b['v128.extract_lane'](expv(t, splat(xs[0])), { shape: 'f32x4', lane: 0 }); return b[`f32.${op}`](...xs);
  };
  const isV = (e) => e.w === LANES || N.kids(e).some(isV), assigned = (ss, out = new Set()) => { for (const s of ss) if (s.s === 'acc') out.add(s.name); else if (s.body) assigned(s.body, out); return out; }, typeOf = new Map();
  function run(ss, env) {
    for (const s of ss) {
      if (s.s === 'let') { env.set(s.name, value(s.value, env)); typeOf.set(s.name, isV(s.value) || s.w === LANES ? 'v128' : 'f32'); } else if (s.s === 'store') { const [p, at] = place(s, env), v = value(s.value, env); El.store(s.buf, p, v, at, s.w === LANES); } else if (s.s === 'acc') { const v = value(s.value, env), old = env.get(s.name); env.set(s.name, typeOf.get(s.name) === 'v128' ? vec('add', old, v) : b['f32.add'](old, v)); }
      else if (s.s === 'if') { const names = [...assigned(s.body)].filter((n) => env.has(n)), out = c.label('end', names.map((n) => typeOf.get(n))); for (const q of s.all) c.branchOut(b['i32.lt_s'](index(q, env), i(0)), out, ...names.map((n) => env.get(n))); const e2 = new Map(env); run(s.body, e2); c.goto(out, ...names.map((n) => e2.get(n))); c.bind(out).forEach((v, k) => env.set(names[k], v)); }
      else {
        const pick = (xs, op) => xs.map((x) => index(x, env)).reduce((x, y) => b.select(x, y, b[`i32.${op}`](x, y))), lo = pick(s.lo, 'gt_s'), hi = pick(s.hi, 'lt_s'), sure = s.lo.length === 1 && s.hi.length === 1 && (() => { const d = L.plus(s.hi[0], s.lo[0], -1); return L.isConst(d) && d.k > 0; })();
        const names = [...assigned(s.body)].filter((n) => env.has(n)), ptrs = s.ptrs || [], start = ptrs.map((p) => { const F = El.width(p.buf), from = p.from ? env.get(p.from) : (() => { const k = p.base.k, r = L.isConst(p.base) ? null : mul(index(L.lin(0, p.base.t), env), F); return r ? add(add(base[p.buf], r), i(k * F)) : k ? add(base[p.buf], i(k * F)) : base[p.buf]; })(); return !p.start || (s.lo.length === 1 && L.isConst(s.lo[0]) && !s.lo[0].k) ? from : add(from, mul(lo, p.start * F)); });
        const out = loop(lo, hi, s.step, [...names.map((n) => ({ v: env.get(n), type: typeOf.get(n) })), ...start.map((v) => ({ v, type: 'i32' }))], (v, cur) => { const e2 = new Map(env); e2.set(s.v, v); names.forEach((n, k) => e2.set(n, cur[k])); ptrs.forEach((p, k) => e2.set(p.name, cur[names.length + k])); run(s.body, e2); return [...names.map((n) => e2.get(n)), ...ptrs.map((p, k) => (p.by ? add(e2.get(p.name), i(p.by * El.width(p.buf))) : cur[names.length + k]))]; }, sure); names.forEach((n, k) => env.set(n, out[k]));
      }
    }
  }
  run(kernel.body, new Map(Object.entries(sizes)));
}
// sizes: names of numbers that come after the buffers, for loops that end at a size known only at run time (Chapter 17)
const wasm = (kernel, name = 'kernel', types = {}, sizes = []) => { const k = kernel.pointers ? kernel : pointers(kernel), bufs = buffers(k); return module_(name, [...bufs, ...sizes], (t, ...args) => body(t, k, Object.fromEntries(bufs.map((n, j) => [n, args[j]])), types, Object.fromEntries(sizes.map((n, j) => [n, args[bufs.length + j]])))); };
const instantiate = (bytes, memory, name = 'kernel') => new WebAssembly.Instance(new WebAssembly.Module(bytes), { env: { memory } }).exports[name];
module.exports = { wasm, instantiate, module: module_, tools, body, expv, WIDTH };
