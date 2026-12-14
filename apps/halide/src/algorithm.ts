import { tk } from '@go-go-golems/compiler-toolkit';
import type { ValueOf } from '@go-go-golems/compiler-toolkit';

/** A read is relative to the pixel being computed. The caller binds its source. */
type Load = (dx: number, dy: number) => number;
export const Pixel = tk.ir('pixel')
  .op('read', { attrs: { dx: 'int', dy: 'int' }, eval: (_, {dx,dy}, read: Load) => read(dx,dy) })
  .op('scale', { args: 1, attrs: { factor: 'i32' }, eval: ([x], {factor}) => x*factor })
  .op('add', { args: 2, eval: ([a,b]) => a+b });
export type Expr = ValueOf<typeof Pixel>;
export interface Shape { width: number; height: number }
export interface Region { x0: number; y0: number; x1: number; y1: number }

export interface Kernel {
  horizontal: readonly number[];
  vertical: readonly number[];
}

/** Derive storage widths from a conservative bound on every partial sum. */
export function separable(kernel: Kernel) {
  const b = Pixel.builder();
  function axis(weights: readonly number[], horizontal: boolean, max: number, unsigned: boolean) {
    if (!weights.length) throw new RangeError('expected a nonempty filter');
    let bound = 0;
    const taps: Expr[] = weights.map((factor,i) => {
      if ((factor | 0) !== factor) throw new RangeError('expected i32 coefficients');
      bound += max * Math.abs(factor);
      if (bound > 0x7fffffff) throw new RangeError('filter exceeds signed 32-bit bound');
      if (factor < 0) unsigned = false;
      const read = b.read({dx: horizontal ? i : 0, dy: horizontal ? 0 : i});
      return factor === 1 ? read : b.scale(read, {factor});
    });
    // Pairwise addition keeps the expression depth logarithmic for wide filters.
    while (taps.length > 1) {
      const half = Math.ceil(taps.length/2);
      for (let i=0; i<half; i++)
        taps[i] = 2*i+1 < taps.length ? b.add(taps[2*i], taps[2*i+1]) : taps[2*i];
      taps.length = half;
    }
    return { expr:taps[0], bound, unsigned, buffer:unsigned && bound<=65535 ? Uint16Array : Int32Array };
  }
  const x = axis(kernel.horizontal, true, 255, true);
  const y = axis(kernel.vertical, false, x.bound, x.unsigned);
  return { producer:x.expr, consumer:y.expr, scratch:x.buffer, output:y.buffer };
}

export function boxSum() {
  return separable({horizontal:[1,1,1], vertical:[1,1,1]});
}

/** Union the source rectangles needed for a half-open output rectangle. */
export function inferRegion(e: Expr, out: Region): Region {
  if (e.kind === 'read') {
    const {dx,dy} = e.attrs;
    return {x0: out.x0+dx, x1: out.x1+dx, y0: out.y0+dy, y1: out.y1+dy};
  }
  if (e.kind === 'scale') return inferRegion(e.arg(0), out);
  const a = inferRegion(e.arg(0), out), b = inferRegion(e.arg(1), out);
  return {x0: Math.min(a.x0,b.x0), y0: Math.min(a.y0,b.y0),
          x1: Math.max(a.x1,b.x1), y1: Math.max(a.y1,b.y1)};
}

export function domain(def: ReturnType<typeof boxSum>, shape: Shape) {
  const { width, height } = shape;
  if (![width,height].every(n => Number.isSafeInteger(n) && n > 0))
    throw new RangeError('expected positive integer dimensions');
  const output = {x0:0, y0:0, x1:width, y1:height};
  const producer = inferRegion(def.consumer, output);
  const input = inferRegion(def.producer, producer);
  if (!Number.isSafeInteger(input.x1 * input.y1)) throw new RangeError('input size is not exact');
  return { output, producer, input };
}
