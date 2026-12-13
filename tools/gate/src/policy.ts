// policy.ts — what the scheduler decides by. One default, and a model of how the gate schedules today (tools/gate:
// every run its own scheduler, a host's slots as the only coordination, a whole-tree cache key).
//
// The server runs REUSE (remote.ts; design §6.6, §7 phase 6): evidence and sharing keyed by the inputs' fingerprints,
// with the audit (a `pr` re-runs 5% of what it takes from another tree's evidence) and the 7-day expiry, now that its
// executor runs every suite's job enforced. SERVING, keyed by tree (design §4.3), is what it ran before. The
// simulation's scenarios run DEFAULT, the scheduler's design without the audit.

import type { Demand, HostSpec, Policy } from './types.ts';

const MIN = 60_000;

export const DEFAULT: Policy = {
  // timing holds its own resource and never waits for gate cores; a `test` is an agent waiting on an answer
  rank: { timing: 0, test: 1, checkpoint: 2, integrate: 3, pr: 3, sweep: 5, campaign: 6 },
  agingMs: 5 * MIN,
  order: 'fair',
  halfLifeMs: 10 * MIN,
  weights: {},
  backfill: true,
  preempt: { enabled: true, forRankAtMost: 3, victimsRankAtLeast: 3, afterMs: 2_000 },
  headroom: { share: 0.17, forRankAtMost: 1, windowMs: 0, fillRankAtLeast: 5 },
  keyBy: 'inputs',
  audit: { share: 0, events: [] },
  evidenceMaxAgeMs: 7 * 24 * 60 * MIN,
  attachInFlight: true,
  itemEvidence: true,
  slots: false,
  maxInfraRetries: 2,
  retryTimeout: true,
  confirmMax: 5,
  suspectAfter: 3,
  drainMs: 2 * MIN,
  probeMs: 20_000,
  budgetFill: 0.8,
  overcommit: { enabled: true, margin: 1.1, minCharge: 0.25, memShare: 0.8, memReserveKb: 4 * 1024 * 1024, pressureHigh: 0.2, pressureLow: 0.1 },
};

/** today's behaviour, as a policy: no classes, first come first served, each run for itself, runs sharing a host
 * only through its slots (two on uu, each run free to use all twelve cores), and a cache that answers only for the
 * same tree */
export const TODAY: Policy = {
  ...DEFAULT,
  rank: { timing: 0, test: 0, checkpoint: 0, integrate: 0, pr: 0, sweep: 0, campaign: 0 },
  agingMs: 0,
  order: 'fifo',
  preempt: { ...DEFAULT.preempt, enabled: false },
  headroom: { ...DEFAULT.headroom, share: 0 },
  keyBy: 'tree',
  evidenceMaxAgeMs: 0,
  attachInFlight: false,
  itemEvidence: false,
  slots: true,
  maxInfraRetries: 0,
  retryTimeout: false,
  suspectAfter: 1_000_000,
  overcommit: { ...DEFAULT.overcommit, enabled: false },
};

/** the audit while reuse across trees is new (design §6.6): a `pr` re-runs a random 5% of the required items it would
 * take from another tree's evidence */
export const AUDIT: Policy['audit'] = { share: 0.05, events: ['pr'] };

/** evidence and sharing only on identical trees: what the server ran before enforced inputs (phases 4-5) */
export const SERVING: Policy = { ...DEFAULT, keyBy: 'tree' };

/** what the server runs (design §7 phase 6): evidence and sharing across trees by declared, enforced inputs, audited */
export const REUSE: Policy = { ...DEFAULT, keyBy: 'inputs', audit: AUDIT };

export function policy(over: Partial<Policy> = {}): Policy {
  return {
    ...DEFAULT,
    ...over,
    rank: { ...DEFAULT.rank, ...over.rank },
    preempt: { ...DEFAULT.preempt, ...over.preempt },
    headroom: { ...DEFAULT.headroom, ...over.headroom },
    audit: { ...DEFAULT.audit, ...over.audit },
    overcommit: { ...DEFAULT.overcommit, ...over.overcommit },
  };
}

/** Completed proof and in-flight sharing must agree. Tree scope supplements a partial digest. */
export function workKey(d: Demand, tree: string, keyBy: Policy['keyBy']): string {
  const scope = keyBy === 'tree' || d.inputs.endsWith('?') ? tree : null;
  return JSON.stringify([d.family, d.variant, d.arch, d.inputs, scope, Object.entries(d.params ?? {}).sort()]);
}

/** what a timed job needs (design §6.4, CTK-043): one of its host's timing slots, held while it runs; while one is held
 * the host's other work is capped */
export const TIMING = 'timing';
/** what a timing request's build needs: a host with timing slots (its items run there, on its build), no slot */
export const TIMING_HOST = 'timing-host';

export function hostHas(host: HostSpec, need: string): boolean {
  return need === TIMING || need === TIMING_HOST ? !!host.timing : !!host.data?.includes(need) || host.exclusive?.[need] !== undefined;
}

/** Permanent impossibility, distinct from waiting for resources on a capable host. */
export function unrunnable(d: Demand, hosts: HostSpec[]): string | null {
  const candidates = hosts.filter(h => h.arch === d.arch);
  if (!candidates.length) return `no ${d.arch} host`;
  const needs = d.needs ?? [];
  const missing = needs.filter(n => !candidates.some(h => hostHas(h, n)));
  if (missing.length) return `no ${d.arch} host has ${missing.join(', ')}`;
  if (!candidates.some(h => needs.every(n => hostHas(h, n)))) return `no ${d.arch} host has all of ${needs.join(', ')}`;
  return null;
}
