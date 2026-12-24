// tactics.ts — several Wasm kernels for one matrix product. Each tactic states when it applies and emits a complete
// Mid program. All of them add the terms of an output in the order of k, starting from +0, so all of them compute the
// Tix meaning of `y[i,j] = sum(k) a[i,k] * b[k,j]` bit for bit. They differ in how they walk memory.
import type { AnyBuilder, AnyValue as V } from '@go-go-golems/compiler-toolkit';
import { tk } from '@go-go-golems/compiler-toolkit';
import { mid, MidControl, verifyMid } from '@go-go-golems/ctk-mid';
import type { MidProgram, MidType } from '@go-go-golems/ctk-mid';

export interface Problem { M: number; K: number; N: number }
export interface Tactic {
  name: string;
  supports(p: Problem): boolean;
  emit(k: Kernel): void;
}
/** What a tactic emits into: the builder, the problem and the base addresses of a, b and y. */
export interface Kernel extends Problem { b: AnyBuilder; c: MidControl; a: V; bb: V; y: V }

const lane = { offset: 0, align: 2 };
const i32 = (k: Kernel, n: number): V => k.b['i32.const'](n | 0);
const add = (k: Kernel, x: V, y: V): V => k.b['i32.add'](x, y);
const at = (k: Kernel, base: V, index: V): V => add(k, base, k.b['i32.shl'](index, i32(k, 2)));
/** row * width + column */
const cell = (k: Kernel, row: V, width: number, col: V): V => add(k, k.b['i32.mul'](row, i32(k, width)), col);
const zero = (k: Kernel): V => k.b['f32.const']({ bits: 0 });
const vec = (k: Kernel, op: 'add' | 'mul', x: V, y: V): V => k.b['v128.binop'](x, y, { shape: 'f32x4', operation: op });
const splat = (k: Kernel, x: V): V => k.b['v128.splat'](x, { shape: 'f32x4' });

/** A counted loop from `from` to `to` (constants), with values carried from one iteration to the next. */
function loop(k: Kernel, from: number, to: number, step: number, init: V[], type: MidType, body: (i: V, carried: readonly V[]) => V[]): readonly V[] {
  if (from >= to) return init;
  const { c } = k;
  const head = c.label('loop', ['i32', ...init.map(() => type)]), done = c.label('done', init.map(() => type));
  c.goto(head, i32(k, from), ...init);
  const [i, ...carried] = c.bind(head);
  const next = body(i, carried);
  const more = add(k, i, i32(k, step));
  c.branchOut(k.b['i32.ge_u'](more, i32(k, to)), done, ...next);
  c.goto(head, more, ...next);
  return c.bind(done);
}

/** One scalar output: y[i,j]. The edges of the tiled kernels use it too. */
function dot(k: Kernel, i: V, j: V): void {
  const { b } = k;
  const [sum] = loop(k, 0, k.K, 1, [zero(k)], 'f32', (t, [acc]) => [
    b['f32.add'](acc, b['f32.mul'](b['f32.load'](at(k, k.a, cell(k, i, k.K, t)), lane), b['f32.load'](at(k, k.bb, cell(k, t, k.N, j)), lane))),
  ]);
  b['f32.store'](at(k, k.y, cell(k, i, k.N, j)), sum, lane);
}
const each = (k: Kernel, from: number, to: number, body: (i: V) => void) => loop(k, from, to, 1, [], 'i32', i => (body(i), []));

const scalar: Tactic = {
  name: 'dot',
  supports: () => true,
  emit: k => void each(k, 0, k.M, i => void each(k, 0, k.N, j => dot(k, i, j))),
};

/** Row of y += a[i,k] * row k of b: reads b in the order it is stored. */
const rows: Tactic = {
  name: 'rows-simd',
  supports: p => p.N >= 4,
  emit(k) {
    const { b } = k, whole = k.N & ~3;
    each(k, 0, k.M, i => {
      each(k, 0, k.N, j => b['f32.store'](at(k, k.y, cell(k, i, k.N, j)), zero(k), lane));
      each(k, 0, k.K, t => {
        const x = b['f32.load'](at(k, k.a, cell(k, i, k.K, t)), lane), xs = splat(k, x);
        loop(k, 0, whole, 4, [], 'i32', j => {
          const to = at(k, k.y, cell(k, i, k.N, j));
          b['v128.store'](to, vec(k, 'add', b['v128.load'](to, lane), vec(k, 'mul', xs, b['v128.load'](at(k, k.bb, cell(k, t, k.N, j)), lane))), lane);
          return [];
        });
        each(k, whole, k.N, j => {
          const to = at(k, k.y, cell(k, i, k.N, j));
          b['f32.store'](to, b['f32.add'](b['f32.load'](to, lane), b['f32.mul'](x, b['f32.load'](at(k, k.bb, cell(k, t, k.N, j)), lane))), lane);
        });
      });
    });
  },
};

/** R rows by 4·C columns of y stay in vector registers for the whole sum over k. */
function tile(R: number, C: number): Tactic {
  return {
    name: `tile-${R}x${4 * C}`,
    supports: p => p.M >= R && p.N >= 4 * C,
    emit(k) {
      const { b } = k, W = 4 * C, m = k.M - (k.M % R), n = k.N - (k.N % W);
      loop(k, 0, m, R, [], 'i32', i => {
        const row = Array.from({ length: R }, (_, r) => add(k, i, i32(k, r)));
        loop(k, 0, n, W, [], 'i32', j => {
          const start = Array.from({ length: R * C }, () => splat(k, zero(k)));
          const sums = loop(k, 0, k.K, 1, start, 'v128', (t, acc) => {
            const from = at(k, k.bb, cell(k, t, k.N, j));
            const bs = Array.from({ length: C }, (_, v) => b['v128.load'](from, { offset: 16 * v, align: 2 }));
            return row.flatMap((ir, r) => {
              const x = splat(k, b['f32.load'](at(k, k.a, cell(k, ir, k.K, t)), lane));
              return bs.map((bv, v) => vec(k, 'add', acc[r * C + v], vec(k, 'mul', x, bv)));
            });
          });
          row.forEach((ir, r) => {
            const to = at(k, k.y, cell(k, ir, k.N, j));
            for (let v = 0; v < C; v++) b['v128.store'](to, sums[r * C + v], { offset: 16 * v, align: 2 });
          });
          return [];
        });
        for (const ir of row) each(k, n, k.N, j => dot(k, ir, j));
        return [];
      });
      each(k, m, k.M, i => void each(k, 0, k.N, j => dot(k, i, j)));
    },
  };
}

export const tactics: readonly Tactic[] = [scalar, rows, tile(1, 1), tile(1, 4), tile(4, 1), tile(4, 2), tile(2, 4)];

/** The Mid program of one tactic: `matmul(a, b, y)` over an exported memory of the needed size. */
export function lower(t: Tactic, p: Problem): MidProgram {
  const bytes = 4 * (p.M * p.K + p.K * p.N + p.M * p.N) + 64;
  const pages = Math.ceil(bytes / 65536) + 1;
  const m = mid.program({ mems: [{ limits: { min: pages, max: pages } }], exports: [{ name: 'memory', kind: 'memory', index: 0 }] });
  const f = m.declare('matmul', ['i32', 'i32', 'i32'], []);
  m.define(f, (b, a, bb, y) => {
    const c = new MidControl(b);
    t.emit({ ...p, b, c, a, bb, y });
    c.ret();
  });
  m.exportFunction('matmul', f);
  const program = m.finish();
  program.ir.apply(tk.std.verifySSA);
  program.ir.apply(verifyMid);
  return program;
}
