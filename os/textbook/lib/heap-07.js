// lib/heap-07.js — the allocation workload of Chapter 7 (§7.3): a generated trace with the phases Wilson et al. find
// in real programs. A ramp builds a long-lived structure of small nodes while short-lived records come and go; a
// plateau churns medium records and occasional large buffers; then every other node dies and records of a new size
// arrive, which cannot reuse the nodes' holes; last, a peak holds a batch of large buffers at once.
// Sizes come from a few fixed values, as in real programs. Seeded, so every run gives the same trace.
const { rng } = require('book:lib/os3');

function workload(seed = 7) {
  const r = rng(seed), pick = (xs) => xs[r() % xs.length], trace = [], live = [];
  let id = 0;
  const alloc = (size, tag, life) => { const e = { op: 'a', id: id++, size, tag }; trace.push(e); live.push({ id: e.id, dies: trace.length + life, tag }); return e.id; };
  const free = (x) => { trace.push({ op: 'f', id: x.id }); live.splice(live.indexOf(x), 1); };
  const tick = () => { for (const x of live.filter((x) => x.dies <= trace.length)) free(x); };
  // 1. ramp: 120 nodes that live to the end, and short-lived records between them
  for (let i = 0; i < 120; i++) { alloc(pick([24, 32, 48]), 'node', Infinity); if (i % 2) alloc(pick([136, 264]), 'record', 2 + (r() % 12)); tick(); }
  // 2. plateau: medium records with short lives, and now and then a large buffer
  for (let i = 0; i < 160; i++) { alloc(pick([136, 264, 520]), 'record', 3 + (r() % 30)); if (i % 23 === 0) alloc(pick([1500, 4096]), 'buffer', 2 + (r() % 6)); tick(); }
  // 3. every other node dies; records of a new size arrive and stay
  const nodes = live.filter((x) => x.tag === 'node'); nodes.forEach((x, k) => { if (k % 2) free(x); });
  for (let i = 0; i < 60; i++) { alloc(pick([72, 96]), 'late', Infinity); tick(); }
  // 4. peak: 24 large buffers held together, then freed together
  const batch = []; for (let i = 0; i < 24; i++) batch.push(alloc(pick([1500, 2900]), 'buffer', Infinity));
  for (const x of live.filter((x) => batch.includes(x.id))) free(x);
  // the end: everything still live is freed (marked, so that a drawing can stop before it)
  const end = trace.length; for (const x of live.slice()) free(x);
  for (let i = end; i < trace.length; i++) trace[i].cleanup = true;
  return trace;
}
module.exports = { workload };
