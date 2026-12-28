// Pair two ordered runs of one sample kernel. Caller-owned access
// summaries describe storage before packing and after unpacking.
// CK itself has only arithmetic and the declared state transition.
import { tk } from '@go-go-golems/compiler-toolkit';

import type { Kernel } from './kernel.ts';
import type { V } from './ir.ts';
import { plan } from './levels.ts';
import { lowerSample, sampleBinding } from './lower.ts';

export interface SampleAccess {
  readonly allocation: string;
  readonly start: number;
  readonly end: number; // exclusive byte offset
  readonly mode: 'read' | 'write';
}

export interface SampleRun {
  readonly steps: number;
  readonly accesses: readonly SampleAccess[];
}

export interface SampleTrial {
  readonly axis: 'voice' | 'point';
  readonly perInstance: readonly string[];
  readonly copies: readonly [SampleRun, SampleRun];
  /** Observable effects that must remain in caller order. */
  readonly ordered: readonly string[];
  readonly packing: 'off' | 'trial' | 'estimate';
  /** All four quantities in the same units, for this pair. */
  readonly cost?: {
    readonly single: number;
    readonly pair: number;
    readonly tail: number;
    readonly setup: number;
  };
  readonly optimizeMid?: boolean;
}

function conflict(a: SampleRun, b: SampleRun) {
  for (const x of a.accesses)
    for (const y of b.accesses)
      if (x.allocation === y.allocation &&
          (x.mode === 'write' || y.mode === 'write') &&
          Math.max(x.start, y.start) < Math.min(x.end, y.end))
        return 'overlapping access to ' + x.allocation;
}

// Values in a CK step are in definition order. Each state read
// starts a new dependency, even if a prior write was constant.
function variation(k: Kernel, perInstance: ReadonlySet<string>) {
  const varying = new Set<V>();
  const p = plan(k);
  return p.values.map(v => {
    const instance = v.args.length
      ? v.args.some((x: V) => varying.has(x))
      : v.kind === 'input' ? perInstance.has(v.attrs.key)
      : v.kind !== 'const' && v.kind !== 'bool';
    if (instance) varying.add(v);
    return { ref: v.ref, op: v.kind, instance, time: p.level.get(v)! > 0 };
  });
}

function decision(k: Kernel, t: SampleTrial) {
  const [a, b] = t.copies;
  const prefix = Math.min(a.steps, b.steps);
  const tail = Math.abs(a.steps - b.steps);
  const owner = a.steps > b.steps ? 0 : 1;
  const c = t.cost;
  const estimate = c && {
    ordered: (a.steps + b.steps) * c.single,
    paired: c.setup + prefix * c.pair + tail * c.tail,
  };
  const barrier = (t.axis === 'point' && k.shape.state.length
      ? 'history carried between points' : undefined)
    ?? t.ordered[0] ?? conflict(a, b);
  const reason = barrier !== undefined ? barrier
    : t.packing === 'off' ? 'packing disabled'
    : !prefix ? 'empty common prefix'
    : t.packing === 'trial' ? undefined
    : !estimate ? 'no cost observations'
    : estimate.paired >= estimate.ordered ? 'no estimated saving'
    : undefined;
  // These spans index local steps, never positions on a mixed output.
  const pair = reason === undefined ? prefix : 0;
  const singles = pair
    ? tail ? [{ copy: owner, first: prefix, steps: tail }] : []
    : t.copies.flatMap(({ steps }, copy) =>
        steps ? [{ copy, first: 0, steps }] : []);
  return { axis: t.axis, pair, singles, estimate, reason };
}

type Decision = ReturnType<typeof decision>;

/**
 * A lazy plan over one trusted kernel and two local runs. Supply
 * immutable records, including all external accesses and effects.
 * A new trial can be installed with graph.set('trial', next).
 */
export function sampleSchedule(kernel: Kernel, trial: SampleTrial) {
  const g = tk.graph('sample schedule')
    .doc({ summary: 'Schedule two copies with caller-owned histories.' })
    .node('kernel', () => kernel)
    .node('trial', () => trial)
    .node('options', ['trial'], (t: SampleTrial) => ({
      axis: t.axis, perInstance: new Set(t.perInstance),
      optimizeMid: t.optimizeMid,
    }), {
      same: (a, b) => a.axis === b.axis && a.optimizeMid === b.optimizeMid
        && a.perInstance.size === b.perInstance.size
        && [...a.perInstance].every(key => b.perInstance.has(key)),
    })
    .node('binding', ['kernel', 'options'], sampleBinding)
    .node('variation', ['kernel', 'options'], (k, o) =>
      variation(k, o.perInstance))
    .node('decision', ['kernel', 'trial'], decision)
    // Span lengths are caller data. They affect which steps are
    // needed but never enter the code of a single step.
    .node('needPair', ['decision'], (d: Decision) => d.pair > 0,
      { same: Object.is })
    .node('needSingle', ['decision'], (d: Decision) => d.singles.length > 0,
      { same: Object.is })
    .node('pair', ['kernel', 'options', 'needPair'], (k, o, needed) =>
      needed ? lowerSample(k, o) : null)
    .node('single', ['kernel', 'options', 'needSingle'], (k, o, needed) =>
      needed ? lowerSample(k, { ...o, shape: 'f64' }) : null);
  const stages = g.stages();
  stages.get('binding').output('Slots').doc({
    summary: 'Inspect the proposed paired interface without emitting code.',
  });
  stages.get('variation').output('Dependence').doc({
    summary: 'Inspect dependence on local time and instance identity.',
  });
  stages.get('decision').output('Schedule').doc(({ fn }) => ({
    summary: 'Pair a common prefix when the caller permits it.',
    detail: fn ? 'Check effects around ' + fn : 'Choose voice or point.',
  }));
  stages.get('pair').output('Pair').doc({
    summary: 'Emit a paired step if the schedule has a common prefix.',
  });
  stages.get('single').output('Scalar').doc({
    summary: 'Emit the step for a suffix or for ordered evaluation.',
  });
  return g;
}
