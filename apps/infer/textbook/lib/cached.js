// lib/cached.js: two programs for a network that continues a text, with one memory: read a text, and add one character. For Chapter 19.
const I = require('book:lib/ir4'), N = require('book:lib/notation'), D = require('book:lib/dims'), L = require('book:lib/lin'), X = require('book:lib/text'), TN = require('book:lib/textnet'), A = require('book:lib/attend'), F = require('book:lib/fuse'), O = require('book:lib/openengine'), M = require('book:lib/memory'), E = require('book:lib/emit'), { KernelCache, memoryFor } = require('book:lib/engine6'), { size } = require('book:lib/tensor'), { Net, TYPE, MEANING } = I;
Net.op('append', { args: 2 }); TYPE.append = ([all]) => all; D.RULE.append = ([all]) => all;
//#region append
// the numbers of all places so far; those of the last one are new
MEANING.append = ([all, row]) => {
  const out = { shape: all.shape, data: all.data.slice() };
  out.data.set(row.data, (all.shape[0] - 1) * all.shape[1]);
  return out;
};
N.MORE.append = () => 'y[i,j] = b[0,j]';           // only for i = T − 1
//#endregion
//#region reading
// the network of Chapter 17, with attention as one operation. Its keys
// and values are to be kept: `keep` says under which name
function reading(T = X.N) {
  const fn = TN.network(T);
  fn.apply(A.pass);
  fn.dims = D.infer(fn, [[D.T, X.D]]);
  fn.keep = new Map(fn.values().filter((v) => v.is('attend'))
    .flatMap(({ args: [, k, v] }, l) => [[k, `K${l}`], [v, `V${l}`]]));
  return fn;
}
//#endregion
//#region adding
// the same network for one new row. Where the first one computes all
// keys, this one appends its own to those that were kept
function adding(all, T = X.N) {
  const names = [...all.keep.values()], keep = new Map();
  const fn = Net.module().fn('add', ['x', ...names], (b, x, ...kept) => {
    const now = new Map([[all.params[0], x]]);
    for (const v of all.values()) {
      if (v.is('ret')) continue;
      const args = v.args.map((a) => now.get(a));
      let y = v.is('weight') ? b.weight({ value: v.value })
        : b[v.kind](...args, v.attrs);
      if (all.keep.has(v)) {
        const old = kept[names.indexOf(all.keep.get(v))];
        keep.set(old, all.keep.get(v));
        y = b.append(old, y);
        keep.set(y, all.keep.get(v));       // the same memory as old
      }
      now.set(v, y);
    }
    b.ret(now.get(I.resultOf(all)));
  });
  fn.meta = { inputs: [[1, X.D], ...names.map(() => [T, X.D])],
    output: [1, X.V] };
  fn.dims = D.infer(fn, [[1, X.D], ...names.map(() => [D.T, X.D])]);
  return Object.assign(fn, { keep });
}
//#endregion
// kernels: nothing is fused into attention or into append, or taken out of them
const alone = (k) => k.of.some((v) => v.is('attend') || v.is('append')), kernelsOf = (fn) => { const f = F.fuse(F.kernelsOf(fn), (p, c, users) => !alone(p) && !alone(c) && !fn.keep.has(p.out) && F.POLICY.once(p, c, users)); return Object.assign(f.map(F.canonical), { result: f.result, types: f.types }); };
//#region choose
// the two operations that have a kernel of their own
const choose = (usual) => (k) => {
  const [v] = k.of, only = k.shapes.y[0] === 1;
  if (v.is('attend')) return { name: 'attention', parts: [{
    key: `attention ${only}`, wasm: () => A.kernel({ only }),
    args: ['y', 'a', 'b', 'e', 'T'] }] };
  if (v.is('append')) return { name: 'append', parts: [{ d: k.d,
    schedule: 'i jj:16 j:vector', last: 'i' }] };
  return usual(k);
};
//#endregion
// blocks for one program. Kept values are blocks of kind 'state': they have a name and no place in the arena
function program(fn, shared, how = O.usual) {
  const kernels = kernelsOf(fn), blocks = [], where = new Map(), named = new Map(), spot = (bytes, what) => blocks.push({ type: 'f32', numbers: bytes / 4, bytes: Math.ceil(bytes / 64) * 64, kind: 'tensor', ...what }) - 1, state = (v) => { const n = fn.keep.get(v); if (!named.has(n)) named.set(n, spot(4 * X.N * X.D, { kind: 'state', name: n })); return named.get(n); }, types = kernels.types;
  fn.params.forEach((p, i) => where.set(p, i ? state(p) : spot(4 * size(types.get(p)), { kind: 'input', name: 'input' }))); const calls = [];
  kernels.forEach((k, i) => { const names = { y: null }; for (const [n, v] of Object.entries(k.ins)) { if (!where.has(v)) where.set(v, spot(4 * v.value.data.length, { kind: 'weight', name: v.ref, data: v.value.data })); names[n] = where.get(v); } where.set(k.out, fn.keep.has(k.out) ? state(k.out) : spot(4 * size(k.shapes.y), { name: `result of kernel ${i + 1}` })); names.y = where.get(k.out); for (const q of O.callsOf(k, choose(how)(k), names, spot, shared.cache)) { let n = shared.number.get(q.bytes); if (n === undefined) { n = shared.table.length; shared.number.set(q.bytes, n); shared.table.push(q.bytes); } calls.push({ ...q, bytes: undefined, kernel: n, step: i }); } });
  return { fn, blocks, calls, kernels: shared.table, input: where.get(fn.params[0]), output: where.get(kernels.result) };
}
/** both programs, with weights and kernels in common; how: the choice for ordinary kernels, one for each program */
function build({ read = O.usual, add = O.usual } = {}) { const shared = { cache: new KernelCache(), table: [], number: new Map() }, all = reading(), one = adding(all); return { read: program(all, shared, read), add: program(one, shared, add), table: shared.table, max: X.N }; }
//#region engine
// one memory: weights, the arena, and after them the keys and values
// of every text, 1 KB for each character it may have
function engine(built) {
  const parts = [built.read, built.add];
  const plans = parts.map((p) => M.planOf({ ...p, blocks: p.blocks.map(
    (b) => (b.kind === 'state' ? { ...b, kind: 'weight', bytes: 0 } : b)) }));
  let end = 64;
  const weightAt = new Map();                 // each tensor once
  for (const { blocks } of parts) for (const b of blocks)
    if (b.data && !weightAt.has(b.data)) {
      weightAt.set(b.data, end);
      end += b.bytes;
    }
  const arena = end, weights = end - 64;
  end += Math.max(...plans.map((p) => p.arena));
  const memory = memoryFor(end);
  for (const [data, at] of weightAt)
    new Float32Array(memory.buffer, at, data.length).set(data);
  const kernels = built.table.map((k) => E.instantiate(k, memory));
  return { ...built, parts, plans, weightAt, arena, weights, memory,
    kernels, end, arenaBytes: end - arena };
}
//#endregion
//#region place
// where block b of program i is, for one text. kept: the address of
// each of its four matrices with keys and values
function place(e, kept, i, b) {
  const { data, name } = e.parts[i].blocks[b], plan = e.plans[i];
  if (data) return e.weightAt.get(data);  // a weight: for all texts
  if (name in kept) return kept[name];    // persistent: for this text
  return e.arena + plan.at[b] - plan.base;      // for this step only
}
//#endregion
//#region session
// one text. Its keys and values stay where they are between two calls
function session(e) {
  const names = [...e.read.fn.keep.values()], each = 4 * X.N * X.D;
  const kept = Object.fromEntries(names.map((n, i) =>
    [n, e.end + i * each]));
  e.end += names.length * each;
  const more = e.end - e.memory.buffer.byteLength;
  if (more > 0) e.memory.grow(Math.ceil(more / 65536));
  const [read, add] = e.parts.map((p, i) => ({
    x: place(e, kept, i, p.input), y: place(e, kept, i, p.output),
    calls: p.calls.map((c) => {
      const a = c.args.map((q) =>
        (q === 'T' ? q : place(e, kept, i, q.block)));
      return (T) => e.kernels[c.kernel](...a.map((q) =>
        (q === 'T' ? T : q)));
    }) }));
  const run = ({ x, y, calls }, ids, first, T, row) => {
    if (T > e.max) throw new Error(`no room for more than ${e.max}`);
    X.rows(ids, new Float32Array(e.memory.buffer, x, ids.length * X.D),
      first);
    for (const call of calls) call(T);
    text.length = T;
    return new Float32Array(e.memory.buffer, y + 4 * row * X.V, X.V);
  };
  const text = { length: 0, kept,
    // the scores for the next character, after reading ids
    read: (ids) => run(read, ids, 0, ids.length, ids.length - 1),
    // and after one more character
    add: (id) => run(add, [id], text.length, text.length + 1, 0) };
  return text;
}
//#endregion
module.exports = { reading, adding, kernelsOf, program, build, engine, session };
