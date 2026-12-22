// lib/engine7.js: an engine from merged kernels. choose(kernel) returns a schedule, or a recipe: several small kernels that
// together do the work of one, with buffers between them and constants that are prepared when the engine is built.
//   { parts: [{ text, args: ['t','a'], schedule }], temps: { t: shape }, consts: { w: { shape, data } } }
const { fuse, POLICY, canonical, kernelsOf, fuseAll } = require('book:lib/fuse'), { nest } = require('book:lib/loops'), N = require('book:lib/notation'), P = require('book:lib/printers'), E = require('book:lib/emit'), { KernelCache, keyOf, memoryFor } = require('book:lib/engine6'), { size } = require('book:lib/tensor'), I = require('book:lib/ir4');
// whole numbers with up to 8 bits take a byte
const elementOf = (v) => { const t = I.elementOf(v); return /^i[2-7]$/.test(t) ? 'i8' : t; };
//#region schedule
// the rules of Chapter 6, by the form of the description
function byHand(k) {
  const { d } = k, last = d.vars.at(-1), row = d.vars.at(-2);
  if (k.heavy?.is('conv')) return 'n d p qq:16 c i j q:vector';
  if (k.heavy) return [...d.vars.slice(0, -2), `${row}${row}:2`,
    `${last}${last}:16`, 'k', `${row}:unroll`, `${last}:vector`].join(' ');
  if (d.sum) return null;
  return [...d.vars.slice(0, -1), `${last}${last}:8`, `${last}:vector`]
    .join(' ');
}
//#endregion
const up = (n) => Math.ceil(n / 64) * 64, ARRAY = { f32: Float32Array, i32: Int32Array, i16: Int16Array, i8: Int8Array }, typeOfData = (a) => Object.keys(ARRAY).find((t) => a instanceof ARRAY[t]);
// one step, first without a memory: what it runs and which buffers it needs. spot(n, type) finds room for n numbers. types: the
// elements of the buffers that are not f32
function prepare(c, chosen, named, spot, fill, types = {}) {
  const recipe = chosen && typeof chosen === 'object' ? chosen : { parts: [{ d: c.d, text: c.text, schedule: chosen, args: null }] }, shapes = { ...c.shapes };
  for (const [n, s] of Object.entries(recipe.temps ?? {})) { const type = s.type ?? 'f32', shape = s.shape ?? s; named[n] = spot(size(shape), type, { kind: 'workspace', name: n }); shapes[n] = shape; if (type !== 'f32') types[n] = type; } for (const [n, w] of Object.entries(recipe.consts ?? {})) { const type = typeOfData(w.data); named[n] = spot(w.data.length, type, { kind: 'weight', name: n, kernel: c, recipe }); shapes[n] = w.shape; fill.push([named[n], w.data]); if (type !== 'f32') types[n] = type; } return { c, recipe, shapes, named, types };
}
// what each part of it calls: the code of the kernel, from the cache or made now, and its arguments. An argument is { at }, the place of
// a buffer as spot returned it, or a plain number
const callsOf = (s, cache) => s.recipe.parts.map((part) => {
  if (part.wasm) return { bytes: cache.get(part.key, part.wasm), args: part.args.map((n) => (typeof n === 'number' ? n : { at: s.named[n] })), text: part.text ?? part.key, schedule: part.schedule ?? 'by hand' };
  const d = part.d ?? N.parse(part.text), text = part.text ?? N.print(d), bufs = [...new Set([d.out, ...allNames(d)])].filter((n) => !part.literals?.[n]), shapes = Object.fromEntries(bufs.map((n) => [n, part.shapes?.[n] ?? s.shapes[n]])), types = Object.fromEntries(bufs.filter((n) => s.types[n]).map((n) => [n, s.types[n]])), made = cache.get(keyOf(text, { ...shapes, ...part.literals, ...types }, part.schedule, 'wasm'), () => { const t = nest(d, shapes, part.schedule, { literals: part.literals }); return { bytes: E.wasm(t, 'kernel', types), order: P.buffers(t), once: t.once, extents: t.extents }; });
  return { bytes: made.bytes, args: made.order.map((n) => (part.literals?.[n] ? 0 : { at: s.named[n] })), text, schedule: part.schedule, d, order: made.order, once: made.once, extents: made.extents };
});
// then with a memory: tie the kernels to the positions of their buffers
const bind = (f, a) => { const [p, q, r, z] = a; return a.length === 2 ? () => f(p, q) : a.length === 3 ? () => f(p, q, r) : a.length === 4 ? () => f(p, q, r, z) : () => f(...a); };
function link(s, memory, cache) {
  s.calls = callsOf(s, cache).map((c) => ({ run: bind(E.instantiate(c.bytes, memory), c.args.map((a) => a.at ?? a)), text: c.text, schedule: c.schedule, bytes: c.bytes.length }));
  s.run = s.calls.length === 1 ? s.calls[0].run : () => { for (const c of s.calls) c.run(); }; return s;
}
function build(fn, { policy = 'once', choose = byHand, cache = new KernelCache(), kernels = null } = {}) {
  const base = kernels ?? (policy === 'all' ? fuseAll(kernelsOf(fn)) : fuse(kernelsOf(fn), POLICY[policy])), place = new Map(); let at = 64; const spot = (n, type = 'f32') => { const p = at; at += up(E.WIDTH[type] * n); return p; }; const fill = [], param = fn.params[0]; for (const p of fn.params) place.set(p, spot(size(base.types.get(p))));
  // positions first, then the memory, then the kernels that use both
  const steps = base.map((k) => { const c = canonical(k), named = { y: null }, types = {}, typed = (n, v) => { const t = elementOf(v); if (t !== 'f32') types[n] = t; return t; }; c.types = types; for (const [n, v] of Object.entries(c.ins)) { if (!place.has(v)) { if (!v.is('weight')) throw new Error(`${v.ref} is read before it is computed`); place.set(v, spot(v.value.data.length, elementOf(v))); fill.push([place.get(v), v.value.data]); } named[n] = place.get(v); typed(n, v); } place.set(k.out, spot(size(c.shapes.y), typed('y', k.out))); named.y = place.get(k.out); return prepare(c, choose(c), named, spot, fill, types); });
  const memory = memoryFor(at); for (const [p, data] of fill) new (ARRAY[typeOfData(data)])(memory.buffer, p, data.length).set(data); for (const s of steps) link(s, memory, cache); const list = steps.map((s) => s.run);
  const x = new Float32Array(memory.buffer, place.get(param), size(base.types.get(param))), y = new Float32Array(memory.buffer, place.get(base.result), size(base.types.get(base.result)));
  const between = base.filter((k) => k.out !== base.result).reduce((n, k) => n + E.WIDTH[elementOf(k.out)] * size(k.table[k.d.out]), 0);
  return Object.assign((data) => { x.set(data); for (let i = 0; i < list.length; i++) list[i](); return y; }, { steps, kernels: base, cache, memory, bytes: at, between, place });
}
const allNames = (d) => [...(d.sum ? N.reads(d.sum.x) : []), ...N.reads(d.value)].map((e) => e.buf);
// the buffers of a kernel (as canonical() returns it) that are not f32
const typesOf = (c) => Object.fromEntries([...Object.entries(c.ins), ['y', c.out]].map(([n, v]) => [n, elementOf(v)]).filter(([, t]) => t !== 'f32'));
module.exports = { build, byHand, prepare, link, callsOf, bind, ARRAY, typesOf, elementOf };
