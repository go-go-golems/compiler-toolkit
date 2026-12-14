import { tk } from '@go-go-golems/compiler-toolkit';
import type { ValueOf } from '@go-go-golems/compiler-toolkit';

/** A read is relative to the pixel being computed. The caller binds its source. */
type Load = (dx: number, dy: number) => number;
export const Pixel = tk.ir('pixel')
  .op('read', { attrs: { dx: 'int', dy: 'int' }, eval: (_, {dx,dy}, read: Load) => read(dx,dy) })
  .op('add', { args: 2, eval: ([a,b]) => a+b });
export type Expr = ValueOf<typeof Pixel>;
export interface Shape { width: number; height: number }
export interface Region { x0: number; y0: number; x1: number; y1: number }

export function boxSum() {
  const b = Pixel.builder();
  function sum(dx: number, dy: number) {
    return b.add(b.add(b.read({dx:0,dy:0}), b.read({dx,dy})), b.read({dx:2*dx,dy:2*dy}));
  }
  return { producer: sum(1,0), consumer: sum(0,1) };
}

/** Union the source rectangles needed for a half-open output rectangle. */
export function inferRegion(e: Expr, out: Region): Region {
  if (e.kind === 'read') {
    const {dx,dy} = e.attrs;
    return {x0: out.x0+dx, x1: out.x1+dx, y0: out.y0+dy, y1: out.y1+dy};
  }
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
