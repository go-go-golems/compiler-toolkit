// index.ts — every scenario, in the order the report shows them.

import type { Scenario } from '../kit.ts';
import { mergeDay } from './day.ts';
import { phase4c } from './phase4c.ts';
import { failFast, flaky, hostLost, hung, nowhereToRun, restart, sickHost, slowNotHung } from './failures.ts';
import { armBottleneck, campaignInTheGaps, noClassStarves, sweepYields, waitingOnAnAnswer, wideJob } from './fairness.ts';
import { buildOnce, exclusive, secondHost } from './resources.ts';
import { audit, undeclaredInput } from './inputs.ts';
import { evidenceReuse, partialOverlap, sameWorkTwice, smallChangePr, supersede } from './sharing.ts';
import { combinedPr, quietTiming } from './timing.ts';

export const GROUPS: { title: string; about: string; scenarios: Scenario[] }[] = [
  { title: 'Work that need not run', about: 'Evidence from earlier, jobs another request already asked for, and requests nobody waits for any more.', scenarios: [evidenceReuse, smallChangePr, sameWorkTwice, partialOverlap, supersede] },
  { title: 'Who waits, and how long', about: 'Ranks, fair queueing, spare cores, backfilling, preemption and aging.', scenarios: [waitingOnAnAnswer, wideJob, armBottleneck, sweepYields, campaignInTheGaps, noClassStarves, combinedPr] },
  { title: 'What goes wrong', about: 'Failing checks, flakes, slow and hung jobs, lost and sick hosts, missing data, and a restart of the scheduler itself.', scenarios: [failFast, flaky, slowNotHung, hung, hostLost, sickHost, nowhereToRun, restart] },
  { title: 'More than cores', about: 'Exclusive devices, data that is on one host only, machines that join, and jobs in order.', scenarios: [exclusive, quietTiming, secondHost, buildOnce] },
  { title: 'Evidence that is safe to reuse', about: 'Reuse across trees by declared, enforced inputs: the audit, and a check that reads what it does not declare.', scenarios: [audit, undeclaredInput] },
  { title: 'All of it at once', about: 'Five agents and a campaign, and the phase 4c day of 2026-12-07, under this scheduler and under a model of today\'s gate.', scenarios: [mergeDay, phase4c] },
];

export const SCENARIOS: Scenario[] = GROUPS.flatMap(g => g.scenarios);
