import { tk } from '@go-go-golems/compiler-toolkit';
import { Pixel, algorithm, area, domain, local, width } from './algorithm.ts';
import type { Shape, Kernel, Pipeline, Tap } from './algorithm.ts';
import { schedulePlan } from './plan.ts';
import type { Plan, Schedule, Slot } from './plan.ts';
import { lower } from './mid.ts';

export { Pixel } from './algorithm.ts';
export type { Shape, Region, Kernel, Tap, Pipeline } from './algorithm.ts';
export { describe } from './plan.ts';
export type { Plan, Schedule } from './plan.ts';
export { lower } from './mid.ts';
export { nativeSession } from './native.ts';

/** The stage graph captures descriptions, never a buffer from a particular run. */
export function compile(shape: Shape, schedule: Schedule = { kind:'inline' },
                        kernel: Kernel | Pipeline = {horizontal:[1,1,1], vertical:[1,1,1]}) {
  return tk.graph('image pipeline')
    .node('kernel', () => kernel)
    .node('algorithm', ['kernel'], algorithm)
    .node('shape', () => shape)
    .node('domain', ['algorithm', 'shape'], domain)
    .node('schedule', () => schedule)
    .node('plan', ['algorithm', 'domain', 'schedule'], schedulePlan)
    .node('mid', ['plan'], lower);
}

export function execute(plan: Plan, input: Uint8Array) {
  const { bounds, slots, groups, peakScratchElements, scratchBytes } = plan;
  if (!(input instanceof Uint8Array) || input.length !== area(bounds.input))
    throw new RangeError('wrong number of input pixels');
  const inputWidth = width(bounds.input);
  const buffers = new Map<Slot, Uint16Array | Int32Array>();
  const evaluations = new Map<string, number>();
  for (const slot of slots.values()) {
    if (slot.rows) buffers.set(slot, new slot.stage.buffer(slot.width * slot.rows));
    evaluations.set(slot.stage.name, 0);
  }
  const index = (slot: Slot, x: number, y: number) => (y % slot.rows)*slot.width+x;
  function pixel({stage}: Slot, x: number, y: number): number {
    evaluations.set(stage.name, evaluations.get(stage.name)! + 1);
    return Pixel.eval(stage.expr, (sample: Omit<Tap, 'factor'>) => {
      const {dx,dy} = local(bounds, stage.name, sample);
      const xx = x + dx, yy = y + dy;
      if (sample.from === 'input') return input[yy*inputWidth + xx];
      const source = slots.get(sample.from)!;
      return source.rows ? buffers.get(source)![index(source,xx,yy)] : pixel(source,xx,yy);
    });
  }
  for (const {start, count, step, fills} of groups) {
    for (let band=0; band<count; band++) {
      const base = start + band*step;
      for (const {slot, offset, rows} of fills) {
        const target = buffers.get(slot)!;
        for (let y=base+offset; y<base+offset+rows; y++)
          for (let x=0; x<slot.width; x++) target[index(slot,x,y)] = pixel(slot,x,y);
      }
    }
  }
  const output = buffers.get(slots.get(plan.algorithm.result.name)!)!;
  const producerEvaluations = [...evaluations.values()].reduce((a,b) => a+b) - output.length;
  return { output, producerEvaluations, evaluations, peakScratchElements, scratchBytes };
}
