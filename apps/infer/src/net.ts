// net.ts — the graph IR: one op per tensor operator, tensors as values. Because an operator's arguments are whole
// tensors, evaluated once, each op's `eval` is its meaning and `mod.run` is the reference interpreter.
import { tk } from '@go-go-golems/compiler-toolkit';
import type { FnOf, ModuleOf } from '@go-go-golems/compiler-toolkit';

export interface Tensor { shape: number[]; data: Float32Array | Int8Array }
const f32 = (shape: number[], at: (i: number) => number): Tensor => ({ shape, data: Float32Array.from({ length: shape.reduce((a, b) => a * b, 1) }, (_, i) => at(i)) });
const i8 = (shape: number[], at: (i: number) => number): Tensor => ({ shape, data: Int8Array.from({ length: shape.reduce((a, b) => a * b, 1) }, (_, i) => at(i)) });
const clamp = (x: number) => Math.max(-128, Math.min(127, x));
/** round half to even, as ONNX QuantizeLinear specifies */
const even = (x: number) => { const r = Math.round(x); return Math.abs(x % 1) === 0.5 && r % 2 !== 0 ? r - 1 : r; };
const flip = (t: Tensor): Tensor => {
  const [r, c] = t.shape, at = (i: number) => t.data[(i % r) * c + Math.floor(i / r)];
  return t.data instanceof Int8Array ? i8([c, r], at) : f32([c, r], at);
};
/** `add` puts one more product into the sum, in the arithmetic of the kernel. */
const product = (a: Tensor, b: Tensor, add: (sum: number, x: number, y: number) => number, out: (sum: number) => number, make: typeof f32): Tensor => {
  const [M, K] = a.shape, N = b.shape[1];
  return make([M, N], ij => { let s = 0; for (let k = 0; k < K; k++) s = add(s, a.data[Math.floor(ij / N) * K + k], b.data[k * N + ij % N]); return out(s); });
};

export const Net = tk.ir('net').use(tk.frag.cfg)
  .op('weight', { attrs: { value: 'any' }, eval: (_, { value }) => value, format: v => `weight [${v.attrs.value.shape}]` })
  .op('matmul', { args: 2, eval: ([a, b]) => product(a, b, (s, x, y) => Math.fround(s + Math.fround(x * y)), x => x, f32) })
  .op('add', { args: 2, eval: ([a, b]) => f32(a.shape, i => a.data[i] + b.data[i % b.data.length]) })
  .op('relu', { args: 1, eval: ([x]) => f32(x.shape, i => Math.max(0, x.data[i])) })
  .op('transpose', { args: 1, eval: ([x]) => flip(x) })
  .op('q', { args: 1, attrs: { scale: 'num' }, eval: ([x], { scale }) => i8(x.shape, i => clamp(even(x.data[i] / scale))) })
  .op('dq', { args: 1, attrs: { scale: 'num' }, eval: ([x], { scale }) => f32(x.shape, i => x.data[i] * scale) })
  // the integer kernel's meaning: a sum in 32-bit integers, scaled once
  .op('qmatmul', { args: 2, attrs: { scale: 'num' }, eval: ([a, b], { scale }) => product(a, b, (s, x, y) => (s + x * y) | 0, x => clamp(even(x * scale)), i8) });
export type NetFn = FnOf<typeof Net>;
export type NetModule = ModuleOf<typeof Net>;

/** Q moves toward the inputs and DQ toward the outputs through every operator that commutes with them. */
export const propagate = tk.rules('propagate', Net)
  .rule('transpose-twice').match('transpose(transpose(x))').to(({ x }) => x)
  .rule('q-before-transpose').match('q(transpose(x))').to(({ x }, b, v) => b.transpose(b.q(x, { scale: v.attrs.scale })))
  .rule('dq-after-transpose').match('transpose(d@dq(x))').to(({ x, d }, b) => b.dq(b.transpose(x), { scale: d.attrs.scale }));
/** DQ, operator, Q become one integer kernel. */
export const absorb = tk.rules('absorb', Net)
  .rule('integer-matmul').match('q(matmul(x@dq(a), y@dq(b)))')
  .to(({ a, b: c, x, y }, b, v) => b.qmatmul(a, c, { scale: x.attrs.scale * y.attrs.scale / v.attrs.scale }));
export const quantized = tk.seq(tk.pass('propagate').rules(propagate), tk.pass('absorb').rules(absorb), tk.std.dce);

/** A float graph of matmul, add and relu as one Tix function, which apps/tensor schedules and prints as CUDA. */
export function toTix(fn: NetFn, inputs: Record<string, string[]>): string {
  const params: string[] = [], body: string[] = [], names = new Map<unknown, string>(), dims = new Map<string, string[]>();
  let n = 0;
  const param = (v: any, name: string, d: string[]) => { names.set(v, name); dims.set(name, d); params.push(`${name}: f32[${d}]`); };
  for (const p of fn.params) param(p, p.name!, inputs[p.name!]);
  for (const v of fn.values()) {
    if (v.is('weight')) { const w = v.attrs.value as Tensor; param(v, 'w' + n++, w.shape.map(String)); continue; }
    if (v.is('ret')) return `fn ${fn.name}(${params.join(', ')}): f32[${dims.get(names.get(v.arg(0))!)}] {\n  ${body.join('\n  ')}\n  return ${names.get(v.arg(0))};\n}\n`;
    const [a, b] = v.args.map(x => names.get(x)!), name = 't' + n++, [r, c] = dims.get(a)!;
    names.set(v, name);
    if (v.is('matmul')) { dims.set(name, [r, dims.get(b)![1]]); body.push(`${name}[i,j] = sum(k) ${a}[i,k] * ${b}[k,j];`); }
    else if (v.is('add')) { dims.set(name, [r, c]); body.push(`${name}[i,j] = ${a}[i,j] + ${b}[j];`); }
    else if (v.is('relu')) { dims.set(name, [r, c]); body.push(`${name}[i,j] = max(${a}[i,j], 0);`); }
    else throw Error('no Tix form for ' + v.kind);
  }
  throw Error('no result');
}

export interface Slot { name: string; bytes: number; from: number; to: number; offset: number }
/** Greedy by size (Pisarchyk and Lee): place the largest tensor first, at the lowest offset free for its lifetime. */
export function plan(values: Omit<Slot, 'offset'>[]) {
  const placed: Slot[] = [];
  for (const v of [...values].sort((a, b) => b.bytes - a.bytes)) {
    let offset = 0;
    for (const p of placed.filter(p => p.from <= v.to && v.from <= p.to).sort((a, b) => a.offset - b.offset)) {
      if (offset + v.bytes <= p.offset) break;
      offset = Math.max(offset, p.offset + p.bytes);
    }
    placed.push({ ...v, offset });
  }
  const steps = Math.max(...values.map(v => v.to));
  const bound = Math.max(...Array.from({ length: steps + 1 }, (_, t) => values.filter(v => v.from <= t && t <= v.to).reduce((n, v) => n + v.bytes, 0)));
  return { placed, peak: Math.max(...placed.map(p => p.offset + p.bytes)), naive: values.reduce((n, v) => n + v.bytes, 0), bound };
}
