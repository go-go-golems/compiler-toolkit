import { tk } from '@go-go-golems/compiler-toolkit';
import { Pixel, separable, domain, inferRegion } from './algorithm.ts';
import type { Shape, Region, Kernel } from './algorithm.ts';

export { Pixel, inferRegion } from './algorithm.ts';
export type { Shape, Region, Kernel } from './algorithm.ts';
export type Schedule = { kind: 'inline' } | { kind: 'root' } | { kind: 'rolling' } | { kind: 'strip'; rows: number };

function lower(algorithm: ReturnType<typeof separable>, bounds: ReturnType<typeof domain>, schedule: Schedule) {
  const { output } = bounds;
  const rows = schedule.kind === 'strip' ? schedule.rows : schedule.kind === 'rolling' ? 1 : output.y1;
  if (!Number.isSafeInteger(rows) || rows < 1) throw new RangeError('expected a positive strip height');
  // One full-width loop nest per strip. Generate lazily, even for height-one strips.
  function* strips() {
    let ready = 0;
    for (let y0=0; y0<output.y1; y0+=rows) {
      const consume = { ...output, y0, y1: Math.min(output.y1, y0+rows) };
      const produce = schedule.kind === 'inline' ? null : inferRegion(algorithm.consumer, consume);
      if (produce && schedule.kind === 'rolling') {
        // Only rows beyond the previous consumer's upper bound need to be filled.
        produce.y0 = ready;
        ready = produce.y1;
      }
      yield { produce, consume };
    }
  }
  const liveRows = schedule.kind === 'inline' ? 0
    : Math.min(rows,output.y1) + bounds.producer.y1 - output.y1;
  return { algorithm, bounds, rows, liveRows, placement:schedule.kind, strips };
}
export type Plan = ReturnType<typeof lower>;

/** The stage graph captures descriptions, never a buffer from a particular run. */
export function compile(shape: Shape, schedule: Schedule = { kind:'inline' }, kernel: Kernel = {horizontal:[1,1,1], vertical:[1,1,1]}) {
  return tk.graph('separable filter')
    .node('kernel', () => kernel)
    .node('algorithm', ['kernel'], separable)
    .node('shape', () => shape)
    .node('domain', ['algorithm', 'shape'], domain)
    .node('schedule', () => schedule)
    .node('plan', ['algorithm', 'domain', 'schedule'], lower);
}

function pixels(r: Region, store: (x: number, y: number) => void) {
  for (let y=r.y0; y<r.y1; y++) for (let x=r.x0; x<r.x1; x++) store(x,y);
}

export function describe(plan: Plan) {
  const rect = (r: Region) => `[${r.x0},${r.x1}) x [${r.y0},${r.y1})`;
  return Array.from(plan.strips(), ({produce,consume}) =>
    (produce ? 'fill P ' + rect(produce) : 'inline P') + ' -> write F ' + rect(consume)).join('\n');
}

export function execute(plan: Plan, input: Uint8Array) {
  const { input: source, output: target } = plan.bounds;
  if (input.length !== source.x1 * source.y1) throw new RangeError('wrong number of input pixels');
  const output = new plan.algorithm.output(target.x1 * target.y1);
  let producerEvaluations = 0;
  const width = plan.bounds.producer.x1;
  const tmp = new plan.algorithm.scratch(width * plan.liveRows);
  const peakScratchElements = tmp.length;
  const horizontal = (x: number, y: number): number => {
    producerEvaluations++;
    return Pixel.eval(plan.algorithm.producer,
      (dx: number, dy: number) => input[(y+dy)*source.x1+x+dx]);
  };
  for (const {produce,consume} of plan.strips()) {
    // Ring rows use global y. Ordinary strips reuse storage after the last read.
    let load = horizontal;
    if (produce) {
      const at = (x: number, y: number) => (y % plan.liveRows)*width + x;
      pixels(produce, (x,y) => { tmp[at(x,y)] = horizontal(x,y); });
      load = (x,y) => tmp[at(x,y)];
    }
    pixels(consume, (x,y) => {
      output[y*target.x1+x] = Pixel.eval(plan.algorithm.consumer,
        (dx: number, dy: number) => load(x+dx,y+dy));
    });
  }
  return { output, producerEvaluations, peakScratchElements };
}
