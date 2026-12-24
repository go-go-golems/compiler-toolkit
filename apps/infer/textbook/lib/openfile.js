// lib/openfile.js: write an engine of lib/openengine.js as a file of format 2. For Chapter 17.
const W = require('book:lib/file'), M = require('book:lib/memory'), { up } = require('book:lib/runtime'), { NEWEST } = require('book:lib/openruntime');
/** plans can be given, one for each profile; persist: names of blocks that a later chapter keeps between requests */
function write(engine, { info = {}, plans = engine.profiles.map((p) => M.planOf(p.program)) } = {}) {
  const parts = []; let end = 0; const store = (b) => { const at = end; parts.push([at, b]); end = up(end + b.length); return [at, b.length]; }, raw = (a) => new Uint8Array(a.buffer, a.byteOffset, a.byteLength), first = engine.profiles[0].program, where = (p, plan, b) => (p.blocks[b].kind === 'weight' ? `w${plan.at[b] - plan.start}` : `a${plan.at[b] - plan.base}`), [, D] = engine.fn.meta.inputs[0], [, V] = engine.fn.meta.output;
  const kernels = engine.table.map(store), load = first.blocks.flatMap((b, i) => (b.kind === 'weight' ? [[...store(raw(b.data)), where(first, plans[0], i), b.name]] : [])), profiles = engine.profiles.map(({ upTo, program: p }, i) => ({ upTo, input: where(p, plans[i], p.input), output: where(p, plans[i], p.output), calls: p.calls.map((c) => [c.kernel, ...c.args.map((a) => (a === 'T' ? 'T' : where(p, plans[i], a.block)))]) }));
  const head = { made: 'minirt', ...info, needs: ['simd'], sizes: { T: [1, engine.max] }, input: { shape: ['T', D] }, output: { shape: ['T', V] }, weights: plans[0].weights, arena: Math.max(...plans.map((p) => p.arena)), kernels, load, prepare: { arena: 0, calls: [] }, profiles };
  return W.assemble(head, parts, end, NEWEST);
}
module.exports = { write };
