// lib/diff.js — differential testing (Chapter 2, §2.5): run one exported function on several engines with the same
// inputs and report every input on which they disagree.
//   differential(bytes, name, inputs) → { inputs, engines, disagreements: [{ args, results }] }
const { decode, Machine } = require('book:lib/machine');
const CTK = require('book:lib/ctk');
function rng(seed) { return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const BOUNDARY = [0, 1, 2, 7, 255, 256, 65535, 65536, 0x7fffffff, 0x80000000, 0x80000001, 0xfffffffe, 0xffffffff];
// every pair of boundary values, then `random` seeded pairs
function pairs(random = 2000, seed = 1) {
  const out = []; for (const a of BOUNDARY) for (const b of BOUNDARY) out.push([a, b]);
  const r = rng(seed); for (let i = 0; i < random; i++) out.push([Math.floor(r() * 4294967296), Math.floor(r() * 4294967296)]);
  return out;
}
function differential(bytes, name, inputs) {
  const mod = decode(bytes), c = CTK.lift(bytes), inst = CTK.instantiate(c, () => undefined);
  const native = new WebAssembly.Instance(new WebAssembly.Module(bytes), {}).exports[name];
  const engines = {
    'teaching machine': (args) => { const m = new Machine(mod, {}); m.call(name, args); m.run(); return m.result >>> 0; },
    'browser engine': (args) => native(...args.map((x) => x | 0)) >>> 0,
    'Mid interpreter': (args) => inst.invoke(name, args.map((x) => x | 0))[0] >>> 0,
  };
  const disagreements = [];
  for (const args of inputs) { const results = Object.values(engines).map((f) => f(args)); if (results.some((r) => r !== results[0])) disagreements.push({ args, results }); }
  return { inputs: inputs.length, engines: Object.keys(engines), disagreements };
}
module.exports = { differential, pairs, BOUNDARY, rng };
