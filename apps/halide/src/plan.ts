import { height, width } from './algorithm.ts';
import type { Algorithm, Bounds, Stage } from './algorithm.ts';

export type Schedule =
  | { kind:'inline' }
  | (({ kind:'root' } | { kind:'rolling' } | { kind:'strip'; rows:number }) & { inline?:readonly string[] });

/** All loop coordinates are relative to the lower corner of the corresponding region. */
export interface Slot {
  stage: Stage;
  width: number;
  rows: number;  // zero for an inlined definition
  halo: number;  // extra rows demanded beyond the final image height
}
interface Fill { slot: Slot; offset: number; rows: number }
interface Group { start: number; count: number; step: number; fills: Fill[] }

export function schedulePlan(algorithm: Algorithm, bounds: Bounds, schedule: Schedule) {
  const h = height(bounds.output);
  const requested = schedule.kind === 'strip' ? schedule.rows : schedule.kind === 'rolling' ? 1 : h;
  if (!Number.isSafeInteger(requested) || requested < 1) throw new RangeError('expected a positive strip height');
  const step = Math.min(h, requested);
  const inline = new Set(schedule.kind === 'inline' ? [] : schedule.inline);
  const slots = new Map<string, Slot>();
  let liveRows = 0, scratchBytes = 0, peakScratchElements = 0;
  for (const stage of algorithm.stages) {
    const region = bounds.regions.get(stage.name)!;
    const halo = height(region) - h;
    const out = stage === algorithm.result;
    const rows = out ? h : schedule.kind === 'inline' || inline.delete(stage.name) ? 0 : step + halo;
    slots.set(stage.name, { stage, width:width(region), rows, halo });
    if (!out) {
      liveRows += rows;
      peakScratchElements += rows * width(region);
      scratchBytes += rows * width(region) * stage.buffer.BYTES_PER_ELEMENT;
    }
  }
  if (inline.size) throw new Error('expected an intermediate to inline: ' + [...inline].join(', '));
  const groups: Group[] = [];
  function group(start: number, count: number, band: number, reuse = false) {
    if (!count) return;
    const fills: Fill[] = [];
    for (const slot of slots.values()) {
      if (!slot.rows) continue;
      // In the steady state exactly 'halo' rows survive the previous band.
      const offset = reuse ? slot.halo : 0;
      fills.push({slot, offset, rows:band + slot.halo - offset});
    }
    groups.push({ start, count, step, fills });
  }
  if (schedule.kind === 'rolling') {
    group(0, 1, 1);
    group(1, h-1, 1, true);
  } else {
    const full = Math.floor(h/step);
    group(0, full, step);
    if (h % step) group(full*step, 1, h%step);
  }
  return { algorithm, bounds, slots, groups, placement:schedule.kind, liveRows, scratchBytes, peakScratchElements };
}

export type Plan = ReturnType<typeof schedulePlan>;

export function describe(plan: Plan) {
  return plan.groups.map(({start, count, step, fills}) => {
    const body = fills.map(({slot, offset, rows}) =>
      `${slot.stage.name}[${slot.width} x ${slot.rows}] y+${offset} for ${rows}`);
    return `${count} bands from y=${start} step ${step}: ` + body.join(' -> ');
  }).join('\n');
}
