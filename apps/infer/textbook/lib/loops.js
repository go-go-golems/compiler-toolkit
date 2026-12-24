// lib/loops.js: from a description in index notation and a schedule to loops.
//   nest('y[i,j] = sum(k) a[i,k] * b[k,j]', { y: [4, 32], a: [4, 64], b: [64, 32] }, 'i jj:8 k j:vector')
// A tree of loops is a list of statements:
//   { s: 'for', v, lo: [..], hi: [..], step, body }   from the largest of lo up to, not including, the smallest of hi
//   { s: 'store', buf, at, value }  { s: 'let', name, value }  { s: 'acc', name, value }  { s: 'if', all: [..], body }
// Indices are the sums of lib/lin.js. Values are { op, a, b } over loads, numbers and locals; w: 4 marks four at once.
const L = require('book:lib/lin'), N = require('book:lib/notation'), { lin, plus, times, num, name, isConst, vars, range, subst } = L;
const LANES = 4;
//#region flat
// position of an element in memory: rows one after the other
function flat(index, shape) {
  let at = num(0);
  index.forEach((x, d) => { at = plus(times(at, shape[d]), x); });
  return at;
}
//#endregion
// how many values each variable has: from the result, and from indices that are a single variable
function extents(d, shapes) {
  const n = {}; d.vars.forEach((v, i) => { n[v] = shapes[d.out][i]; }); for (const e of [...N.reads(d.value), ...(d.sum ? N.reads(d.sum.x) : [])]) { const s = shapes[e.buf]; if (!s) throw new Error(`no shape for ${e.buf}`); if (s.length !== e.index.length) throw new Error(`${e.buf} has ${s.length} dimensions, not ${e.index.length}`); e.index.forEach((x, i) => { const t = Object.entries(x.t); if (t.length === 1 && t[0][1] === 1 && x.k === 0 && !L.ATOMS.has(t[0][0])) { const v = t[0][0]; if (n[v] === undefined) n[v] = s[i]; } }); }
  for (const [v, k] of Object.entries(d.sum?.range ?? {})) n[v] = k;
  for (const v of d.sum?.over ?? []) if (n[v] === undefined) throw new Error(`how far does ${v} run?`); return n;
}
// the words of a schedule: 'jj:8' tiles j, 'j:vector' and 'i:unroll' mark the innermost loops, ':thread' the outermost
function words(schedule, d) {
  const all = [...d.vars, ...(d.sum?.over ?? [])], items = schedule.trim().split(/\s+/).filter(Boolean).map((w) => { const [v, p] = w.split(':'), base = all.includes(v) ? v : all.find((q) => q + q === v); if (!base) throw new Error(`"${v}" is no loop of this kernel`); if (base !== v && !(+p > 0)) throw new Error(`"${v}" needs a size, as in ${v}:8`); return base === v ? { v, of: v, mark: p } : { v, of: base, tile: +p }; });
  for (const v of all) { const k = items.filter((q) => q.v === v).length; if (k !== 1) throw new Error(k ? `${v} appears twice` : `the schedule has no loop for ${v}`); }
  items.forEach((q, i) => { if (q.tile) { const at = items.findIndex((r) => r.v === q.of); if (at < i) throw new Error(`${q.v} has to come before ${q.of}`); } if (q.mark && !['vector', 'unroll', 'thread'].includes(q.mark)) throw new Error(`"${q.mark}" is no mark; use vector, unroll or thread`); }); return items;
}
const plain = (d) => [...d.vars, ...(d.sum?.over ?? [])].join(' ');
// literals: small constant arrays { shape, data } whose numbers are written into the code; terms with a factor 0 disappear
function nest(source, shapes, schedule = null, { literals = {} } = {}) {
  shapes = { ...shapes, ...Object.fromEntries(Object.entries(literals).map(([n, l]) => [n, l.shape])) };
  const d = typeof source === 'string' ? N.parse(source) : source, n = extents(d, shapes), items = words(schedule || plain(d), d), over = d.sum?.over ?? [], isSum = (q) => over.includes(q.of);
  // conditions x >= 0 that indices must meet and that the extents do not guarantee
  const guards = [], env0 = Object.fromEntries(Object.entries(n).map(([v, k]) => [v, [0, k - 1]])); for (const e of d.sum ? N.reads(d.sum.x) : N.reads(d.value)) e.index.forEach((x, i) => { const size = shapes[e.buf][i], [lo, hi] = range(x, env0); if (lo < 0) guards.push(x); if (hi >= size) guards.push(plus(num(size - 1), x, -1)); }); if (d.sum) for (const e of N.reads(d.value)) e.index.forEach((x, i) => { const [lo, hi] = range(x, env0); if (lo < 0 || hi >= shapes[e.buf][i]) throw new Error(`${e.buf} is read outside its shape`); }); const uniq = [...new Map(guards.map((g) => [L.text(g), g])).values()];
  // can a result have no terms at all, because all of them lie outside? Then every result is set to 0 first
  const none = uniq.some((g) => { let m = g.k; for (const [v, c] of Object.entries(g.t)) { const [p, q] = env0[v] ?? [-1e9, 1e9]; m += over.includes(v) ? Math.max(c * p, c * q) : Math.min(c * p, c * q); } return m < 0; });
  const fixed = (q) => q.mark === 'vector' || q.mark === 'unroll', firstSum = items.findIndex(isSum), lastOut = items.reduce((m, q, i) => (!isSum(q) && !fixed(q) ? i : m), -1), whole = firstSum < 0 || (firstSum > lastOut && !none), regs = d.sum ? (whole ? firstSum : items.findIndex((q, i) => i > lastOut && isSum(q))) : -1;
  const outAt = (sub, env) => subst(flat(d.vars.map(name), shapes[d.out]), sub, env), fixedVars = new Set(items.filter(fixed).map((q) => q.of)), local = new Map(); let count = 0;
  const value = (e, sub, env, lane) => N.map(e, (x) => {
    if (x.op === 'sum') return { op: 'local', name: '$sum' }; if (x.op === 'num') return lane ? { op: 'num', v: x.v, w: LANES } : null; if (x.op !== 'read') return null;
    const at = flat(x.index, shapes[x.buf]); if (!lane) return { op: 'load', buf: x.buf, at: subst(at, sub, env) }; const c = vars(at).has(lane) ? at.t[lane] : 0, inAtom = Object.keys(at.t).some((k) => L.ATOMS.has(k) && vars(name(k)).has(lane)); if (!inAtom && !c) return { op: 'splat', w: LANES, a: { op: 'load', buf: x.buf, at: subst(at, sub, env) } }; if (!inAtom && c === 1) return { op: 'load', w: LANES, buf: x.buf, at: subst(at, sub, env) };
    // in a packed layout four neighbours of j may still be neighbours in memory; their positions tell
    const ats = Array.from({ length: LANES }, (_, q) => subst(at, { ...sub, [lane]: plus(sub[lane], num(q)) }, env)), apart = ats.map((p) => plus(p, ats[0], -1)); if (apart.every((p, q) => isConst(p) && p.k === q)) return { op: 'load', w: LANES, buf: x.buf, at: ats[0] }; return { op: 'gather', w: LANES, buf: x.buf, ats };
  });
  const folded = (e) => { const c = { ...e }; if (e.a) c.a = folded(e.a); if (e.b) c.b = folded(e.b); const { a, b } = c, is = (x, v) => x?.op === 'num' && x.v === v; if (e.op === 'load' && literals[e.buf]) { if (!isConst(e.at)) throw new Error(`${e.buf} is a literal; unroll the loops over its indices`); return { op: 'num', v: literals[e.buf].data[e.at.k] }; } if (e.op === 'splat' && a.op === 'num') return { ...a, w: LANES }; if (e.op === 'mul') { if (is(a, 0) || is(b, 0)) return { op: 'num', v: 0, w: a.w || b.w }; if (is(a, 1)) return b; if (is(b, 1)) return a; if (is(a, -1)) return { op: 'neg', a: b }; if (is(b, -1)) return { op: 'neg', a }; } if (e.op === 'add') { if (is(a, 0)) return b; if (is(b, 0)) return a; } return c; }, lit = Object.keys(literals).length ? folded : (e) => e;
  // one combination of the unrolled loops: what to do for it
  function leaf(sub, env, cons, lane, mode) {
    const at = outAt(sub, env), w = lane ? LANES : undefined; let stmt;
    if (mode.phase === 'zero') stmt = { s: 'store', buf: d.out, at, value: { op: 'num', v: 0, w }, w }; else if (mode.phase === 'post') stmt = { s: 'store', buf: d.out, at, w, value: put(value(d.value, sub, env, lane), { op: 'load', buf: d.out, at, w }) };
    else if (!d.sum) stmt = { s: 'store', buf: d.out, at, w, value: value(d.value, sub, env, lane) }; else { const x = lit(value(d.sum.x, sub, env, lane)); if (mode.accs) { const key = `${L.text(at)}|${w || 1}`; if (!mode.accs.has(key)) mode.accs.set(key, { name: `s${count++}`, at, w, post: whole ? value(d.value, sub, env, lane) : null }); if (x.op === 'num' && x.v === 0) return []; stmt = { s: 'acc', name: mode.accs.get(key).name, value: x, w }; } else stmt = { s: 'store', buf: d.out, at, w, value: { op: 'add', a: { op: 'load', buf: d.out, at, w }, b: x, w } }; }
    const open = cons.map((c) => subst(c, sub, env)).filter((c) => range(c, env)[0] < 0); if (open.some((c) => range(c, env)[1] < 0)) return []; if (open.length && lane) throw new Error('four at once would read outside; tile that loop'); return open.length ? [{ s: 'if', all: open, body: [stmt] }] : [stmt];
  }
  const put = (e, x) => N.map(e, (q) => (q.op === 'local' && q.name === '$sum' ? x : null));
  function go(k, list, env, sub, cons, lane, mode) {
    if (k === list.length) return leaf(sub, env, cons, lane, mode);
    if (mode.phase === 'main' && k === regs && !mode.accs) { const accs = new Map(), body = go(k, list, env, sub, cons, lane, { ...mode, accs }); return [...[...accs.values()].map((a) => ({ s: 'let', name: a.name, w: a.w, mutable: true, value: whole ? { op: 'num', v: 0, w: a.w } : { op: 'load', buf: d.out, at: a.at, w: a.w } })), ...body, ...[...accs.values()].map((a) => ({ s: 'store', buf: d.out, at: a.at, w: a.w, value: whole ? put(a.post, { op: 'local', name: a.name, w: a.w }) : { op: 'local', name: a.name, w: a.w } }))]; }
    const q = list[k], u = q.of, tiled = q.tile, bound = (v) => v === q.v || v in sub || list.slice(0, k).some((r) => r.v === v), mine = cons.map((c) => subst(c, sub, env)); if (mine.some((c) => range(c, env)[1] < 0)) return [];
    // bounds of u from the conditions that mention only it and loops outside
    const lo = [], hi = [], met = new Set(); for (const c0 of cons) { const c = subst(c0, sub, env); const a = c.t[u]; if (!a || [...vars(c)].some((v) => v !== u && !list.slice(0, k).some((r) => r.v === v))) continue; if (!tiled) met.add(c0); const rest = plus(c, lin(0, { [u]: a }), -1); if (a > 0) lo.push(a === 1 ? times(rest, -1) : L.divide('div', plus(times(rest, -1), num(a - 1)), a, env)); else hi.push(plus(a === -1 ? rest : L.divide('div', rest, -a, env), num(1))); }
    // a condition is settled when it always holds; the bounds of loops still to come are kept for them
    const keep = (c0, e) => { const c = subst(c0, sub, e), v = [...vars(c)]; return v.length === 1 ? v[0] !== u : range(c, e)[0] < 0; };
    const best = (xs, sign) => { const r = []; for (const x of xs) if (!r.some((y) => range(plus(y, x, -1), env)[sign > 0 ? 0 : 1] * sign >= 0)) { for (let i = r.length - 1; i >= 0; i--) if (range(plus(x, r[i], -1), env)[sign > 0 ? 0 : 1] * sign >= 0) r.splice(i, 1); r.push(x); } return r; }, los = best(lo, 1), his = best(hi, -1);
    cons = cons.filter((c) => !met.has(c));                    // the loop itself sees to these
    const constant = los.length === 1 && his.length === 1 && isConst(los[0]) && isConst(his[0]), trip = los.length === 1 && his.length === 1 ? plus(his[0], los[0], -1) : null;
    if (constant && his[0].k <= los[0].k) return [];
    // unrolled: one copy per value; vectors take four at a time
    if (fixed(q)) {
      if (!trip || !isConst(trip)) throw new Error(`${u} cannot be ${q.mark}ed here: the number of its steps is not fixed`); const out = [], wide = q.mark === 'vector' && !mode.scalar.has(u); if (q.mark === 'vector' && isSum(q)) throw new Error(`${u} is summed over; make a vector of an index of the result`);
      for (let e = 0; e < trip.k;) { const four = wide && e + LANES <= trip.k && mode.lanes !== 1, at = plus(los[0], num(e)); out.push(...go(k + 1, list, env, { ...sub, [u]: at }, cons, four ? u : lane, mode)); e += four ? LANES : 1; } return out;
    }
    const loop = (from, to, step, env2, sub2, cons2, mode2 = mode) => { const f = from.length === 1 && to.length === 1 && isConst(from[0]) && isConst(to[0]) ? [from[0].k, to[0].k] : null; if (f && f[1] <= f[0]) return []; if (f && f[1] - f[0] <= step) return go(k + 1, list, env2, { ...sub2, [q.v]: num(f[0]) }, cons2, lane, mode2); const aligned = q.tile && f && f[0] % step === 0 ? { $step: { ...env2.$step, [q.v]: step } } : {}, body = go(k + 1, list, { ...env2, ...aligned, [q.v]: f ? [f[0], f[0] + Math.floor((f[1] - 1 - f[0]) / step) * step] : env2[q.v] ?? env2[u] }, sub2, cons2, lane, mode2); return body.length ? [{ s: 'for', v: q.v, lo: from, hi: to, step, body, thread: q.mark === 'thread' }] : []; };
    if (!constant) return tiled ? tileOver(los, his, env, cons, mode) : loop(los, his, 1, env, sub, cons);
    // where do the conditions on unrolled loops inside change? cut there, so that each part knows its bounds
    const A = los[0].k, B = his[0].k, cuts = new Set([A, B]), involved = (c) => [...vars(c)].some((v) => fixedVars.has(v)) && c.t[u] && [...vars(c)].some((v) => v !== u && !bound(v)); let border = false;
    for (const c of mine.filter(involved)) { const a = c.t[u], [mn, mx] = range(plus(c, lin(0, { [u]: a }), -1), env), always = a > 0 ? Math.ceil(-mn / a) : Math.floor(mn / -a) + 1, never = a > 0 ? Math.ceil(-mx / a) : Math.floor(mx / -a) + 1, part = (v) => v > A && v < B; if (part(always)) cuts.add(always); if (part(never)) cuts.add(never); if (!tiled) for (let v = Math.min(always, never); v < Math.max(always, never); v++) if (part(v)) cuts.add(v); border = true; }
    const cut = [...cuts].sort((x, y) => x - y), out = [];
    for (let i = 0; i + 1 < cut.length; i++) { const a = cut[i], b = cut[i + 1], env2 = { ...env, [u]: [a, b - 1] }, cons2 = [...cons.filter((c) => keep(c, env2)), plus(name(u), num(a), -1), plus(num(b - 1), name(u), -1)], open = tiled && border && cons2.some((c) => involved(subst(c, sub, env2))), mode2 = open ? { ...mode, scalar: new Set([...mode.scalar, u]) } : mode; out.push(...(tiled ? tileOver([num(a)], [num(b)], env2, cons2, mode2, open) : loop([num(a)], [num(b)], 1, env2, sub, cons2, mode2))); }
    return out;
    function tileOver(from, to, env2, cons2, mode2, single = false) {
      const T = q.tile, inTile = [plus(name(u), name(q.v), -1), plus(plus(name(q.v), num(T - 1)), name(u), -1)]; if (!(isConst(from[0]) && isConst(to[0]) && from.length === 1 && to.length === 1)) return loop(from, to, T, env2, sub, [...cons2, ...inTile], mode2);
      // at a border every tile has bounds of its own, so each gets its own code
      if (single) { const r = []; for (let v = from[0].k; v < to[0].k; v += T) { const e = Math.min(v + T, to[0].k); r.push(...go(k + 1, list, { ...env2, [u]: [v, e - 1] }, { ...sub, [q.v]: num(v) }, [...cons2.filter((c) => keep(c, env2)), plus(name(u), num(v), -1), plus(num(e - 1), name(u), -1)], lane, mode2)); } return r; }
      const a = from[0].k, b = to[0].k, m = a + Math.floor((b - a) / T) * T, full = { ...env2, [u]: [a, m - 1] }, r = []; if (m > a) r.push(...loop([num(a)], [num(m)], T, full, sub, [...cons2.filter((c) => keep(c, full)), ...inTile], mode2)); if (b > m) r.push(...go(k + 1, list, { ...env2, [u]: [m, b - 1] }, { ...sub, [q.v]: num(m) }, [...cons2, plus(name(u), num(m), -1), plus(num(b - 1), name(u), -1)], lane, mode2)); return r;
    }
  }
  const start = Object.entries(n).flatMap(([v, k]) => [name(v), plus(num(k - 1), name(v), -1)]), run = (list, phase, more = []) => { const vs = new Set(list.map((q) => q.of)); return go(0, list, env0, {}, [...start.filter((c) => [...vars(c)].every((v) => vs.has(v))), ...more], null, { phase, scalar: new Set(items.filter((q) => q.mark === 'vector' && !items.some((r) => r.tile && r.of === q.of) && phase === 'main' && uniq.some((c) => vars(c).has(q.of))).map((q) => q.of)) }); };
  const outs = d.vars.map((v) => ({ v, of: v })), flatOuts = d.vars.length ? [...outs.slice(0, -1), { v: d.vars.at(-1).repeat(2), of: d.vars.at(-1), tile: 8 }, { v: d.vars.at(-1), of: d.vars.at(-1), mark: items.some((q) => q.mark === 'vector') ? 'vector' : undefined }] : [], simple = items.some((q) => q.mark === 'vector') ? flatOuts : outs;
  const body = !d.sum && uniq.length ? [...run(simple, 'zero'), ...run(items, 'main', uniq)] : whole ? run(items, 'main', uniq) : [...run(simple, 'zero'), ...run(items, 'main', uniq), ...(d.value.op === 'sum' ? [] : run(simple, 'post'))];
  return { desc: d, shapes, schedule: schedule || plain(d), body: share(body), extents: n, once: d.sum ? whole : !uniq.length };
}
// a value that is computed twice between two loops is computed once: equal loads and splats of a run of simple statements
const keyOf = (e) => (e.op === 'load' ? `L${e.w || 1} ${e.buf} ${L.text(e.at)}` : e.op === 'splat' ? `S ${keyOf(e.a)}` : e.op === 'gather' ? `G ${e.buf} ${e.ats.map((a) => L.text(a)).join()}` : null); let shared = 0;
function share(body) {
  const out = []; let run = []; const flush = () => { const n = new Map(), written = new Set(run.filter((s) => s.s === 'store').map((s) => s.buf)); const seen = (e) => { const k = keyOf(e); if (k && !written.has(e.buf ?? e.a?.buf)) n.set(k, (n.get(k) || 0) + 1); else for (const c of N.kids(e)) seen(c); }; for (const s of run) seen(s.value); const names = new Map(), pre = []; for (const s of run) out.push(...((pre.length = 0), [{ ...s, value: N.map(s.value, (e) => { const k = keyOf(e); if (!k || !(n.get(k) > 1)) return null; if (!names.has(k)) { names.set(k, { op: 'local', name: `t${shared++}`, w: e.w }); pre.push({ s: 'let', name: names.get(k).name, w: e.w, value: e }); } return names.get(k); }) }].reduce((r, x) => [...pre, x], []))); run = []; };
  shared = 0; const walk = (b) => { const keep = [out.splice(0), run]; run = []; for (const s of b) if (s.s === 'for' || s.s === 'if') { flush(); const inner = walk(s.body); out.push({ ...s, body: inner }); } else run.push(s); flush(); const r = out.splice(0); out.push(...keep[0]); run = keep[1]; return r; }; return walk(body);
}
module.exports = { nest, flat, extents, plain, words, LANES, share };
