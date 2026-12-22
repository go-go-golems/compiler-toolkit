// lib/file.js: write an engine as a file for lib/runtime.js. The compiler's half of Chapter 15.
const M = require('book:lib/memory'), P = require('book:lib/program'), E7 = require('book:lib/engine7'), E = require('book:lib/emit'), { KernelCache } = require('book:lib/engine6'), { size } = require('book:lib/tensor'), { MAGIC, FORMAT, HEAD, up, checksum } = require('book:lib/runtime');
// the work that is done once, when the file is loaded: original weights in, prepared weights out. A program like the one for requests
function preparation(program, plan) {
  const cache = new KernelCache(), raw = new Map(), blocks = [], calls = [], kernels = [], number = new Map(), add = (b) => blocks.push({ kind: 'tensor', type: 'f32', ...b, bytes: up(b.bytes) }) - 1, direct = [];
  program.blocks.forEach((b, i) => { if (b.kind !== 'weight') return; if (!b.made) { direct.push({ block: i, data: b.data, name: b.name, value: b.value }); return; } const { value, temps, parts, of } = b.made; if (!raw.has(value)) raw.set(value, add({ name: value.ref, bytes: 4 * value.value.data.length, data: value.value.data })); const named = { [of]: raw.get(value), w: raw.get(value) }, shapes = { w: value.value.shape }; for (const [n, s] of Object.entries(temps)) { named[n] = add({ name: n, bytes: 4 * size(s) }); shapes[n] = s; } const name = parts.at(-1).text.match(/^\w+/)[0]; named[name] = `w${plan.at[i] - plan.start}`; shapes[name] = b.made.shape; for (const c of E7.callsOf({ recipe: { parts }, named, shapes, types: {} }, cache)) { if (!number.has(c.bytes)) { number.set(c.bytes, kernels.length); kernels.push(c.bytes); } const args = c.args.map((a) => (typeof a === 'object' ? (typeof a.at === 'number' ? { block: a.at } : a.at) : a)); calls.push({ kernel: number.get(c.bytes), args, uses: args.filter((a) => a?.block !== undefined).map((a) => a.block), text: c.text, name: `prepare ${b.name}` }); } });
  const life = blocks.map(() => null); calls.forEach((c, t) => { for (const b of c.uses) life[b] = [life[b]?.[0] ?? t, t]; }); blocks.forEach((b, i) => { if (b.data) life[i][0] = 0; }); const sizes = blocks.map((b) => b.bytes), at = blocks.length ? M.improved(sizes, life) : []; return { blocks, calls, kernels, at, arena: blocks.length ? M.total(sizes, at) : 0, direct };
}
/** write(program, plan) → the bytes of a file. strip: leave the weights out; prepared: store them as the kernels want them; info: goes into the header */
function write(program, plan, { strip = false, prepared = false, info = {} } = {}) {
  const pre = prepared ? { blocks: [], calls: [], kernels: [], at: [], arena: 0, direct: program.blocks.map((b, i) => ({ block: i, data: b.data, name: b.name, value: b.value })).filter((q) => program.blocks[q.block].kind === 'weight') } : preparation(program, plan), where = (b) => (program.blocks[b].kind === 'weight' ? `w${plan.at[b] - plan.start}` : `a${plan.at[b] - plan.base}`);
  const parts = []; let end = 0; const store = (bytes) => { const at = end; parts.push([at, bytes]); end = up(end + bytes.length); return [at, bytes.length]; }, raw = (a) => new Uint8Array(a.buffer, a.byteOffset, a.byteLength), all = [...program.kernels, ...pre.kernels].map(store), list = [...pre.blocks.map((b, i) => (b.data ? [b.data, `a${pre.at[i]}`, b.name] : null)).filter(Boolean), ...pre.direct.map((q) => [q.data, where(q.block), q.name])];
  const load = list.map(([data, to, name]) => [...(strip && ![...pre.direct].some((q) => q.data === data && !q.value) ? [0, data.byteLength] : store(raw(data))), to, name]), io = (b) => ({ at: where(b), numbers: program.blocks[b].numbers });
  const head = { made: 'minirt', ...info, needs: ['simd'], input: { shape: [1, 32, 32, 1], ...io(program.input) }, output: { shape: [1, 10], ...io(program.output) }, weights: plan.weights, arena: plan.arena, stripped: strip || undefined, kernels: all, load, prepare: { arena: pre.arena, calls: pre.calls.map((c) => [c.kernel + program.kernels.length, ...c.args.map((a) => (a?.block !== undefined ? `a${pre.at[a.block]}` : a))]) }, calls: program.calls.map((c) => [c.kernel, ...c.args.map((a) => (typeof a === 'object' ? where(a.block) : a))]) };
  return assemble(head, parts, end);
}
//#region weightsOf
// the weights of another file of the same network, under the names that
// the engine file has for them: read, rewritten, but not compiled
function weightsOf(onnx, rewritten) {
  const data = new Map(rewritten(onnx).values()
    .filter((v) => v.is('weight')).map((v) => [v.ref, v.value.data]));
  return (_, name) => { const a = data.get(name);
    return a && new Uint8Array(a.buffer, a.byteOffset, a.byteLength); };
}
//#endregion
//#region assemble
// the header, then kernels and weights, each at a multiple of 64
function assemble(head, parts, length, format = FORMAT) {
  const json = new TextEncoder().encode(JSON.stringify(head));
  const start = up(HEAD + json.length);
  const file = new Uint8Array(start + length);
  const view = new DataView(file.buffer);
  file.set(new TextEncoder().encode(MAGIC));
  view.setUint32(8, format, true);
  view.setUint32(12, json.length, true);
  file.set(json, HEAD);
  for (const [at, bytes] of parts) file.set(bytes, start + at);
  view.setUint32(16, checksum(file), true);
  return file;
}
//#endregion
module.exports = { write, weightsOf, assemble, preparation };
