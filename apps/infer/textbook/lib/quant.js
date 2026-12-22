// lib/quant.js: eight-bit numbers with a scale. Two operations for the IR, scales from observed values, and a pass that puts
// them into a network.
const I = require('book:lib/ir4'), N = require('book:lib/notation'), { roundEven } = require('book:lib/formats'), { tensor, size } = require('book:lib/tensor'), E7 = require('book:lib/engine7'), R = require('book:lib/rewrite'), F = require('book:lib/fuse');
const { Net, MEANING, TYPE } = I;
//#region quantize
const limit = (bits) => 2 ** (bits - 1) - 1;            // 127 for 8 bits
const clip = (x, top) => Math.max(-top, Math.min(top, x));
// real number → whole number, and back
const quantize = (x, scale, bits = 8) =>
  clip(roundEven(x / scale), limit(bits));
const dequantize = (q, scale) => q * scale;
//#endregion
//#region ops
Net.op('quantize', { args: 2, attrs: { bits: 'int', axis: 'any' } })
  .op('dequantize', { args: 2, attrs: { axis: 'any' } });
// a scale is one number, or one per index of a dimension, the axis
const scaleAt = (s, index, axis) =>
  s.data[axis === null ? 0 : index[axis]];
MEANING.quantize = ([x, s], { bits, axis }) => I.fill(x.shape,
  (i) => quantize(I.at(x, i), scaleAt(s, i, axis), bits));
MEANING.dequantize = ([q, s], { axis }) => I.fill(q.shape,
  (i) => dequantize(I.at(q, i), scaleAt(s, i, axis)));
//#endregion
const scaleType = ([x, s], { axis }) => { if (size(s) !== (axis === null ? 1 : x[axis])) throw new Error(`${size(s)} scales for [${x}]${axis === null ? '' : `, axis ${axis}`}`); return x; }; TYPE.quantize = TYPE.dequantize = scaleType;
//#region types
// what the elements of a value are: whole numbers after quantize,
// real ones otherwise
I.ELEMENT.quantize = (v) => `i${v.bits}`;
I.ELEMENT.weight = (v) =>
  (v.value.data instanceof Int8Array ? 'i8' : 'f32');
for (const kind of ['transpose', 'reshape', 'relu'])    // keep them
  I.ELEMENT[kind] = (v) => I.elementOf(v.arg(0));
//#endregion
// whole numbers where real ones belong, or the other way round
function verifyElements(fn) {
  for (const v of fn.values()) {
    if (['ret', 'transpose', 'reshape', 'relu'].includes(v.kind)) continue;
    v.args.forEach((a, i) => {
      const e = I.elementOf(a), whole = v.is('dequantize') && i === 0;
      if (whole !== e.startsWith('i'))
        throw new Error(`${v.ref} = ${v.kind} takes ${e} as input ${i}`);
    });
  }
}
const line = (f) => ([a, s], shape, { bits, axis }, names) => { const v = names(shape.length), at = v.map((n, d) => (a[d] === 1 ? '0' : n)).join(','); return `y[${v.join(',')}] = ${f(`a[${at}]`, `b[${s.length ? (axis === null || size(s) === 1 ? s.map(() => 0).join(',') : v[axis]) : ''}]`, limit(bits ?? 8))}`; };
N.MORE.quantize = line((a, s, top) => `max(min(round(${a} / ${s}), ${top}), -${top})`); N.MORE.dequantize = line((a, s) => `${a} * ${s}`);
//#region histogram
// how often each size of number occurs: |x| in bins of equal width
function histogram(arrays, bins = 2048) {
  let max = 0;
  for (const a of arrays) for (const x of a) max = Math.max(max, Math.abs(x));
  const count = new Float64Array(bins), width = max / bins || 1;
  for (const a of arrays)
    for (const x of a)
      count[Math.min(bins - 1, Math.floor(Math.abs(x) / width))]++;
  return { count, width, max };
}
//#endregion
//#region calibrate
// three ways to choose the largest number that is represented exactly
const CALIBRATE = {
  max: (h) => h.max,
  // leave out the largest 0.01 %
  percentile: (h, bits, p = 0.9999) => {
    const all = h.count.reduce((a, b) => a + b, 0);
    let seen = 0, i = 0;
    while (seen < p * all) seen += h.count[i++];
    return i * h.width;
  },
  // the range with the smallest mean squared error
  mse: (h, bits) => {
    let best = Infinity, range = h.max;
    for (let k = 20; k <= 100; k++) {
      const r = h.max * k / 100, e = error(h, r / limit(bits), bits);
      if (e < best) { best = e; range = r; }
    }
    return range;
  },
};
// the mean squared error of a scale, for numbers with this histogram
function error(h, scale, bits) {
  let sum = 0, all = 0;
  h.count.forEach((n, i) => {
    if (!n) return;
    const x = (i + 0.5) * h.width;
    sum += n * (x - quantize(x, scale, bits) * scale) ** 2;
    all += n;
  });
  return sum / all;
}
//#endregion
const heavy = (v) => v.is('conv') || v.is('matmul'), scalar = (x) => tensor([], Float32Array.of(x));
// the picture inputs of the convolutions and matrix products
const inputsOf = (fn) => [...new Set(fn.values().filter(heavy).map((v) => (v.arg(0).is('transpose') || v.arg(0).is('reshape') ? v.arg(0).arg(0) : v.arg(0))))];
//#region observe
// run some pictures and look at the inputs of the heavy operations
function observe(fn, pictures) {
  const run = E7.build(fn, { policy: 'none' }), values = inputsOf(fn);
  const seen = new Map(values.map((v) => [v, []]));
  for (const x of pictures) {
    run(x);
    for (const v of values)
      seen.get(v).push(new Float32Array(run.memory.buffer,
        run.place.get(v), size(I.shapeOf(v))).slice());
  }
  return new Map([...seen].map(([v, a]) => [v, histogram(a)]));
}
//#endregion
//#region weightScales
// one scale for all weights, or one per output channel
function weightScales(w, axis, bits) {
  const max = new Float64Array(axis === null ? 1 : w.shape[axis]);
  I.each(w.shape, (i) => {
    const k = axis === null ? 0 : i[axis];
    max[k] = Math.max(max[k], Math.abs(I.at(w, i)));
  });
  return tensor(axis === null ? [] : [max.length],
    Float32Array.from(max, (m) => (m || 1) / limit(bits)));
}
//#endregion
//#region through
// round x: turn it into whole numbers and back
const through = (b) => (x, scale, bits, axis = null) =>
  b.dequantize(b.quantize(x, scale, { bits, axis }), scale, { axis });
//#endregion
// a copy of the network in which chosen tensors pass through
// quantize and dequantize. scales: value → { scale, bits };
// weights(v) → { bits, axis } for a heavy operation, or null
function insert(fn, scales, weights) {
  const out = Net.module().fn(fn.name, fn.params.map((p) => p.name ?? 'x'),
    (b, ...params) => {
      const now = new Map(fn.params.map((p, i) => [p, params[i]]));
      const pass = through(b);
      for (const v of fn.values()) {
        const args = v.args.map((a) => now.get(a));
        if (v.is('ret')) { b.ret(...args); continue; }
        const w = heavy(v) && weights(v);
        if (w) args[1] = pass(args[1], b.weight({
          value: weightScales(v.arg(1).value, w.axis, w.bits) }),
        w.bits, w.axis);
        let made = b[v.kind](...args, ...attrsOf(v));
        const q = scales.get(v);
        if (q) made = pass(made, b.weight({ value: scalar(q.scale) }),
          q.bits);
        now.set(v, made);
      }
    });
  out.meta = { ...fn.meta };
  return out;
}
const attrsOf = (v) => (Object.keys(v.attrs).length ? [v.attrs] : []), axisOf = (v, per) => (per ? (v.is('conv') ? 0 : 1) : null);
// the bits of the input and of the weights, for each heavy operation. each: a list with one entry per operation, a number for
// both or [input, weights]; 32 or null leaves something as it is
function bitsFor(ops, { bits, weightBits, skip, each }) {
  return ops.map((v, i) => { const e = each ? each[i] : skip.includes(i) ? null : [bits, weightBits], [x, w] = Array.isArray(e) ? e : [e, e]; return { x: x && x < 32 ? x : null, w: w && w < 32 ? w : null }; });
}
/** options: { bits, weightBits, method: 'max' | 'percentile' | 'mse', perChannel, skip: [index of heavy operation], seen: observe(…), each, fold: also round the weights now } */
function quantized(fn, { bits = 8, weightBits = bits, method = 'mse', perChannel = true, skip = [], seen, each = null, fold = true }) {
  const ops = fn.values().filter(heavy), of = bitsFor(ops, { bits, weightBits, skip, each }), scales = new Map();
  ops.forEach((v, i) => {
    const x = v.arg(0).is('transpose') || v.arg(0).is('reshape') ? v.arg(0).arg(0) : v.arg(0), n = of[i].x;
    if (n && !fn.params.includes(x) && !(scales.get(x)?.bits >= n)) scales.set(x, { scale: CALIBRATE[method](seen.get(x), n) / limit(n), bits: n });
  });
  const out = insert(fn, scales, (v) => { const n = of[ops.indexOf(v)].w; return n && { bits: n, axis: axisOf(v, perChannel) }; });
  if (fold) out.apply(R.fold); out.apply(I.tk.std.dce); return Object.assign(out, { scales });
}
// how many pictures of a list [{ x, label }] get the right digit; scores: also return them
function accuracy(run, list, scores = null) { let right = 0; for (const { x, label } of list) { const y = run(x); let m = 0; for (let i = 1; i < y.length; i++) if (y[i] > y[m]) m = i; if (m === label) right++; if (scores) scores.push(Float32Array.from(y)); } return right; }
module.exports = { verifyElements, limit, clip, quantize, dequantize, histogram, CALIBRATE, error, observe, weightScales, insert, quantized, accuracy, heavy, inputsOf };
