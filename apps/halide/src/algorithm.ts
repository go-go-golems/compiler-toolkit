import { tk } from '@go-go-golems/compiler-toolkit';
import type { ValueOf } from '@go-go-golems/compiler-toolkit';

export interface Shape { width: number; height: number }
export interface Region { x0: number; y0: number; x1: number; y1: number }
export const width = (r: Region) => r.x1 - r.x0;
export const height = (r: Region) => r.y1 - r.y0;
export const area = (r: Region) => width(r) * height(r);
export interface Kernel { horizontal: readonly number[]; vertical: readonly number[] }
interface Sample { from: string; dx: number; dy: number }
export interface Tap extends Sample { factor: number }
interface Definition { name: string; taps: readonly Tap[] }
export interface Pipeline { stages: readonly Definition[]; output: string }

/** A named read is relative to the pixel being computed. */
type Load = (sample: Sample) => number;
export const Pixel = tk.ir('pixel')
  .op('read', { attrs: { from: 'str', dx: 'int', dy: 'int' }, eval: (_, sample, read: Load) => read(sample) })
  .op('scale', { args: 1, attrs: { factor: 'i32' }, eval: ([x], {factor}) => x*factor })
  .op('add', { args: 2, eval: ([a,b]) => a+b });
export type Expr = ValueOf<typeof Pixel>;

function separable({ horizontal, vertical }: Kernel): Pipeline {
  return {
    stages: [
      { name:'P', taps:horizontal.map((factor, dx) => ({ from:'input', dx, dy:0, factor })) },
      { name:'F', taps:vertical.map((factor, dy) => ({ from:'P', dx:0, dy, factor })) },
    ],
    output:'F',
  };
}

interface Magnitude { bound: number; unsigned: boolean }
export interface Stage extends Magnitude {
  name: string;
  expr: Expr;
  buffer: typeof Uint16Array | typeof Int32Array;
}

function expression({name, taps}: Definition, limits: Map<string, Magnitude>): Stage {
  if (!taps.length) throw new RangeError('expected a nonempty filter at ' + name);
  const b = Pixel.builder();
  let bound = 0, unsigned = true;
  const terms: Expr[] = taps.map(({from, dx, dy, factor}) => {
    if ((factor | 0) !== factor) throw new RangeError('expected i32 coefficients');
    if (!Number.isSafeInteger(dx) || !Number.isSafeInteger(dy)) throw new RangeError('expected integer offsets');
    const source = limits.get(from)!;
    bound += source.bound * Math.abs(factor);
    if (bound > 0x7fffffff) throw new RangeError('filter exceeds signed 32-bit bound at ' + name);
    if (factor < 0 || !source.unsigned) unsigned = false;
    const read = b.read({from,dx,dy});
    return factor === 1 ? read : b.scale(read, {factor});
  });
  // Pairwise addition keeps expression depth logarithmic for wide filters.
  while (terms.length > 1) {
    const half = Math.ceil(terms.length/2);
    for (let i=0; i<half; i++)
      terms[i] = 2*i+1 < terms.length ? b.add(terms[2*i], terms[2*i+1]) : terms[2*i];
    terms.length = half;
  }
  return { name, expr:terms[0], bound, unsigned, buffer:unsigned && bound<=65535 ? Uint16Array : Int32Array };
}

/** Resolve producers first. Validate unused definitions, but schedule only the output's dependencies. */
export function algorithm(kernel: Kernel | Pipeline) {
  const pipeline = 'stages' in kernel ? kernel : separable(kernel);
  const defs = new Map<string, Definition>();
  for (const def of pipeline.stages) {
    if (def.name === 'input' || defs.has(def.name)) throw new Error('duplicate image name ' + def.name);
    defs.set(def.name, def);
  }
  const limits = new Map<string, Magnitude>([['input', {bound:255, unsigned:true}]]);
  const active = new Set<string>();
  const stages: Stage[] = [];
  function visit(name: string) {
    if (limits.has(name)) return;
    if (active.has(name)) throw new Error('cycle at ' + name);
    const def = defs.get(name);
    if (!def) throw new Error('unknown image ' + name);
    active.add(name);
    for (const tap of def.taps) visit(tap.from);
    const stage = expression(def, limits);
    stages.push(stage);
    limits.set(name, stage);
    active.delete(name);
  }
  if (pipeline.output === 'input') throw new Error('expected an output stage');
  visit(pipeline.output);
  const count = stages.length;
  for (const name of defs.keys()) visit(name);
  stages.length = count;
  const result = stages[count-1];
  return { stages, result, output:result.buffer };
}

export type Algorithm = ReturnType<typeof algorithm>;

/** Demands from all readers of a stage must be accumulated before visiting its reads. */
export function domain(def: Algorithm, shape: Shape) {
  const { width, height } = shape;
  if (![width,height].every(n => Number.isSafeInteger(n) && n > 0))
    throw new RangeError('expected positive integer dimensions');
  const output = {x0:0, y0:0, x1:width, y1:height};
  const regions = new Map<string, Region>([[def.result.name, output]]);
  for (let i=def.stages.length-1; i>=0; i--) {
    const stage = def.stages[i], r = regions.get(stage.name)!;
    // Every op evaluates all its arguments, even a read scaled by zero.
    Pixel.eval(stage.expr, ({from,dx,dy}: Sample) => {
      const x0 = r.x0+dx, y0 = r.y0+dy, x1 = r.x1+dx, y1 = r.y1+dy;
      if (![x0,y0,x1,y1].every(Number.isSafeInteger)) throw new RangeError('inexact image offset at ' + from);
      const prev = regions.get(from);
      regions.set(from, prev ? {
        x0: Math.min(prev.x0,x0), y0: Math.min(prev.y0,y0),
        x1: Math.max(prev.x1,x1), y1: Math.max(prev.y1,y1),
      } : { x0, y0, x1, y1 });
      return 0;
    });
  }
  for (const [name, r] of regions) {
    if (!Number.isSafeInteger(area(r))) throw new RangeError('image size is not exact at ' + name);
  }
  return { output, input:regions.get('input')!, regions };
}
export type Bounds = ReturnType<typeof domain>;

/** Rebase a read onto the packed source, avoiding negative remainder at a ring boundary. */
export function local(bounds: Bounds, name: string, {from,dx,dy}: Sample) {
  const r = bounds.regions.get(name)!, source = bounds.regions.get(from)!;
  return { dx:r.x0+dx-source.x0, dy:r.y0+dy-source.y0 };
}
