// lib/engine7.js: an engine from merged kernels. choose(kernel) returns a schedule, or a recipe: several small kernels that
// together do the work of one, with buffers between them and constants that are prepared when the engine is built.
//   { parts: [{ text, args: ['t','a'], schedule }], temps: { t: shape }, consts: { w: { shape, data } } }
const { fuse, POLICY, canonical, kernelsOf, fuseAll } = require('book:lib/fuse'), { nest } = require('book:lib/loops'), N = require('book:lib/notation'), P = require('book:lib/printers'), E = require('book:lib/emit'), { KernelCache, keyOf, memoryFor } = require('book:lib/engine6'), { size } = require('book:lib/tensor');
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
const up = (n) => Math.ceil(n / 64) * 64;
// one step, first without a memory: what it runs and which buffers it needs. spot(n) finds room for n numbers
function prepare(c, chosen, named, spot, fill) {
  const recipe = chosen && typeof chosen === 'object' ? chosen : { parts: [{ d: c.d, text: c.text, schedule: chosen, args: null }] }, shapes = { ...c.shapes };
  for (const [n, s] of Object.entries(recipe.temps ?? {})) { named[n] = spot(size(s)); shapes[n] = s; } for (const [n, w] of Object.entries(recipe.consts ?? {})) { named[n] = spot(w.data.length); shapes[n] = w.shape; fill.push([named[n], w.data]); } return { c, recipe, shapes, named };
}
// then with it: the kernels are made, or taken from the cache, and tied to the positions of their buffers
function link(s, memory, cache) {
  s.calls = s.recipe.parts.map((part) => {
    if (part.wasm) { const bytes = cache.get(part.key, part.wasm), f = E.instantiate(bytes, memory), a = part.args.map((n) => (typeof n === 'number' ? n : s.named[n])); return { run: () => f(...a), text: part.text ?? part.key, schedule: part.schedule ?? 'by hand', bytes: bytes.length }; }
    const d = part.d ?? N.parse(part.text), text = part.text ?? N.print(d), bufs = [...new Set([d.out, ...allNames(d)])].filter((n) => !part.literals?.[n]), shapes = Object.fromEntries(bufs.map((n) => [n, part.shapes?.[n] ?? s.shapes[n]])), made = cache.get(keyOf(text, { ...shapes, ...part.literals }, part.schedule, 'wasm'), () => { const t = nest(d, shapes, part.schedule, { literals: part.literals }); return { bytes: E.wasm(t), order: P.buffers(t) }; });
    const f = E.instantiate(made.bytes, memory), a = made.order.map((n) => s.named[n]), [p, q, r, z] = a; return { run: a.length === 2 ? () => f(p, q) : a.length === 3 ? () => f(p, q, r) : a.length === 4 ? () => f(p, q, r, z) : () => f(...a), text, schedule: part.schedule, bytes: made.bytes.length };
  });
  s.run = s.calls.length === 1 ? s.calls[0].run : () => { for (const c of s.calls) c.run(); }; return s;
}
function build(fn, { policy = 'once', choose = byHand, cache = new KernelCache(), kernels = null } = {}) {
  const base = kernels ?? (policy === 'all' ? fuseAll(kernelsOf(fn)) : fuse(kernelsOf(fn), POLICY[policy])), place = new Map(); let at = 64; const spot = (n) => { const p = at; at += up(4 * n); return p; }; const fill = [], param = fn.params[0]; place.set(param, spot(size(base.types.get(param))));
  // positions first, then the memory, then the kernels that use both
  const steps = base.map((k) => { const c = canonical(k), named = { y: null }; for (const [n, v] of Object.entries(c.ins)) { if (!place.has(v)) { if (!v.is('weight')) throw new Error(`${v.ref} is read before it is computed`); place.set(v, spot(v.value.data.length)); fill.push([place.get(v), v.value.data]); } named[n] = place.get(v); } place.set(k.out, spot(size(c.shapes.y))); named.y = place.get(k.out); return prepare(c, choose(c), named, spot, fill); });
  const memory = memoryFor(at), F = new Float32Array(memory.buffer); for (const [p, data] of fill) F.set(data, p / 4); for (const s of steps) link(s, memory, cache); const list = steps.map((s) => s.run);
  const x = new Float32Array(memory.buffer, place.get(param), size(base.types.get(param))), y = new Float32Array(memory.buffer, place.get(base.result), size(base.types.get(base.result)));
  const between = base.filter((k) => k.out !== base.result).reduce((n, k) => n + 4 * size(k.table[k.d.out]), 0);
  return Object.assign((data) => { x.set(data); for (let i = 0; i < list.length; i++) list[i](); return y; }, { steps, kernels: base, cache, memory, bytes: at, between, place });
}
const allNames = (d) => [...(d.sum ? N.reads(d.sum.x) : []), ...N.reads(d.value)].map((e) => e.buf);
module.exports = { build, byHand, prepare, link };
