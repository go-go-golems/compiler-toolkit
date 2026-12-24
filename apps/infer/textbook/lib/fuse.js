// lib/fuse.js: merge kernels. A kernel here is { d, out, ins, of }: a description whose reads name IR values, the value it
// computes, the values it reads, and the operations it does the work of.
const N = require('book:lib/notation'), L = require('book:lib/lin'), { verify, resultOf } = require('book:lib/ir4'), { size } = require('book:lib/tensor'), { extents } = require('book:lib/loops');
const key = (v) => `v${v.id ?? v.ref.replace(/\W/g, '')}`;
const allReads = (d) => [...(d.sum ? N.reads(d.sum.x) : []), ...N.reads(d.value)];
const mapReads = (d, f) => ({ ...d, sum: d.sum && { ...d.sum, x: N.map(d.sum.x, (e) => (e.op === 'read' ? f(e, true) : null)) }, value: N.map(d.value, (e) => (e.op === 'read' ? f(e, false) : null)) });
const rename = (d, to) => { const sub = Object.fromEntries(Object.entries(to).map(([a, b]) => [a, L.name(b)])); return { ...mapReads(d, (e) => ({ ...e, index: e.index.map((x) => L.subst(x, sub)) })), vars: d.vars.map((v) => to[v] ?? v) }; };
// one kernel per operation; a reshape is not a kernel, its value stands for that of its argument
function kernelsOf(fn) {
  const types = verify(fn); if (fn.dims) for (const [v, s] of types) if (!s.dims) Object.defineProperty(s, 'dims', { value: fn.dims.get(v), configurable: true }); // names of dimensions, Chapter 17
  const same = new Map(), root = (v) => (same.has(v) ? root(same.get(v)) : v), out = [], names = new Map(), id = (v) => { if (!names.has(v)) names.set(v, `v${names.size}`); return names.get(v); };
  const view = new Map(); for (const v of fn.values()) { if (v.is('ret') || v.is('weight') || fn.params.includes(v)) continue; if (v.is('reshape')) { same.set(v, v.arg(0)); view.set(v, types.get(v)); continue; }
    const ins = v.args.map(root), shapes = v.args.map((a) => types.get(a)), text = N.describe(v.kind, shapes, types.get(v), v.attrs); if (!text) throw new Error(`no loops for ${v.kind}`); const raw = N.parse(text), of = (b) => (b === 'x' ? 0 : 'abe'.indexOf(b));
    // an argument that went through a reshape is read with the shape of the reshape; the buffer is the same
    const tag = (i) => (v.arg(i) === ins[i] ? id(ins[i]) : `${id(ins[i])}_${types.get(v.arg(i)).join('x')}`), d = { ...mapReads(raw, (e) => ({ ...e, buf: tag(of(e.buf)) })), out: id(v) }; const table = { [id(v)]: types.get(v) }, value = { [id(v)]: v }; v.args.forEach((a, i) => { table[tag(i)] = types.get(a); value[tag(i)] = ins[i]; });
    out.push({ d, out: v, table, value, of: [v], heavy: v.is('conv') || v.is('matmul') ? v : null });
  } return Object.assign(out, { result: root(resultOf(fn)), params: fn.params, types });
}
const readsOf = (k, v) => allReads(k.d).filter((e) => k.value[e.buf] === v), padded = (k, e) => { const n = extents(k.d, k.table), env = Object.fromEntries(Object.entries(n).map(([v, m]) => [v, [0, m - 1]])); return e.index.some((x, i) => { const [lo, hi] = L.range(x, env); return lo < 0 || hi >= k.table[e.buf][i]; }); };
const arithmetic = (e) => (e.op === 'read' || e.op === 'num' || e.op === 'sum' ? 0 : 1 + N.kids(e).reduce((s, k) => s + arithmetic(k), 0)), COST = { exp: 14, div: 4 }, work = (e) => (['read', 'num', 'sum'].includes(e.op) ? 0 : (COST[e.op] ?? 1) + N.kids(e).reduce((s, k) => s + work(k), 0));
//#region inline
// c, with every read of p's result replaced by p's formula
const inline = (p, c) => mapReads(c.d, (e) =>
  (c.value[e.buf] === p.out
    ? at(p.d, p.d.vars, lined(p, c, e)) : e));
//#endregion
//#region merge
function merge(p, c) {
  const reads = readsOf(c, p.out);
  if (reads.some((e) => padded(c, e) || !lined(p, c, e))) return null;
  if (p.d.sum) {
    // p's sum becomes the sum of the whole: c may not have one,
    // and must read exactly the element that it computes
    const same = reads.length === 1 && !c.d.sum
      && reads[0].buf === p.d.out
      && reads[0].index.every((x, i) => L.text(x) === c.d.vars[i]
        || c.table[c.d.out][i] === 1);
    if (!same) return null;
    c = { ...c, d: rename(c.d, to(c.d.vars, p.d.vars)) };
  }
  const d = inline(p, c);
  return { d: ranged({ ...d, sum: p.d.sum ?? d.sum }, p, c), out: c.out,
    table: { ...p.table, ...c.table }, value: { ...p.value, ...c.value },
    of: [...p.of, ...c.of], heavy: p.heavy ?? c.heavy };
}
//#endregion
// after a reshape the same buffer has another shape. If only dimensions of size 1 differ, the indices can be matched
function lined(p, c, e) { const from = c.table[e.buf], want = p.table[p.d.out]; if (e.buf === p.d.out) return e.index; const rest = e.index.filter((_, i) => from[i] !== 1), dims = from.filter((n) => n !== 1), need = want.filter((n) => n !== 1); if (dims.join() !== need.join()) return null; return want.map((n) => (n === 1 ? L.num(0) : rest.shift())); }
// a sum whose range no array tells any more says it itself: sum(k:64)
function ranged(d, p, c) { if (!d.sum || p.d.sum) return d; const n = extents(c.d, c.table), seen = new Set(allReads(d).flatMap((e) => e.index.filter((x) => x.k === 0 && Object.keys(x.t).length === 1 && Object.values(x.t)[0] === 1).flatMap((x) => Object.keys(x.t)))), range = { ...d.sum.range }; for (const v of d.sum.over) if (!seen.has(v)) range[v] = n[v]; return { ...d, sum: { ...d.sum, range } }; }
const to = (from, names) => Object.fromEntries(from.map((v, i) => [v, names[i]]));
function at(d, names, index) { const sub = Object.fromEntries(names.map((v, i) => [v, index[i]])); return N.map(d.value, (e) => (e.op === 'read' ? { ...e, index: e.index.map((x) => L.subst(x, sub)) } : null)); }
// how many times would each element of p be computed, if it were part of c?
const repeats = (p, c) => { const n = extents(c.d, c.table), used = new Set(readsOf(c, p.out).some((e) => c.d.sum && N.reads(c.d.sum.x).includes(e)) ? Object.keys(n) : c.d.vars); let m = 1; for (const v of used) m *= n[v]; return m * readsOf(c, p.out).length / size(p.table[p.d.out]); };
//#region fuse
const POLICY = {
  none: () => false,
  // only operations that follow a sum, or each other
  chains: (p, c, users) => users === 1 && !p.d.sum && !c.d.sum,
  // the rule of this chapter: nothing is computed more than once
  once: (p, c, users) => users === 1
    && (repeats(p, c) <= 1 || arithmetic(p.d.value) === 0),
};
function fuse(kernels, wanted = POLICY.once, join = merge) {
  let list = [...kernels];
  const { result } = kernels;
  const usersOf = (p) => list.filter((c) => readsOf(c, p.out).length);
  const round = (from) => {
    for (const p of [...list]) {
      if (!list.includes(p) || !from(p)) continue;
      for (let k = p; ;) {              // k grows as long as it can
        const users = usersOf(k), c = users[0];
        const n = users.length + (k.out === result ? 1 : 0);
        const big = c && wanted(k, c, n) && join(k, c);
        if (!big || n > 1) break;
        list = list.filter((q) => q !== k).map((q) =>
          (q === c ? big : q));
        k = big;
      }
    }
  };
  round((p) => p.d.sum);      // first what follows a sum,
  round((p) => !p.d.sum);     // then the rest
  return Object.assign(list, { result, params: kernels.params,
    types: kernels.types });
}
//#endregion
// everything, with copies: each user gets its own copy of a producer without a sum
function fuseAll(kernels) { let list = [...fuse(kernels)]; const { result } = kernels; for (let changed = true; changed;) { changed = false; for (const p of [...list].reverse()) { if (p.d.sum || p.out === result) continue; const users = list.filter((c) => readsOf(c, p.out).length); const merged = users.map((c) => mergeAnywhere(p, c)); if (!users.length || merged.some((m) => !m)) continue; list = list.filter((q) => q !== p).map((q) => (users.includes(q) ? merged[users.indexOf(q)] : q)); changed = true; break; } } return Object.assign(list, { result, params: kernels.params, types: kernels.types }); }
// into a padded read as well: the condition stays with the reads that have the same index
function mergeAnywhere(p, c) { if (p.d.sum || !readsOf(c, p.out).some((e) => padded(c, e))) return merge(p, c); const outside = (e) => { const n = extents(c.d, c.table), env = Object.fromEntries(Object.entries(n).map(([v, m]) => [v, [0, m - 1]])); return e.index.map((x, i) => { const [lo, hi] = L.range(x, env); return lo < 0 || hi >= c.table[e.buf][i]; }); }; if (readsOf(c, p.out).some((e) => e.buf !== p.d.out && !lined(p, c, e)) || !N.reads(p.d.value).some((r) => r.index.length === p.d.vars.length && readsOf(c, p.out).every((e) => { const o = outside(e), at2 = e.buf === p.d.out ? null : c.table[e.buf].map((m, i) => (m === 1 ? null : i)).filter((i) => i !== null), pi = p.table[p.d.out].map((m, i) => (m === 1 ? null : i)).filter((i) => i !== null); return o.every((bad, i) => !bad || (() => { const j = at2 ? pi[at2.indexOf(i)] : i; return j !== undefined && L.text(r.index[j]) === p.d.vars[j]; })()); })) || readsOf(c, p.out).some((e) => !lined(p, c, e))) return null; const d = mapReads(c.d, (e) => (c.value[e.buf] !== p.out ? e : at(p.d, p.d.vars, lined(p, c, e)))); return { d: ranged(d, p, c), out: c.out, table: { ...p.table, ...c.table }, value: { ...p.value, ...c.value }, of: [...p.of, ...c.of], heavy: c.heavy }; }
// the text of a kernel with its buffers called y, a, b, e, f, … (not c, d and the other letters that are used for indices), and the shapes and values behind those names
function canonical(k) { const names = new Map(), call = (b) => { if (!names.has(b)) names.set(b, b === k.d.out ? 'y' : 'abefghlmorstuvwxzABCDEFGH'[names.size - 1]); return names.get(b); }; call(k.d.out); const d = { ...mapReads(k.d, (e) => ({ ...e, buf: call(e.buf) })), out: 'y' }, shapes = {}, ins = {}; for (const [b, n] of names) { shapes[n] = k.table[b]; if (n !== 'y') ins[n] = k.value[b]; } return { d, text: N.print(d), shapes, ins, out: k.out, of: k.of, heavy: k.heavy }; }
//#region cost
// microseconds on a machine with this profile: launch in µs, peak in
// GFLOP/s, bandwidth in GB/s
function cost(k, profile) {
  const n = extents(k.d, k.table), all = Object.values(n);
  const results = size(k.table[k.d.out]);
  const terms = all.reduce((a, b) => a * b, 1);
  const flop = results * work(k.d.value)
    + (k.d.sum ? terms * (work(k.d.sum.x) + 1) : 0);
  const bufs = new Set(allReads(k.d).map((e) => k.value[e.buf]));
  let numbers = results;
  for (const v of bufs) numbers += elements(k, v);
  return profile.launch + flop / (profile.peak * 1e3)
    + 4 * numbers / (profile.bandwidth * 1e3);
}
//#endregion
//#region cheaper
// merge if the model says that one kernel is faster than two
const cheaper = (profile) => (p, c, users) => {
  const big = users === 1 && mergeAnywhere(p, c);
  return Boolean(big)
    && cost(big, profile) < cost(p, profile) + cost(c, profile);
};
//#endregion
const byModel = (kernels, profile) => fuse(kernels, cheaper(profile), mergeAnywhere), total = (kernels, profile) => kernels.reduce((t, k) => t + cost(k, profile), 0);
const elements = (k, v) => size(k.table[Object.keys(k.value).find((b) => k.value[b] === v)]);
module.exports = { byModel, cheaper, total, mergeAnywhere, kernelsOf, merge, fuse, fuseAll, POLICY, canonical, cost, repeats, readsOf, arithmetic, work, allReads, mapReads, rename, padded };
