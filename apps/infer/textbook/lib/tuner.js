// lib/tuner.js: try every way to compute a kernel, time them, keep the fastest.
const C = require('book:lib/conv'), { template } = require('book:lib/matmul'), { prepare, link, byHand, ARRAY } = require('book:lib/engine7'), { WIDTH } = require('book:lib/emit'), { KernelCache, memoryFor } = require('book:lib/engine6'), { size } = require('book:lib/tensor'), { extents } = require('book:lib/loops'), N = require('book:lib/notation'), { percentile } = require('book:lib/bench');
//#region tactics
// a tactic: a name, the sizes to try, and a function from sizes to
// (kernel) → schedule or recipe, or null if it does not apply
const TACTICS = [
  { name: 'direct', make: C.direct, sizes: [{ D: 1, Q: 16 },
    { D: 1, Q: 8 }, { D: 2, Q: 8 }, { D: 4, Q: 4 }] },
  { name: 'im2col', make: C.im2col, sizes: [{ D: 2, Q: 16 },
    { D: 1, Q: 16 }, { D: 3, Q: 12 }, { D: 2, Q: 8 }, { D: 4, Q: 8 }] },
  { name: 'winograd', make: ({ m }) => C.winograd(m),
    sizes: [{ m: 2 }, { m: 4 }] },
  { name: 'channels last', make: C.channelsLast, sizes: [
    { Q: 4, D: 8 }, { Q: 2, D: 16 }, { Q: 1, D: 16 }, { Q: 6, D: 8 }] },
  { name: 'matmul', make: matmul, sizes: [1, 2, 3, 4].flatMap((R) =>
    [8, 12, 16].filter((C) => R * C <= 48).flatMap((C) =>
      [false, true].map((packed) => ({ R, C, packed })))) },
  { name: 'reduce', make: reduce, sizes: [{ W: 16 }, { W: 8 }] },
  { name: 'walk', make: walk, sizes: [{ W: 8 }, { W: 4 }] },
  { name: 'plain', make: () => () => null, sizes: [{}] },
];
//#endregion
function matmul(o) { return (k) => (k.heavy?.is('matmul') ? template(o)(k) : null); }
// a sum without products, such as the average: vectors over the last index of the result, sums in registers
function reduce({ W }) { return ({ d, heavy }) => { if (heavy || !d.sum) return null; const l = d.vars.at(-1); return [...d.vars.slice(0, -1), `${l}${l}:${W}`, ...d.sum.over, `${l}:vector`].join(' '); }; }
function walk({ W }) { return ({ d }) => { if (d.sum || !d.vars.length) return null; const l = d.vars.at(-1); return [...d.vars.slice(0, -1), `${l}${l}:${W}`, `${l}:vector`].join(' '); }; }
const label = (t, s) => `${t.name}${Object.keys(s).length ? ` ${Object.entries(s).map(([k, v]) => `${k}=${v}`).join(' ')}` : ''}`;
//#region candidates
function candidates(kernel, tactics = TACTICS) {
  const list = [];
  for (const t of tactics)
    for (const s of t.sizes) {
      const choice = t.make(s)(kernel);
      if (choice || t.name === 'plain')
        list.push({ name: label(t, s), tactic: t.name, choice });
    }
  return list;
}
//#endregion
// a kernel alone, with room for its inputs: weights as they are, everything else filled with numbers between -1 and 1
function alone(kernel, choice, cache = new KernelCache()) {
  const typeOf = (n) => kernel.types?.[n] ?? 'f32', whole = (n) => typeOf(n) !== 'f32', noise = (n, i) => Math.sin(i * 12.9898) * (whole(n) ? 127 : 1);   // elements of 8 bits: whole numbers up to 127
  let at = 64; const fill = [], spot = (n, type = 'f32') => { const p = at; at += Math.ceil(WIDTH[type] * n / 64) * 64; return p; }, named = {}; for (const [n, v] of Object.entries(kernel.ins)) { const len = size(kernel.shapes[n]); named[n] = spot(len, typeOf(n)); fill.push([named[n], v.is?.('weight') ? v.value.data : ARRAY[typeOf(n)].from({ length: len }, (_, i) => noise(n, i))]); } const y = size(kernel.shapes.y); named.y = spot(y, typeOf('y')); const s = prepare(kernel, choice, named, spot, fill, { ...kernel.types }), memory = memoryFor(at); for (const [p, d] of fill) new d.constructor(memory.buffer, p, d.length).set(d); link(s, memory, cache); s.memory = memory; s.result = () => new (ARRAY[typeOf('y')])(memory.buffer, named.y, y).slice(); s.bytes = at; return s;
}
//#region clock
// one sample: repeat until the clock has moved far enough; µs per run
function sample(run, { atLeast = 1 } = {}) {
  let n = 1;
  for (;;) {
    const start = performance.now();
    for (let i = 0; i < n; i++) run();
    const ms = performance.now() - start;
    if (ms >= atLeast) return 1000 * ms / n;
    n = Math.ceil(n * Math.max(2, 1.2 * atLeast / Math.max(ms, 0.01)));
  }
}
//#endregion
//#region bound
// no kernel is faster than its arithmetic at the peak rate
function atLeast(kernel, choice, peak) {
  const parts = choice?.parts ?? [{ d: kernel.d }];
  let flop = 0;
  for (const p of parts) {
    const d = p.d ?? N.parse(p.text);
    if (!d.sum || p.literals) continue;     // count only the products
    const shapes = { ...kernel.shapes, ...choice?.temps,
      ...constShapes(choice), ...p.shapes };
    const n = Object.values(extents(d, shapes));
    flop += 2 * n.reduce((a, b) => a * b, 1);
  }
  return flop / (peak * 1e3);                // µs
}
//#endregion
const constShapes = (choice) => Object.fromEntries(Object.entries(choice?.consts ?? {}).map(([n, w]) => [n, w.shape]));
//#region tune
// choose for one kernel. First one short sample each, then more for
// those that came close to the best
function tune(kernel, { peak = 40, near = 1.3, rounds = 4,
  time = sample, tactics = TACTICS } = {}) {
  const all = candidates(kernel, tactics).map((c) =>
    ({ ...c, bound: atLeast(kernel, c.choice, peak), us: Infinity }));
  let best = Infinity, runs = 0;
  const measure = (c, options) => {
    if (!c.step) {
      c.step = alone(kernel, c.choice);
      time(c.step.run, { atLeast: 5 });   // warm up; not counted
    }
    c.us = Math.min(c.us, time(c.step.run, options));
    best = Math.min(best, c.us);
    runs++;
  };
  // the most promising first: then the bound rules out more
  for (const c of [...all].sort((a, b) => a.bound - b.bound))
    if (c.bound < best) measure(c, { atLeast: 0.5 });
    else c.skipped = true;
  const close = all.filter((c) => c.us < near * best);
  for (let r = 0; r < rounds; r++)
    for (const c of close) measure(c);
  const order = all.filter((c) => !c.skipped)
    .sort((a, b) => a.us - b.us);
  // of those that cannot be told apart, take the first in the list
  const winner = all.find((c) => c.us <= 1.02 * order[0].us);
  return { winner, order, all, runs };
}
//#endregion
//#region timings
// timings are kept under everything that they depend on
class TimingCache {
  constructor(machine, entries = {}) {
    Object.assign(this, { machine, entries, hits: 0, misses: 0 });
  }
  key(kernel) {
    return JSON.stringify([VERSION, this.machine, kernel.text,
      kernel.shapes]);
  }
  tune(kernel, options) {
    const k = this.key(kernel);
    if (this.entries[k]) this.hits++;
    else {
      this.misses++;
      const { winner, order } = tune(kernel, options);
      this.entries[k] = { name: winner.name,
        times: order.map((c) => [c.name, c.us]) };
    }
    return this.entries[k];
  }
  // for build() of lib/engine7.js
  choose(options) {
    return (kernel) => {
      const { name } = this.tune(kernel, options);
      return candidates(kernel).find((c) => c.name === name).choice;
    };
  }
}
//#endregion
const VERSION = 1;                                                // goes up whenever the generator or a tactic changes
//#region climb
// start somewhere; go to the best neighbour as long as it is better
function climb(start, neighbours, time) {
  const seen = new Map();
  const look = (p) => {
    const k = String(p);
    if (!seen.has(k)) seen.set(k, time(p));
    return seen.get(k);
  };
  const path = [start];
  for (let here = start; ;) {
    const next = neighbours(here).reduce((a, b) =>
      (look(b) < look(a) ? b : a), here);
    if (next === here) return { best: here, path, tried: seen.size };
    path.push(here = next);
  }
}
//#endregion
module.exports = { TACTICS, candidates, alone, sample, atLeast, tune, TimingCache, climb, label, percentile };
