// timing.ts — CTK-029 phases 4 and 5: a timed run kept quiet beside a full gate (design §6.4), and the weight of a
// combined pull request among equal ranks (phase 2's finding: fair queueing served it last).

import type { RequestSpec, RequestView } from '../../src/types.ts';
import { Checks, cluster, proveMain, took } from '../kit.ts';
import type { Scenario } from '../kit.ts';
import { CLUSTER, HOSTS, MAIN, MIN, ask, edit, family, planned, request } from '../model.ts';
import type { Tree } from '../model.ts';
import type { Sim } from '../sim.ts';
import { clock } from '../report.ts';

/** the most cores other jobs held on `host` at any moment of [from, to) */
function besideMax(sim: Sim, host: string, from: number, to: number, self: string): number {
  const runs = sim.runs.filter(r => r.host === host && r.job !== self && r.start < to && (r.end ?? sim.now) > from);
  const points = [from, ...runs.map(r => r.start).filter(t => t > from && t < to)];
  return Math.max(0, ...points.map(t => runs.filter(r => r.start <= t && (r.end ?? sim.now) > t).reduce((n, r) => n + r.cores, 0)));
}

export const quietTiming: Scenario = {
  name: 'quiet-timing',
  title: 'A timed run beside a full gate: the rest of uu keeps to four cores',
  story:
    'dax asks for `pr` on a change to the toolkit, which reaches every suite and keeps uu\'s twelve cores busy. Two minutes in, ivy asks for a timed benchmark run. ' +
    'On 2026-12-07 a baseline taken beside such work was 2.5 times off. Here uu quiets for it: nothing more starts beyond quietCores (4), the gate\'s preemptible jobs above the cap are stopped (they keep what they finished), memory-heavy jobs (the torture corpus, the xz and MicroPython builds) wait, and the run records what ran beside it. ' +
    'The same script without the cap shows what the timed run would have had beside it.',
  run() {
    const c = new Checks();
    const script = (quietCores: number | undefined) => {
      const { quietCores: _, ...base } = HOSTS.uu;
      const uu = quietCores === undefined ? base : { ...base, quietCores };
      const sim = cluster({}, {}, [uu, ...CLUSTER.slice(1)]);
      proveMain(sim);
      const views: Record<string, RequestView> = {};
      const t = edit(MAIN, ['tools/bench'], 'ivy.1');
      sim.at(0, () => sim.submit(request('dax', 'pass-api', 'pr', edit(MAIN, ['packages/toolkit'], 'dax.1')), v => (views['dax'] = v)));
      sim.at(2 * MIN, () => sim.submit({ requester: 'ivy', task: 'timing', event: 'timing', tree: t.id, demands: ask(t, 'bench/timed', { arch: 'x64' }) }, v => (views['ivy'] = v)));
      sim.run();
      const timed = sim.runs.find(r => r.family === 'bench/timed')!;
      const job = sim.sched.jobs.get(timed.job)!;
      const heavy = sim.runs.filter(r => r.host === 'uu' && family(r.family, r.variant || undefined).memoryHeavy && r.start < timed.end! && (r.end ?? sim.now) > timed.start);
      return { sim, views, timed, job, beside: besideMax(sim, 'uu', timed.start, timed.end!, timed.job), heavy };
    };
    const capped = script(4);
    const free = script(undefined);
    const { timed, job, beside, heavy, views } = capped;
    c.expect(beside <= 4, `during the timed run the other jobs on uu hold at most ${beside} cores (quietCores 4); without the cap, ${free.beside}`);
    c.expect(heavy.length === 0, `no memory-heavy job runs beside it (without the cap: ${free.heavy.map(r => r.family).filter((x, i, a) => a.indexOf(x) === i).join(', ') || 'none'})`);
    c.expect(timed.start - 2 * MIN < 3 * MIN, `it starts ${clock(timed.start - 2 * MIN)} after it was asked for: preemptible jobs above the cap were stopped (${capped.sim.sched.stats.preemptions} preemptions), the others waited for`);
    c.expect(!!job.neighbours && job.neighbours.start.cores <= 4 && (job.neighbours.end?.cores ?? 99) <= 4, `its record names what ran beside it: ${job.neighbours?.start.cores} cores at its start (${job.neighbours?.start.jobs.length} jobs), ${job.neighbours?.end?.cores} at its end`);
    c.expect(views['dax']?.verdict === 'pass' && views['ivy']?.verdict === 'pass', `both pass; the pull request's verdict comes after ${clock(took(views['dax']!))} instead of ${clock(took(free.views['dax']!))}`);
    return { sim: capped.sim, checks: c.list, notes: ['preempt'] };
  },
};

/** a change to mid, the backends and apps/c: a combined branch's tree, and its three parts */
function combined(): { whole: Tree; parts: Tree[] } {
  const parts = [edit(MAIN, ['packages/backend'], 'part.a64'), edit(MAIN, ['packages/mid'], 'part.vec'), edit(MAIN, ['apps/c'], 'part.c')];
  return { whole: edit(MAIN, ['packages/backend', 'packages/mid', 'apps/c'], 'combined'), parts };
}

export const combinedPr: Scenario = {
  name: 'combined-pr',
  title: 'A combined pull request among others: one weight per part',
  story:
    'The coordinator sends `integrate` on a combined branch of three parts (mid, the backends, apps/c). At the same moment bo sends `pr` for an AArch64 change in the backends, cy for a C front-end change, and eve for a small apps/query change. All four have rank 3 and equal start tags. ' +
    'Fair queueing orders equal tags by the work left, so the combined branch, the largest, went last (phase 2\'s finding in merge-day). The planner now gives an `integrate` of n parts the weight n: its work counts n times less. By Smith\'s rule (order by work / weight) that is the order with the least waiting per pull request merged, the combined one counting as its parts. ' +
    'The same script runs with every weight 1.',
  run() {
    const c = new Checks();
    const others: [string, string][] = [['bo', 'packages/backend'], ['cy', 'apps/c'], ['eve', 'apps/query']];
    const script = (weighted: boolean) => {
      const sim = cluster();
      proveMain(sim);
      const { whole, parts } = combined();
      const views: Record<string, RequestView> = {};
      const only = (rs: RequestSpec[], event: string): RequestSpec => rs.find(r => r.event === event)!;
      const integrate = only(planned('coord', 'combined', 'integrate', whole, MAIN, { parts: parts.map(tree => ({ tree, campaigned: true })) }), 'integrate');
      for (const [who, unit] of others) {
        const t = edit(MAIN, [unit], `${who}.${weighted ? 'w' : '1'}`);
        sim.at(0, () => sim.submit(only(planned(who, unit, 'pr', t), 'pr'), v => (views[who] = v)));
      }
      sim.at(0, () => sim.submit(weighted ? integrate : { ...integrate, weight: 1 }, v => (views['combined'] = v)));
      sim.run();
      return { sim, views, weight: integrate.weight };
    };
    const w = script(true);
    const one = script(false);
    const at = (r: typeof w, k: string): number => r.views[k]!.finishedAt!;
    const names = others.map(([k]) => k);
    // the time to a verdict per pull request merged: the combined branch stands for its three parts
    const perPr = (r: typeof w): number => (3 * at(r, 'combined') + names.reduce((n, k) => n + at(r, k), 0)) / (3 + names.length);
    c.expect(w.weight === 3, `the planner gives the integrate of three parts the weight ${w.weight}`);
    c.expect(Object.values(w.views).every(v => v.verdict === 'pass') && Object.values(one.views).every(v => v.verdict === 'pass'), 'every request passes, with and without the weight');
    c.expect(at(one, 'combined') > Math.max(...names.map(k => at(one, k))), `with every weight 1 the combined branch is served last: ${clock(at(one, 'combined'))}`);
    c.expect(at(w, 'combined') < 0.6 * at(one, 'combined'), `with the weight its verdict comes at ${clock(at(w, 'combined'))}`);
    c.expect(at(w, 'eve') === at(one, 'eve'), `eve's small pull request is not held up: ${clock(at(w, 'eve'))} either way`);
    c.expect(perPr(w) < 0.9 * perPr(one), `the mean time to a verdict per pull request merged: ${clock(perPr(w))} instead of ${clock(perPr(one))}; bo and cy wait for the combined branch (${names.filter(k => k !== 'eve').map(k => `${k} ${clock(at(one, k))} → ${clock(at(w, k))}`).join(', ')})`);
    return {
      sim: w.sim,
      checks: c.list,
      blocks: [{ title: 'Verdicts (weight 3 / weight 1)', lines: ['combined', ...names].map(k => `${k.padEnd(9)}${clock(at(w, k)).padStart(7)}${clock(at(one, k)).padStart(8)}`) }],
    };
  },
};
