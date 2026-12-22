// lib/program.js: an engine before anything in it has a place: blocks of memory, and calls of kernels that use them.
//   programOf(problem, chosen, { param, result, types }) → { blocks, calls, kernels, input, output }
//   block { name, kind: 'input' | 'tensor' | 'workspace' | 'weight', type, bytes, data? }     call { kernel, args, uses, writes, name, text }
const C = require('book:lib/choose'), E7 = require('book:lib/engine7'), E = require('book:lib/emit'), { KernelCache, memoryFor } = require('book:lib/engine6'), { size } = require('book:lib/tensor');
const round = (n) => Math.ceil(n / 64) * 64;
function programOf(problem, chosen, { param, result, types, names = null, cache = new KernelCache() }) {
  const all = [], spot = (n, type = 'f32', what = {}) => { all.push({ name: what.name ?? null, kind: what.kind ?? 'tensor', type, numbers: n, bytes: round(E.WIDTH[type] * n), value: what.value }); return all.length - 1; }, { steps, fill, place } = C.stepsOf(problem, chosen, { param, types, spot }); for (const [b, data] of fill) all[b].data = data;
  const kernels = [], number = new Map(), calls = steps.flatMap((s, i) => E7.callsOf(s, cache).map((c, n, list) => { const key = c.bytes; if (!number.has(key)) { number.set(key, kernels.length); kernels.push(c.bytes); } const step = s.conversion ? 'reformat' : names?.[s.kernel] ?? `kernel ${s.kernel}`; for (const [w, b] of Object.entries(s.named)) if (all[b]?.kind === 'workspace') all[b].name = `${w} of ${step}`; const uses = [...new Set(c.args.filter((a) => typeof a === 'object').map((a) => a.at))]; return { kernel: number.get(key), args: c.args.map((a) => (typeof a === 'object' ? { block: a.at } : a)), uses, writes: c.d ? s.named[c.d.out] : c.writes ? s.named[c.writes] : null, name: list.length > 1 ? `${step}, part ${n + 1}` : step, step: i, text: c.text, schedule: c.schedule, order: c.order, d: c.d, once: c.once, extents: c.extents }; }));
  const used = new Set(calls.flatMap((c) => c.uses)), input = place.get(param).any ?? place.get(param).first, output = place.get(result).first ?? Object.values(place.get(result))[0]; used.add(input).add(output); const keep = [...used].sort((a, b) => a - b), renumber = new Map(keep.map((b, i) => [b, i]));
  const blocks = keep.map((b) => { const q = { ...all[b] }; q.name ??= q.value === param ? 'input' : null; return q; }), old = (b) => renumber.get(b);
  for (const c of calls) { c.args = c.args.map((a) => (typeof a === 'object' ? { block: old(a.block) } : a)); c.uses = c.uses.map(old); if (c.writes !== null) { c.writes = old(c.writes); blocks[c.writes].name ??= `result of ${c.name.replace(/, part \d+$/, '')}`; } } blocks.forEach((b) => { b.name ??= b.value?.ref ?? 'weights'; });
  return { blocks, calls, kernels, input: old(input), output: old(output), unused: all.filter((b, i) => !used.has(i)).reduce((n, b) => n + b.bytes, 0) };
}
// run it with every block at the position at[b] (bytes): weights are copied in, calls are bound to addresses
function runner(program, at, { bytes = Math.max(...program.blocks.map((b, i) => at[i] + b.bytes)), memory = memoryFor(bytes), watch = null } = {}) {
  const { blocks, calls, kernels } = program, mods = kernels.map((k) => E.instantiate(k, memory)); blocks.forEach((b, i) => { if (b.data) new b.data.constructor(memory.buffer, at[i], b.data.length).set(b.data); }); const list = calls.map((c) => E7.bind(mods[c.kernel], c.args.map((a) => (typeof a === 'object' ? at[a.block] : a))));
  const x = new Float32Array(memory.buffer, at[program.input], blocks[program.input].numbers), y = new Float32Array(memory.buffer, at[program.output], blocks[program.output].numbers);
  return Object.assign((data) => { x.set(data); if (watch) for (let i = 0; i < list.length; i++) { watch(i, 'before', memory); list[i](); watch(i, 'after', memory); } else for (let i = 0; i < list.length; i++) list[i](); return y; }, { memory, bytes, list });
}
module.exports = { programOf, runner, round };
