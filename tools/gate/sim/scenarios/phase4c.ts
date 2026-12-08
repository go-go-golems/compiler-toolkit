// phase4c.ts — the phase 4c day of 2026-12-07 (CTK-029 design §2 and §8): three agents whose work became one pull
// request (#27), as it happened, and as the planner would have asked for it; each under this scheduler and under a
// model of today's gate.

import { TODAY } from '../../src/policy.ts';
import type { RequestSpec, RequestView } from '../../src/types.ts';
import { Checks, cluster, proveMain } from '../kit.ts';
import type { Scenario } from '../kit.ts';
import { MAIN, MIN, ask, defaults, edit, everything, planned } from '../model.ts';
import type { Tree } from '../model.ts';
import type { Sim } from '../sim.ts';
import { clock, numbers } from '../report.ts';

/** the three parts: what each agent's iterations edit */
const AGENTS: { who: string; task: string; units: string[]; start: number }[] = [
  { who: 'ia', task: 'inline-a64', units: ['packages/mid', 'apps/c', 'apps/wasm'], start: 0 },
  { who: 'rr', task: 'rv32-remat', units: ['packages/backend', 'apps/wasm'], start: 5_000 },
  { who: 'vz', task: 'vectorize', units: ['packages/mid', 'packages/backend', 'apps/wasm'], start: 10_000 },
];
const ITERATIONS = 4;
const THINK = 60_000;
/** the campaigns of that day: 440 programs each */
const SEEDS = 440;
/** the remat bug (92b3a67) is in rr's trees from its second edit until fixed: apps/c's resumable decoder (a test of
 * test/apps/c) and liblzma's lzma_decode (xz's round trips) fail */
const BUG_FILE = 'test/native.test.ts';

interface Day {
  sim: Sim;
  requests: RequestView[];
  /** the request that found the bug, and when */
  found?: RequestView;
  /** the combined pull request's last verdict */
  combined?: RequestView;
  /** requests below `pr`/`integrate` that asked for every default suite */
  everything: number;
}

function day(script: 'happened' | 'planned', policy: Parameters<typeof cluster>[0]): Day {
  const buggy = new Set<string>();
  const sim = cluster(policy, {
    outcome: (job, item) => {
      if (!buggy.has(job.tree)) return 'pass';
      if (job.family === 'test/apps/c' && item === BUG_FILE) return 'fail';
      if (job.family === 'realworld-rt/xz' && (item === 'run3' || item === 'run7')) return 'fail';
      return 'pass';
    },
  });
  proveMain(sim);
  const out: Day = { sim, requests: [], everything: 0 };
  const all = defaults().length;
  /** submit requests together; `done` gets their reports when all are in */
  const submit = (specs: RequestSpec[], done: (vs: RequestView[]) => void = () => {}): void => {
    const vs: RequestView[] = [];
    if (!specs.length) return done(vs);
    for (const s of specs) {
      const fams = new Set(s.demands.map(d => `${d.family}#${d.variant}`));
      if ((s.event === 'test' || s.event === 'checkpoint') && fams.size >= all) out.everything++;
      sim.submit({ ...s, supersede: false }, v => {
        vs.push(v);
        out.requests.push(v);
        if (vs.length === specs.length) done(vs);
      });
    }
  };
  const failed = (vs: RequestView[]): RequestView | undefined => vs.find(v => v.verdict !== 'pass');
  const finals: Record<string, Tree> = {};
  let ended = 0;
  const coordinator = (): void => {
    if (++ended < AGENTS.length) return;
    const units = [...new Set(AGENTS.flatMap(a => a.units))];
    const combined = edit(MAIN, units, 'c.1');
    if (buggy.has(finals['rr']!.id)) buggy.add(combined.id);
    if (script === 'happened') {
      // the combined branch's full gate, then again after the fix
      submit([{ requester: 'coord', task: 'phase-4c', event: 'pr', tree: combined.id, demands: everything(combined, { preemptible: true }) }], vs => {
        const bad = failed(vs);
        if (bad && !out.found) out.found = bad;
        const fixed = edit(combined, ['packages/backend'], 'c.2');
        submit([{ requester: 'coord', task: 'phase-4c', event: 'pr', tree: fixed.id, demands: everything(fixed, { preemptible: true }) }], ws => (out.combined = ws[0]));
      });
    } else {
      // the coordinator's `integrate` on the combined branch: Csmith once, since no part ran a campaign
      const parts = AGENTS.map(a => ({ tree: finals[a.who]!, campaigned: false }));
      submit(planned('coord', 'phase-4c', 'integrate', combined, MAIN, { parts, seeds: SEEDS }), vs => (out.combined = vs.find(v => v.event === 'integrate')));
    }
  };
  for (const a of AGENTS) {
    let tree = MAIN;
    let i = 0;
    const finish = (): void => {
      finals[a.who] = tree;
      coordinator();
    };
    const end = (): void => {
      if (script === 'planned') {
        // the agent's checkpoint, by the planner; a failure is fixed with one more edit, then checked again
        submit(planned(a.who, a.task, 'checkpoint', tree), vs => {
          const bad = failed(vs);
          if (!bad) return finish();
          if (!out.found) out.found = bad;
          tree = edit(tree, a.units, `${a.who}.fix`);
          buggy.delete(tree.id);
          sim.after(THINK, () => submit(planned(a.who, a.task, 'test', tree), () => end()));
        });
        return;
      }
      // as it happened: ia and vz ran an affected gate, which selected every suite; rr's targeted gate did not run
      // test/apps/c or the xz round trip; ia ran Csmith on its merged tree
      if (a.who === 'rr') return submit([{ requester: a.who, task: a.task, event: 'checkpoint', tree: tree.id, demands: [...ask(tree, 'test/packages/backend'), ...ask(tree, 'test/apps/wasm'), ...ask(tree, 'spec/native')] }], finish);
      const gate: RequestSpec = { requester: a.who, task: a.task, event: 'checkpoint', tree: tree.id, demands: everything(tree, { preemptible: true }) };
      const csmith: RequestSpec[] = a.who === 'ia' ? [{ requester: a.who, task: `${a.task}/csmith`, event: 'campaign', tree: tree.id, demands: ask(tree, 'csmith', { items: SEEDS, maxItems: 50, preemptible: true }) }] : [];
      submit([gate, ...csmith], finish);
    };
    const step = (): void => {
      if (i >= ITERATIONS) return end();
      i++;
      tree = edit(tree, a.units, `${a.who}.${i}`);
      if (a.who === 'rr' && i >= 2) buggy.add(tree.id);
      // the vectorizer's agent ran a 440-program Csmith campaign on each of four intermediate trees
      if (script === 'happened' && a.who === 'vz') submit([{ requester: a.who, task: `${a.task}/csmith`, event: 'campaign', tree: tree.id, demands: ask(tree, 'csmith', { items: SEEDS, maxItems: 50, preemptible: true }) }]);
      // both scripts iterate with the planner's `test`: on the day, the agents' own tests
      submit(planned(a.who, a.task, 'test', tree).filter(r => r.event === 'test'), () => sim.after(THINK, step));
    };
    sim.at(a.start, step);
  }
  sim.run();
  return out;
}

/** the Csmith seeds the day's campaigns proved (a stopped piece's finished seeds count once) */
const seedsRun = (d: Day): number => d.requests.filter(v => v.event === 'campaign').reduce((n, v) => n + v.items.run + v.items.shared, 0);

export const phase4c: Scenario = {
  name: 'phase-4c',
  title: 'Three agents, one combined pull request: the phase 4c day of 2026-12-07',
  story:
    'ia (inlining and AArch64), rr (RV32 rematerialization) and vz (the vectorizer) each change mid, the backends or the front ends, which reach every suite; their work becomes one pull request. ' +
    'rr\'s second edit brings in the remat bug (92b3a67): a test of apps/c and two of xz\'s round trips fail. ' +
    'As it happened: ia and vz each ran an `affected` gate, which selected every suite; rr\'s targeted gate did not run apps/c\'s tests; vz ran four 440-program Csmith campaigns and ia one; the combined branch\'s full gate found the bug, and a second passed after the fix. ' +
    'As planned: each agent sends the planner\'s `test` while iterating and its `checkpoint` at the end; the coordinator sends `integrate` on the combined tree. Each script runs under this scheduler and under a model of today\'s gate.',
  run() {
    const c = new Checks();
    const happened = day('happened', TODAY);
    const happenedGated = day('happened', {});
    const plannedToday = day('planned', TODAY);
    const plannedGated = day('planned', {});
    const n = (d: Day) => numbers(d.sim);
    c.expect(plannedGated.everything === 0 && plannedToday.everything === 0, `planned: no test or checkpoint asks for every suite (as it happened: ${happened.everything} did)`);
    c.expect(!!plannedGated.found && plannedGated.found.requester === 'rr' && plannedGated.found.event === 'checkpoint', `planned: the bug is found by rr's own checkpoint, at ${plannedGated.found ? clock(plannedGated.found.finishedAt!) : 'never'}, which runs the tests of what the backends reach (test/apps/c); as it happened, by the combined gate at ${happened.found ? clock(happened.found.finishedAt!) : 'never'}`);
    c.expect(seedsRun(plannedGated) === SEEDS && seedsRun(happened) === 5 * SEEDS, `Csmith: ${seedsRun(plannedGated)} seeds, once on the combined tree, instead of ${seedsRun(happened)}`);
    c.expect([happened, happenedGated, plannedToday, plannedGated].every(d => d.combined?.verdict === 'pass'), 'the combined pull request passes in all four');
    c.expect(n(plannedGated).coreMin < 0.7 * n(happened).coreMin, `${n(plannedGated).coreMin.toFixed(0)} core-minutes planned under gated, against ${n(happened).coreMin.toFixed(0)} as it happened under today's gate`);
    const at = (d: Day) => d.combined?.finishedAt ?? Number.POSITIVE_INFINITY;
    c.expect(at(plannedGated) < at(happened), `the combined pull request's verdict at ${clock(at(plannedGated))}, against ${clock(at(happened))}`);
    const row = (name: string, d: Day): string => `${name.padEnd(30)}${n(d).coreMin.toFixed(0).padStart(8)}${String(seedsRun(d)).padStart(8)}${String(d.everything).padStart(8)}${(d.found ? clock(d.found.finishedAt!) : '-').padStart(10)}${clock(at(d)).padStart(10)}`;
    return {
      sim: plannedGated.sim,
      checks: c.list,
      blocks: [
        {
          title: 'The day four ways (core-minutes; Csmith seeds run; requests below pr asking for every suite; bug found at; combined verdict at)',
          lines: [`${''.padEnd(30)}${'core-min'.padStart(8)}${'seeds'.padStart(8)}${'all'.padStart(8)}${'bug'.padStart(10)}${'verdict'.padStart(10)}`, row('as it happened, today', happened), row('as it happened, gated', happenedGated), row('planned, today', plannedToday), row('planned, gated', plannedGated)],
        },
      ],
    };
  },
};

export { MIN };
