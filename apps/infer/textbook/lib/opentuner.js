// lib/opentuner.js: time the ways to compute an open kernel at chosen lengths. For Chapter 17.
const O = require('book:lib/openengine'), T = require('book:lib/tuner'), E = require('book:lib/emit'), { memoryFor, KernelCache } = require('book:lib/engine6'), { size } = require('book:lib/tensor');
// one kernel alone, with random inputs: run(t)
function alone(k, choice, cache = new KernelCache()) { let at = 64; const fill = [], places = [], spot = (bytes) => { places.push(at); at += Math.ceil(bytes / 64) * 64; return places.length - 1; }, named = {}; for (const [n, v] of Object.entries(k.ins)) { const len = size(k.shapes[n]); named[n] = spot(4 * len); fill.push([places[named[n]], v.is?.('weight') ? v.value.data : Float32Array.from({ length: len }, (_, i) => Math.sin(i * 12.9898) * 0.5 + (n === 'b' && k.shapes[n].at(-1) === 1 ? 2 : 0))]); } named.y = spot(4 * size(k.shapes.y)); const calls = O.callsOf(k, choice, named, spot, cache), memory = memoryFor(at); for (const [p, d] of fill) new Float32Array(memory.buffer, p, d.length).set(d); const fs = calls.map((c) => { const f = E.instantiate(c.bytes, memory), a = c.args.filter((q) => q !== 'T').map((q) => places[q.block]); return c.args.includes('T') ? (t) => f(...a, t) : () => f(...a); }); return { run: (t) => { for (const f of fs) f(t); }, result: () => new Float32Array(memory.buffer, places[named.y], size(k.shapes.y)).slice() }; }
const keyOf = (k) => `${k.text} ${JSON.stringify(k.shapes)}`;
/** all candidates of every different kernel at every length → Map(key → [{ name, choice, us: { [t]: µs } }]) */
function times(kernels, lengths, { time = T.sample, rounds = 3 } = {}) { const out = new Map(); for (const k of kernels) { const key = keyOf(k); if (out.has(key)) continue; out.set(key, O.candidates(k).map((choice) => { const a = alone(k, choice), us = {}; for (const t of lengths) { let m = Infinity; for (let i = 0; i < rounds; i++) m = Math.min(m, time(() => a.run(t))); us[t] = m; } return { name: choice.name, choice, us }; })); } return out; }
//#region chooseFor
// the best way for each kernel at one length
const chooseFor = (table, t) => (k) =>
  table.get(keyOf(k)).reduce((a, b) => (b.us[t] < a.us[t] ? b : a)).choice;
//#endregion
module.exports = { alone, times, chooseFor, keyOf };
