// lib/liveupdate14.js — Chapter 14's workload on OS-8, shared by its figures, sketches and check: the meter service,
// clients A and B on meter@1, client C on meter@2 started later, and one update from version 1 to version 2.
//   const { runMeter } = require('book:lib/liveupdate14');
//   runMeter({ at: 190, quiesce: true, state: 'transfer', quantum: 3, cAt: 300 })  → the kernel after the run
//   meterKernel(opts) → the same kernel before it runs; hotLoading() → the run of §14.2
const { wat } = require('book:lib/wat');
const { Patchwork } = require('book:lib/os8');
const P = require('book:lib/programs-14');

const BYTES = {}; for (const k of ['meter1', 'meter2', 'meter3', 'clientA', 'clientB', 'clientC']) BYTES[k] = wat(P[k]);

function meterKernel({ at = 190, update = true, quiesce = true, state = 'transfer', quantum = 3, cAt = 300, to = 'meter2' } = {}) {
  const k = new Patchwork({ quantum });
  k.service('meter', BYTES.meter1, { version: 1 });
  k.spawn('A', BYTES.clientA);
  k.spawn('B', BYTES.clientB);
  k.spawn('C', BYTES.clientC, { at: cAt });
  if (update) k.update('meter', BYTES[to], { version: to === 'meter3' ? 3 : 2, at, quiesce, state, transfer: P.meter1to2 });
  return k;
}
const runMeter = (opts) => meterKernel(opts).run();

// The hot code loading run of §14.2: three generations of a client program loaded at ticks 0, 60 and 120, and
// processes P, Q and R, one on each, all calling the meter.
function hotLoading() {
  const k = new Patchwork({ quantum: 3 });
  k.service('meter', BYTES.meter1);
  const loads = [];
  loads.push({ tick: 0, gen: k.load('client', BYTES.clientA) }); k.launch('P', 'client');
  k.runUntil(60); loads.push({ tick: 60, gen: k.load('client', BYTES.clientB) }); k.launch('Q', 'client', { at: 60 });
  k.runUntil(120); loads.push({ tick: 120, gen: k.load('client', BYTES.clientA) }); k.launch('R', 'client', { at: 120 });
  k.run(); k.loads = loads;
  return k;
}

// What a client should have been told: replies of a meter that was never interrupted, in the order calls arrived.
function expected(k) {
  let count = 0, total = 0, peak = 0; const want = new Map();
  for (const c of [...k.calls].sort((a, b) => a.id - b.id)) {
    if (c.fn === 'add') { count++; total += c.args[0]; peak = Math.max(peak, c.args[0]); want.set(c.id, count); }
    else if (c.fn === 'total') want.set(c.id, total);
    else if (c.fn === 'count') want.set(c.id, count);
    else if (c.fn === 'peak') want.set(c.id, peak);
  }
  return want;
}

module.exports = { runMeter, meterKernel, hotLoading, expected, BYTES };
