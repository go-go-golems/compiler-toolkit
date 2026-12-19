// lib/inspect.js — the kernel inspector of Chapter 2, §2.9: lift a guest to Mid, optionally instrument it, run it on
// three engines, and list every Mid value with its source byte (v.loc) or the actor that added it (v.history()).
const { wat } = require('book:lib/wat');
const { decode, Machine } = require('book:lib/machine');
const { lift, instantiate, profileMid } = require('book:lib/ctk');
function inspect(src, name, args, { instrument = false } = {}) {
  const { bytes } = wat.withMap(src), c = lift(bytes);
  const layout = instrument ? profileMid(c.ir, c.module, { mode: 'blocks' }) : null;
  const inst = instantiate(c, () => undefined), mid = inst.invoke(name, args)[0];
  const m = new Machine(decode(bytes), {}); m.call(name, args); m.run();
  const native = new WebAssembly.Instance(new WebAssembly.Module(bytes), {}).exports[name](...args);
  const lines = c.ir.fn('f0').blocks.flatMap((b) => b.values().map((v) => ({ text: String(v), at: v.loc && v.loc.where, how: v.history()[0] })));
  return { results: [m.result, native, mid], steps: m.counters.steps, lines, layout, inst };
}
module.exports = { inspect };
