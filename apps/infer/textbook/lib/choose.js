// lib/choose.js: one choice for the whole network. Every kernel exists in several variants; a variant says how long it takes and
// in which layout it wants and makes its pictures. Between two that disagree stands a conversion.
const T = require('book:lib/tuner'), Y = require('book:lib/layout'), F = require('book:lib/fuse'), N = require('book:lib/notation'), E7 = require('book:lib/engine7'), { prepare, link, elementOf } = E7, { WIDTH } = require('book:lib/emit'), { KernelCache, memoryFor } = require('book:lib/engine6'), { size } = require('book:lib/tensor');
const LAST = [{ name: 'direct, last', make: Y.directLast, sizes: [{ Q: 4, D: 8 }, { Q: 2, D: 16 }, { Q: 6, D: 8 }] }, { name: 'winograd, last', make: ({ m }) => Y.winogradLast(m), sizes: [{ m: 2 }, { m: 4 }] }];
// the problem as plain data: kernels in order with { name, reads: [tensor], makes: tensor, variants: [{ layout, us, name }] }, and what
// a conversion of each tensor costs. A kernel that has no preference has one variant with layout null.
//#region total
// the time of one assignment: chosen[i] is the variant of kernel i
function total({ kernels, convert }, chosen) {
  let us = 0;
  const made = {}, paid = new Set();
  kernels.forEach((k, i) => {
    const v = k.variants[chosen[i]];
    us += v.us;
    for (const t of k.reads) {
      const same = !v.layout || !made[t] || made[t] === v.layout;
      if (same || paid.has(`${t} ${v.layout}`)) continue;
      paid.add(`${t} ${v.layout}`);     // converted once for all users
      us += convert[t];
    }
    made[k.makes] = v.layout;
  });
  return us;
}
//#endregion
//#region alone
// every kernel takes its fastest variant and leaves the rest to others
const eachAlone = ({ kernels }) => kernels.map((k) =>
  k.variants.reduce((b, v, i) => (v.us < k.variants[b].us ? i : b), 0));
//#endregion
//#region solve
// walk through the kernels in order. What happened before matters only
// through the tensors that are still needed: in which layouts do they
// exist? Of all ways to the same situation, keep the cheapest
function solve({ kernels, convert }) {
  const last = {};                    // the last kernel that reads a tensor
  kernels.forEach((k, i) => { for (const t of k.reads) last[t] = i; });
  let states = new Map([['', { us: 0, chosen: [], exists: {} }]]);
  let most = 1;
  kernels.forEach((k, i) => {
    const next = new Map();
    for (const s of states.values()) k.variants.forEach((v, n) => {
      let us = s.us + v.us;
      const exists = { ...s.exists };
      for (const t of k.reads) {
        if (!v.layout || !exists[t] || exists[t].includes(v.layout))
          continue;
        us += convert[t];
        exists[t] = [...exists[t], v.layout].sort();
      }
      if (v.layout) exists[k.makes] = [v.layout];
      for (const t of Object.keys(exists))
        if (!(last[t] > i)) delete exists[t];
      const key = JSON.stringify(Object.entries(exists).sort());
      if (!(next.get(key)?.us <= us))
        next.set(key, { us, chosen: [...s.chosen, n], exists });
    });
    states = next;
    most = Math.max(most, states.size);
  });
  const best = [...states.values()].reduce((a, b) =>
    (b.us < a.us ? b : a));
  return { us: best.us, chosen: best.chosen, most };
}
//#endregion
// all assignments, for small problems: the check of solve()
function tryAll(p) { const n = p.kernels.map((k) => k.variants.length), all = n.reduce((a, b) => a * b, 1); let best = { us: Infinity }; for (let x = 0; x < all; x++) { let r = x; const chosen = n.map((m) => { const c = r % m; r = Math.floor(r / m); return c; }), us = total(p, chosen); if (us < best.us) best = { us, chosen }; } return { ...best, tried: all }; }
const bound = ({ kernels }) => kernels.reduce((s, k) => s + Math.min(...k.variants.map((v) => v.us)), 0);
// the variants of the second network's kernels, timed; tune: as in lib/tuner.js, or a function (kernel, tactics) → { winner }
// extra: further tactics for pictures with the channels first. Kernels on whole numbers (Chapter 13) keep their types
function problemOf(kernels, { tune = (k, o) => T.tune(k, o), convertUs = null, extra = [] } = {}) {
  const usual = extra.length ? { tactics: [...extra, ...T.TACTICS] } : {}, typeOf = {};
  const name = new Map(), id = (v) => { if (!name.has(v)) name.set(v, `x${name.size}`); return name.get(v); }, convert = {}, list = kernels.map((k0) => {
    const k = k0.d.out === 'y' && k0.text ? k0 : F.canonical(k0); k.types = E7.typesOf(k); typeOf[id(k.out)] = k.types.y; const pics = Y.isPicture(k) ? Y.pictures(k) : Y.pictures(k).filter((n) => N.reads(k.d.sum?.x ?? k.d.value).some((e) => e.buf === n && e.index.length === 4)), reads = pics.map((n) => id(k.ins[n])), makes = id(k.out); let variants;
    if (Y.isPicture(k)) { const all = { y: 'last', ...Object.fromEntries(pics.map((n) => [n, 'last'])) }, q = { ...Y.stored(k, all), origin: k }, a = tune(k, usual), b = tune(q, { tactics: LAST }); variants = [{ layout: 'first', kernel: k, ...variant(a) }, { layout: 'last', kernel: q, ...variant(b) }]; }
    else if (pics.length && k.heavy && k.shapes[pics[0]][1] > 1 && k.of.some((v) => v.is('transpose'))) { const q = Y.stored(k, { [pics[0]]: 'last' }), a = tune(k, usual), b = tune(q, usual); variants = [{ layout: 'first', kernel: k, ...variant(a) }, { layout: 'last', kernel: q, ...variant(b) }]; }
    else { const a = tune(k, usual); variants = [{ layout: null, kernel: k, ...variant(a) }]; } return { name: k.heavy ? k.heavy.kind : k.d.sum ? 'mean' : 'prepare', reads, makes, variants, kernel: k };
  });
  // a result that is a picture has to be delivered with the channels first: one more reader, which does nothing
  const end = list.find((k) => k.kernel.out === kernels.result); if (end && end.variants.some((v) => v.layout === 'last')) list.push({ name: 'result', reads: [end.makes], makes: 'out', variants: [{ layout: 'first', us: 0, name: 'result', choice: null, kernel: null }], kernel: { ins: { a: kernels.result }, shapes: { a: end.kernel.shapes.y } }, end: true });
  const shape = Object.fromEntries(kernels.map((k0, i) => [list[i].makes, list[i].kernel.shapes.y])), input = kernels.params?.[0], s0 = input && kernels.types.get(input);
  // and an input that is a picture with several channels is there with the channels first: one more producer
  if (s0?.length === 4 && s0[1] > 1 && list.some((k) => k.reads.includes(id(input)) && k.variants.some((v) => v.layout))) { shape[id(input)] = s0; list.unshift({ name: 'input', reads: [], makes: id(input), variants: [{ layout: 'first', us: 0, name: 'input', choice: null, kernel: null }], kernel: { ins: {}, out: null }, end: true }); } for (const k of list) for (const t of k.reads) if (convert[t] === undefined) convert[t] = !shape[t] || shape[t][1] === 1 || shape[t][0] !== 1 ? 0 : convertUs ? convertUs(shape[t]) : Math.max(...['last', 'first'].map((l) => timeConvert(shape[t], l, typeOf[t]))); return { kernels: list, convert };
}
const variant = ({ winner }) => ({ us: winner.us, name: winner.name, choice: winner.choice });
const timeConvert = (shape, to, type) => { const c = Y.convert(shape, to), s = T.alone({ ins: { a: {} }, shapes: c.shapes, d: N.parse(c.text), types: type ? { y: type, a: type } : {} }, { parts: [c] }); T.sample(s.run, { atLeast: 5 }); let us = Infinity; for (let i = 0; i < 4; i++) us = Math.min(us, T.sample(s.run)); return us; };
// the engine for an assignment, with the conversions that it needs
// the steps of the engine for an assignment, with the conversions that it needs. spot(n, type, what) finds a place for n numbers
function stepsOf(problem, chosen, { param, types, spot }) {
  const fill = [], place = new Map(), put = (v, l, n, kind = 'tensor') => { const p = spot(n, elementOf(v), { kind, value: v }); place.set(v, { ...place.get(v), [l ?? 'any']: p }); return p; }, given = problem.kernels[0].end, steps = []; put(param, given ? 'first' : 'any', size(types.get(param)), 'input');
  problem.kernels.forEach((k, i) => { const v = k.variants[chosen[i]], c = v.kernel ?? k.kernel, named = { y: null }; for (const [n, x] of Object.entries(c.ins)) { const pic = k.reads.length && Y.pictures(k.kernel).includes(n), have = place.get(x); if (!have) { named[n] = put(x, 'any', size(c.shapes[n]), 'weight'); fill.push([named[n], x.value.data]); continue; } const want = pic && v.layout && have.any === undefined ? v.layout : null; if (!want || have[want] !== undefined) { named[n] = want ? have[want] : Object.values(have)[0]; continue; } const from = Object.values(have)[0], shape = k.kernel.shapes[n], conv = Y.convert(shape, want), to = put(x, want, size(shape)); steps.push({ ...prepare({ ins: {}, shapes: conv.shapes, d: N.parse(conv.text), text: conv.text }, { parts: [conv] }, { y: to, a: from }, spot, fill, elementOf(x) === 'f32' ? {} : { y: elementOf(x), a: elementOf(x) }), conversion: want }); named[n] = to; } if (k.end) return; named.y = put(k.kernel.out, v.layout, size(c.shapes.y)); steps.push(Object.assign(prepare(c, v.choice, named, spot, fill, { ...E7.typesOf(k.kernel) }), { kernel: i })); });
  return { steps, fill, place };
}
// one buffer after the other, each with a place of its own
function build(problem, chosen, { param, result, types, cache = new KernelCache() }) {
  let at = 64; const spot = (n, type = 'f32') => { const p = at; at += Math.ceil(WIDTH[type] * n / 64) * 64; return p; }, { steps, fill, place } = stepsOf(problem, chosen, { param, types, spot });
  const memory = memoryFor(at), between = problem.kernels.filter((k) => !k.end && k.kernel.out !== result).reduce((n, k) => n + WIDTH[elementOf(k.kernel.out)] * size(k.kernel.shapes.y), 0); for (const [p, d] of fill) new d.constructor(memory.buffer, p, d.length).set(d); for (const s of steps) link(s, memory, cache); const list = steps.map((s) => s.run), x = new Float32Array(memory.buffer, place.get(param).any ?? place.get(param).first, size(types.get(param))), y = new Float32Array(memory.buffer, place.get(result).first ?? Object.values(place.get(result))[0], size(types.get(result))); return Object.assign((d) => { x.set(d); for (let i = 0; i < list.length; i++) list[i](); return y; }, { steps, bytes: at, between });
}
module.exports = { stepsOf, total, eachAlone, solve, tryAll, bound, problemOf, build, LAST };
