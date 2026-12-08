// day.ts — everything at once: five agents on five kinds of work, a bug that comes and goes, and a campaign in the
// background; the same script under this scheduler and under a model of today's gate.

import { TODAY } from '../../src/policy.ts';
import type { RequestView } from '../../src/types.ts';
import { Checks, cluster, loop, mean, proveMain, took, waited } from '../kit.ts';
import type { Loop, Scenario } from '../kit.ts';
import { MAIN, ask } from '../model.ts';
import { hash } from '../sim.ts';
import { clock, compare, numbers } from '../report.ts';

export const mergeDay: Scenario = {
  name: 'merge-day',
  title: 'Five agents, five kinds of work, one day',
  story:
    'ada works on load forwarding in mid (six iterations, a checkpoint every three, then `integrate` and `pr`); her third and fourth trees have a bug that breaks one c-testsuite program and 2% of the torture programs. ' +
    'bo works on AArch64 addressing modes, cy on VLAs in the C front end, dax on the zstd rung of the ladder, eve on join ordering in apps/query; each iterates, checkpoints and ends with `pr`. A Csmith campaign of 2,000 seeds waits in the background. ' +
    'Each agent thinks for a while after a verdict and then asks again, so a slow verdict delays everything after it. The same script runs under a model of today\'s gate.',
  run() {
    const c = new Checks();
    const script = (policy: Parameters<typeof cluster>[0]) => {
      const buggy = new Set(['ada.3', 'ada.4']);
      const sim = cluster(policy, {
        outcome: (job, item) => {
          if (!buggy.has(job.tree)) return 'pass';
          if (job.family === 'corpus/c-testsuite') return item === 'prog7' ? 'fail' : 'pass';
          if (job.family === 'corpus/torture') return hash(item) % 50 === 0 ? 'fail' : 'pass';
          return 'pass';
        },
      });
      proveMain(sim);
      const agents: Record<string, Loop> = {
        ada: loop(sim, 'ada', 'gvn-loads', { start: 0, iterations: 6, thinkMs: 45_000, checkpointEvery: 3, then: ['integrate', 'pr'] }),
        bo: loop(sim, 'bo', 'a64-addr', { start: 10_000, iterations: 8, thinkMs: 30_000, checkpointEvery: 4, then: ['pr'] }),
        cy: loop(sim, 'cy', 'c-vla', { start: 20_000, iterations: 5, thinkMs: 60_000, checkpointEvery: 5, then: ['integrate', 'pr'] }),
        dax: loop(sim, 'dax', 'ladder-zstd', { start: 30_000, iterations: 4, thinkMs: 90_000, then: ['checkpoint', 'pr'] }),
        eve: loop(sim, 'eve', 'query-joins', { start: 40_000, iterations: 12, thinkMs: 30_000, then: ['pr'] }),
      };
      let fuzz: RequestView | undefined;
      sim.at(0, () => sim.submit({ requester: 'fuzz', task: 'csmith', event: 'campaign', tree: 'main', demands: ask(MAIN, 'csmith', { maxItems: 50, preemptible: true }).map(d => ({ ...d, inputs: `${d.inputs}-campaign` })) }, v => (fuzz = v)));
      sim.run();
      return { sim, agents, fuzz };
    };
    const { sim, agents, fuzz } = script({});
    const old = script(TODAY);
    const pr = (a: Loop): RequestView | undefined => a.others.find(v => v.event === 'pr');
    const lastPr = (r: typeof old): number => Math.max(...Object.values(r.agents).map(a => pr(a)?.finishedAt ?? Number.POSITIVE_INFINITY));
    const tests = (r: typeof old): RequestView[] => Object.values(r.agents).flatMap(a => a.tests);
    const verdicts = (r: typeof old): string => Object.entries(r.agents).map(([who, a]) => `${who} ${a.tests.map(v => (v.verdict === 'pass' ? '.' : 'F')).join('')}`).join('  ');
    c.expect(Object.values(agents).every(a => pr(a)?.verdict === 'pass'), `all five pull requests pass; the last verdict comes at ${clock(lastPr({ sim, agents, fuzz }))}`);
    c.expect(verdicts({ sim, agents, fuzz }) === verdicts(old), `every test gets the same verdict under both: ${verdicts({ sim, agents, fuzz })}`);
    c.expect(agents['ada']!.tests[2]!.verdict === 'fail' && agents['ada']!.tests[2]!.failures.some(f => f.item === 'prog7'), `ada's bug shows in her third test, ${clock(took(agents['ada']!.tests[2]!))} after she asked: c-testsuite prog7, and ${agents['ada']!.tests[2]!.failures.filter(f => f.family === 'corpus/torture').length} of the 200 torture programs`);
    const wait = (r: typeof old): number => mean(tests(r).map(waited));
    const mine = { sim, agents, fuzz };
    c.expect(wait(mine) < 5_000 && wait(old) > 10 * wait(mine), `a test waits ${(wait(mine) / 1000).toFixed(1)} s for a core on average and takes ${clock(mean(tests(mine).map(took)))} in all; today it waits ${clock(wait(old))} and takes ${clock(mean(tests(old).map(took)))}`);
    // with inputs declared per workspace (design §6.6 makes them finer), a change to mid, the backends or apps/c reaches
    // most of the ladder, so four of the five pull requests are large; fair queueing serves the smaller ones first
    const earlier = Object.keys(agents).filter(who => (pr(agents[who]!)?.finishedAt ?? Infinity) < (pr(old.agents[who]!)?.finishedAt ?? Infinity));
    c.expect(lastPr(old) > lastPr({ sim, agents, fuzz }) && earlier.length >= 4, `today the last pull request's verdict comes at ${clock(lastPr(old))}; ${earlier.length} of the five come earlier under gated (${earlier.join(', ')})`);
    c.expect(numbers(sim).coreMin < numbers(old.sim).coreMin, `${numbers(sim).coreMin.toFixed(0)} core-minutes of work instead of ${numbers(old.sim).coreMin.toFixed(0)}, the campaign's ${fuzz ? fuzz.items.run : 0} seeds included in both`);
    return {
      sim,
      checks: c.list,
      blocks: [
        { title: 'Against today\'s gate', lines: compare(['gated', numbers(sim)], ['today', numbers(old.sim)]) },
        { title: 'When each pull request had its verdict (gated / today)', lines: Object.entries(agents).map(([who, a]) => `${who.padEnd(5)}${clock(pr(a)?.finishedAt ?? 0).padStart(7)}${clock(pr(old.agents[who]!)?.finishedAt ?? 0).padStart(8)}`) },
      ],
    };
  },
};
