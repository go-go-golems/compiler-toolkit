// policy.ts — what the scheduler decides by. One default, and a model of how the gate schedules today (tools/gate:
// every run its own scheduler, a host's slots as the only coordination, a whole-tree cache key).

import type { Policy } from './types.ts';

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
  attachInFlight: false,
  itemEvidence: false,
  slots: true,
  maxInfraRetries: 0,
  retryTimeout: false,
  suspectAfter: 1_000_000,
};

export function policy(over: Partial<Policy> = {}): Policy {
  return { ...DEFAULT, ...over, rank: { ...DEFAULT.rank, ...over.rank }, preempt: { ...DEFAULT.preempt, ...over.preempt }, headroom: { ...DEFAULT.headroom, ...over.headroom } };
}
