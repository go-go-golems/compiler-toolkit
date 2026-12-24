// probes.ts — small Wasm programs the textbook measures: one fused two-layer network, and three probes for the
// roofline (arithmetic with no memory, memory with no arithmetic, and a vector-times-matrix kernel that uses each
// weight R times). They are built once, by the book's build, and shipped as bytes.
import type { AnyBuilder, AnyValue as V } from '@go-go-golems/compiler-toolkit';
import { tk } from '@go-go-golems/compiler-toolkit';
import { mid, MidControl, verifyMid } from '@go-go-golems/ctk-mid';
import type { MidType } from '@go-go-golems/ctk-mid';
import { wasmBinary } from '@go-go-golems/ctk-backend/wasm';

const F = { shape: 'f32x4' } as const;
class Emit {
  readonly b: AnyBuilder; readonly c: MidControl;
  constructor(b: AnyBuilder) { this.b = b; this.c = new MidControl(b); }
  i32(n: number): V { return this.b['i32.const'](n | 0); }
  add(x: V, y: V): V { return this.b['i32.add'](x, y); }
  /** the address base + 4 · index */
  at(base: V, index: V): V { return this.add(base, this.b['i32.shl'](index, this.i32(2))); }
  zero(): V { return this.b['f32.const']({ bits: 0 }); }
  splat(x: V): V { return this.b['v128.splat'](x, F); }
  vec(op: 'add' | 'mul' | 'max', x: V, y: V): V { return this.b['v128.binop'](x, y, { ...F, operation: op }); }
  load(p: V, lane = 0): V { return this.b['v128.load'](p, { offset: 16 * lane, align: 2 }); }
  store(p: V, x: V, lane = 0): void { this.b['v128.store'](p, x, { offset: 16 * lane, align: 2 }); }
  scalar(p: V): V { return this.b['f32.load'](p, { offset: 0, align: 2 }); }
  /** for (i = 0; i < to; i += step), carrying values from one iteration to the next */
  loop(to: V, step: number, init: V[], type: MidType, body: (i: V, carried: readonly V[]) => V[]): readonly V[] {
    const { c } = this, head = c.label('loop', ['i32', ...init.map(() => type)]), done = c.label('done', init.map(() => type));
    c.goto(head, this.i32(0), ...init);
    const [i, ...carried] = c.bind(head), next = body(i, carried), more = this.add(i, this.i32(step));
    c.branchOut(this.b['i32.ge_u'](more, to), done, ...next);
    c.goto(head, more, ...next);
    return c.bind(done);
  }
}
function program(name: string, params: MidType[], pages: number, body: (e: Emit, ...args: V[]) => void): Uint8Array {
  const m = mid.program({ mems: [{ limits: { min: pages, max: pages } }], exports: [{ name: 'memory', kind: 'memory', index: 0 }] });
  const f = m.declare(name, params, []);
  m.define(f, (b, ...args) => { const e = new Emit(b); body(e, ...args as V[]); e.c.ret(); });
  m.exportFunction(name, f);
  const p = m.finish();
  p.ir.apply(tk.std.verifySSA); p.ir.apply(verifyMid);
  mid.standard.run(p.ir);
  return wasmBinary(p);
}

/** y = relu(x · W1 + b1) · W2 + b2 as one function run(x, W1, b1, W2, b2, h, y). H and N are multiples of 4: the
 *  caller pads the weights with zero columns. Sixteen columns at a time stay in registers over the whole sum. */
export const fusedMlp = (K: number, H: number, N: number) => program('run', ['i32', 'i32', 'i32', 'i32', 'i32', 'i32', 'i32'], 2, (e, x, W1, b1, W2, b2, h, y) => {
  const layer = (from: V, rows: number, W: V, bias: V, cols: number, to: V, relu: boolean) => {
    for (let j = 0; j < cols; j += 16) {
      const C = Math.min(16, cols - j) / 4, col = (p: V) => e.add(p, e.i32(4 * j));
      const sums = e.loop(e.i32(rows), 1, Array.from({ length: C }, () => e.splat(e.zero())), 'v128', (k, acc) => {
        const xk = e.splat(e.scalar(e.at(from, k))), row = e.at(col(W), e.b['i32.mul'](k, e.i32(cols)));
        return acc.map((a, v) => e.vec('add', a, e.vec('mul', xk, e.load(row, v))));
      });
      sums.forEach((s, v) => {
        const t = e.vec('add', s, e.load(col(bias), v));
        e.store(col(to), relu ? e.vec('max', t, e.splat(e.zero())) : t, v);
      });
    }
  };
  layer(x, K, W1, b1, H, h, true);
  layer(h, H, W2, b2, N, y, false);
});

/** Arithmetic only: `n` rounds of 12 independent vector multiply-then-add chains held in registers (96 FLOP a round). */
export const peak = () => program('run', ['i32', 'i32'], 1, (e, n, out) => {
  const k = e.splat(e.b['f32.const']({ bits: 0x3f7fffff })), c = e.splat(e.b['f32.const']({ bits: 0x33800000 }));
  const xs = e.loop(n, 1, Array.from({ length: 12 }, (_, i) => e.splat(e.b['f32.const']({ bits: 0x3f800000 + i }))), 'v128', (_, a) => a.map(x => e.vec('add', e.vec('mul', x, k), c)));
  e.store(out, xs.reduce((a, x) => e.vec('add', a, x)));
});

/** Memory only: add up `n` floats (a multiple of 32) starting at `p`, eight vectors a round. One FLOP per four bytes. */
export const read = (pages: number) => program('run', ['i32', 'i32', 'i32'], pages, (e, p, n, out) => {
  const xs = e.loop(n, 32, Array.from({ length: 8 }, () => e.splat(e.zero())), 'v128', (i, a) => { const q = e.at(p, i); return a.map((x, v) => e.vec('add', x, e.load(q, v))); });
  e.store(out, xs.reduce((a, x) => e.vec('add', a, x)));
});

/** Y = X · W for R rows of X at once: each weight is loaded once and used R times. X is R × K, W is K × N, Y is R × N. */
export const rows = (R: number, K: number, N: number, pages: number) => program('run', ['i32', 'i32', 'i32'], pages, (e, X, W, Y) => {
  const y = Array.from({ length: R }, (_, r) => e.add(Y, e.i32(4 * r * N)));
  e.loop(e.i32(N), 4, [], 'i32', j => { for (const q of y) e.store(e.at(q, j), e.splat(e.zero())); return []; });
  e.loop(e.i32(K), 1, [], 'i32', k => {
    const xs = y.map((_, r) => e.splat(e.scalar(e.at(e.add(X, e.i32(4 * r * K)), k)))), row = e.at(W, e.b['i32.mul'](k, e.i32(N)));
    e.loop(e.i32(N), 16, [], 'i32', j => {
      const from = e.at(row, j), to = y.map(q => e.at(q, j));
      for (let v = 0; v < 4; v++) { const w = e.load(from, v); to.forEach((p, r) => e.store(p, e.vec('add', e.load(p, v), e.vec('mul', xs[r], w)), v)); }
      return [];
    });
    return [];
  });
});
