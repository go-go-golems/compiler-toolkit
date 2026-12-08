// inputs.ts — evidence reused across trees is only as sound as the inputs' fingerprints (design §6.6, §8): the audit
// that checks a share of it at `pr`, and a check that reads an input it does not declare.

import { DEFAULT, REUSE } from '../../src/policy.ts';
import type { RequestView } from '../../src/types.ts';
import { Checks, cluster, proveMain } from '../kit.ts';
import type { Scenario } from '../kit.ts';
import { MAIN, MIN, edit, everything, family, request } from '../model.ts';

/** a repeatable sample (mulberry32) */
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const audit: Scenario = {
  name: 'audit',
  title: 'The audit finds evidence that should not have been reused',
  story:
    "main's last pull request passed. bo changed join ordering in apps/query and asks for `pr`. Planted: his tree also changes a header the torture corpus reads without declaring it, so every torture program now fails, while the corpus's fingerprint equals main's. " +
    'With reuse across trees on (policy REUSE), the request takes what it can from main\'s evidence, except a random 5% that runs again. The sample catches the torture programs: the request fails and says why, and that evidence is dropped, so the next request runs the corpus. Without the audit the request passes: a false green.',
  run() {
    const c = new Checks();
    const world = { outcome: (job: { tree: string; family: string }) => (job.tree.startsWith('bo.') && job.family === 'corpus/torture' ? 'fail' : 'pass') as 'pass' | 'fail' };
    const script = (policy: typeof REUSE) => {
      const sim = cluster(policy, world);
      sim.sched.random = seeded(29);
      proveMain(sim);
      const t = edit(MAIN, ['apps/query'], 'bo.1');
      const views: RequestView[] = [];
      sim.at(0, () => sim.submit(request('bo', 'query-joins', 'pr', t), v => (views[0] = v)));
      sim.at(60 * MIN, () => sim.submit(request('bo', 'query-joins', 'pr', t, MAIN, { task: 'query-joins-again' }), v => (views[1] = v)));
      sim.run();
      return { sim, views };
    };
    const { sim, views } = script(REUSE);
    const old = script(DEFAULT);
    const [first, second] = views;
    const torture = family('corpus/torture', 'engine=native').items.length;
    const foreign = everything(MAIN).reduce((n, d) => n + d.items.length, 0) - first!.items.run + (first!.audit?.checked ?? 0);
    c.expect(!!first!.audit && first!.audit.checked === Math.max(1, Math.round(foreign * 0.05)), `the first request re-runs ${first!.audit?.checked} of the ${foreign} items it would take from main's evidence (5%), beside the ${first!.items.run - (first!.audit?.checked ?? 0)} its change reaches`);
    const dis = first!.audit?.disagreed ?? [];
    c.expect(first!.verdict === 'fail' && dis.length > 0 && dis.every(f => f.family === 'corpus/torture'), `its verdict is fail: ${dis.length} torture programs in the sample did not pass ("${dis[0]?.note}")`);
    c.expect(sim.sched.stats.disagreements === dis.length && sim.sched.log.some(l => l.kind === 'audit' && l.text.includes('evidence is dropped')), 'the scheduler counts the disagreements and drops that work\'s evidence');
    const run2 = second!.failures.filter(f => f.family === 'corpus/torture' && f.outcome === 'fail').length;
    c.expect(second!.verdict === 'fail' && run2 === torture, `the next request on the tree runs the corpus again: all ${run2} of its ${torture} programs fail`);
    c.expect(old.views[0]!.verdict === 'pass' && !old.views[0]!.audit, `without the audit the same request passes: ${old.views[0]!.items.cached} items from main's evidence, the failing corpus among them (a false green)`);
    return { sim, checks: c.list, notes: ['audit'] };
  },
};

export const undeclaredInput: Scenario = {
  name: 'undeclared-input',
  title: 'A check that reads an input it does not declare fails at once, not on another tree',
  story:
    "apps/query's tests read a file of apps/typed that they do not declare, so their fingerprint ignores apps/typed. cy's change to apps/typed breaks that file: on her tree the tests fail. " +
    'Run in the whole tree, main\'s pull request proves the tests, and cy\'s `pr` takes them from that evidence, because their fingerprint did not change: a false green the 5% audit catches only by chance. ' +
    'Enforced (each job in a copy of its declared inputs), the tests fail on main already ("read outside its inputs: apps/typed/…"): nothing becomes evidence, and the declaration gets fixed before any tree relies on it.',
  run() {
    const c = new Checks();
    const query = (j: { family: string }) => j.family === 'test/apps/query';
    const script = (enforced: boolean) => {
      // enforced: the job's copy has no apps/typed, so the read fails on every tree; otherwise only cy's broken file fails
      const sim = cluster(REUSE, { outcome: (job: { tree: string; family: string }) => (query(job) && (enforced || job.tree.startsWith('cy.')) ? 'fail' : 'pass') });
      sim.sched.random = seeded(7);
      const t = edit(MAIN, ['apps/typed'], 'cy.1');
      const views: RequestView[] = [];
      sim.at(0, () => sim.submit(request('main', 'query-joins', 'pr', MAIN), v => (views[0] = v)));
      sim.at(60 * MIN, () => sim.submit(request('cy', 'query-joins', 'pr', t), v => (views[1] = v)));
      sim.run();
      return { sim, views };
    };
    const whole = script(false);
    const enforced = script(true);
    const n = family('test/apps/query').items.length;
    const cachedQuery = (v: RequestView, sim: ReturnType<typeof script>['sim']) =>
      sim.sched.ledger(v.id).filter(l => l.family === 'test/apps/query' && l.via === 'cache').length;
    const [wm, wc] = whole.views;
    c.expect(wm!.verdict === 'pass' && wc!.verdict === 'pass' && cachedQuery(wc!, whole.sim) === n, `in the whole tree: main's pull request passes, and cy's passes too, with apps/query's ${n} test files from main's evidence (they fail on her tree)`);
    const checked = wc!.audit?.checked ?? 0;
    const chance = 1 - Math.pow(1 - checked / (checked + wc!.items.cached), n);
    c.expect(!wc!.audit?.disagreed.length, `the audit re-ran ${checked} items of cy's request, none of apps/query's: with ${n} bad items among ${checked + wc!.items.cached}, a 5% sample catches them about ${Math.round(chance * 100)}% of the time`);
    const [em, ec] = enforced.views;
    c.expect(em!.verdict === 'fail' && em!.failures.length === n && em!.failures.every(query), `enforced, main's pull request fails at once: apps/query's ${n} test files, which read outside their inputs`);
    c.expect(ec!.verdict === 'fail' && cachedQuery(ec!, enforced.sim) === 0, "cy's request has no evidence to take for them: it runs them, and they fail");
    return { sim: enforced.sim, checks: c.list };
  },
};
