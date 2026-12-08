// sharing.ts — work that need not run: evidence from earlier, jobs another request already asked for, and requests
// nobody waits for any more.

import { TODAY } from '../../src/policy.ts';
import type { RequestView } from '../../src/types.ts';
import { Checks, cluster, proveMain, took } from '../kit.ts';
import type { Scenario } from '../kit.ts';
import { MAIN, MIN, ask, edit, everything, family, request, unitsOf } from '../model.ts';
import { clock, compare, numbers } from '../report.ts';

export const evidenceReuse: Scenario = {
  name: 'evidence-reuse',
  title: 'An agent iterates: only what its edit can change runs again',
  story:
    'ada works on load forwarding in mid. She asks for `test`; asks again without an edit; edits a file of tools/gate, which none of her checks read; then edits mid again. ' +
    'Evidence is kept per item and keyed by each check\'s declared inputs, so the second and third requests need no job.',
  run() {
    const c = new Checks();
    const script = (policy: Parameters<typeof cluster>[0]) => {
      const sim = cluster(policy);
      proveMain(sim);
      const t1 = edit(MAIN, ['packages/mid'], 'ada.1');
      const t2 = edit(t1, ['tools/gate'], 'ada.2');
      const t3 = edit(t2, ['packages/mid'], 'ada.3');
      const views: RequestView[] = [];
      [t1, t1, t2, t3].forEach((t, i) => sim.at(i * 90_000, () => sim.submit(request('ada', 'gvn-loads', 'test', t), v => (views[i] = v))));
      sim.run();
      return { sim, views };
    };
    const { sim, views } = script({});
    const old = script(TODAY);
    const n = views[0]!.items.total;
    c.expect(n === 1 + 60 + 200 && views[0]!.items.run === n && views[0]!.verdict === 'pass', `the first request runs its ${n} items (1 test file, 60 c-testsuite programs, 200 torture programs): ${views[0]!.items.run}`);
    c.expect(views[1]!.items.run === 0 && took(views[1]!) === 0, `asked again on the same tree: ${views[1]!.items.cached} items from evidence, verdict at once`);
    c.expect(views[2]!.items.run === 0 && took(views[2]!) === 0, `after an edit to tools/gate: still nothing to run (${views[2]!.items.cached} from evidence)`);
    c.expect(views[3]!.items.run === n, `after an edit to mid: all ${n} run again`);
    c.expect(old.views[2]!.items.run === n, `with today's whole-tree key the edit to tools/gate runs all ${old.views[2]!.items.run} again`);
    return { sim, checks: c.list, blocks: [{ title: 'This scheduler against a model of today\'s gate, same script', lines: compare(['gated', numbers(sim)], ['today', numbers(old.sim)]) }] };
  },
};

export const smallChangePr: Scenario = {
  name: 'small-change-pr',
  title: 'A pull request for a small change costs what the change reaches',
  story:
    'main\'s last full run passed. bo changed join ordering in apps/query and asks for `pr`, which requires every suite. ada changed mid and asks for `pr` too. ' +
    'Every suite is required for both, but only the suites whose inputs differ from main\'s have anything to run.',
  run() {
    const c = new Checks();
    const script = (policy: Parameters<typeof cluster>[0]) => {
      const sim = cluster(policy);
      proveMain(sim);
      const views: Record<string, RequestView> = {};
      sim.at(0, () => sim.submit(request('bo', 'query-joins', 'pr', edit(MAIN, ['apps/query'], 'bo.1')), v => (views['bo'] = v)));
      sim.at(10_000, () => sim.submit(request('ada', 'gvn-loads', 'pr', edit(MAIN, ['packages/mid'], 'ada.1')), v => (views['ada'] = v)));
      sim.run();
      return { sim, views };
    };
    const { sim, views } = script({});
    const old = script(TODAY);
    const bo = views['bo']!;
    const ada = views['ada']!;
    // what reads apps/query: its tests, and the check that no workspace reads a ticket folder (it reads them all)
    const query = everything(MAIN).filter(d => unitsOf(family(d.family, d.variant)).includes('apps/query')).reduce((n, d) => n + d.items.length, 0);
    c.expect(bo.verdict === 'pass' && bo.items.run === query, `bo's pull request runs the ${query} items of what reads apps/query (its test files, the ticket-reference check) and takes ${bo.items.cached} items from main's evidence`);
    c.expect(took(bo) < 60_000, `bo has a verdict in ${clock(took(bo))}`);
    const apart = everything(MAIN).filter(d => !unitsOf(family(d.family, d.variant)).includes('packages/mid')).reduce((n, d) => n + d.items.length, 0);
    c.expect(ada.items.cached === apart && ada.verdict === 'pass', `ada's change to mid reaches almost everything; the ${ada.items.cached} items of suites that do not depend on mid come from evidence`);
    c.expect(took(old.views['bo']!) > 10 * 60_000, `today, bo's pull request runs every suite: ${old.views['bo']!.items.run} items, ${clock(took(old.views['bo']!))}`);
    return { sim, checks: c.list, blocks: [{ title: 'Against today\'s gate', lines: compare(['gated', numbers(sim)], ['today', numbers(old.sim)]) }] };
  },
};

export const sameWorkTwice: Scenario = {
  name: 'same-work-twice',
  title: 'Two agents ask for the same work: it runs once',
  story:
    'CTK-020 records two agents running the same 35-minute ladder on nearly the same tree at the same time. Here ada asks for `integrate` on her mid change, and cy, whose branch is ada\'s plus an edit to tools/gate, asks 30 seconds later. ' +
    'cy\'s request should attach to ada\'s queued and running jobs and run only what differs.',
  run() {
    const c = new Checks();
    const script = (policy: Parameters<typeof cluster>[0]) => {
      const sim = cluster(policy);
      proveMain(sim);
      const a = edit(MAIN, ['packages/mid'], 'ada.1');
      const b = edit(a, ['tools/gate'], 'cy.1');
      const views: Record<string, RequestView> = {};
      sim.at(0, () => sim.submit(request('ada', 'gvn-loads', 'integrate', a), v => (views['ada'] = v)));
      sim.at(30_000, () => sim.submit(request('cy', 'gate-tooling', 'integrate', b), v => (views['cy'] = v)));
      sim.run();
      return { sim, views };
    };
    const { sim, views } = script({});
    const old = script(TODAY);
    const alone = cluster();
    proveMain(alone);
    alone.at(0, () => alone.submit(request('ada', 'gvn-loads', 'integrate', edit(MAIN, ['packages/mid'], 'ada.alone'))));
    alone.run();
    const cy = views['cy']!;
    // what reads tools/gate, whose inputs on cy's tree differ from ada's: its own tests, the tests of what depends on it,
    // and the check that reads every workspace
    const own = everything(MAIN).filter(d => unitsOf(family(d.family, d.variant)).includes('tools/gate'));
    const mine = own.reduce((n, d) => n + d.items.length, 0);
    c.expect(cy.items.run === mine, `cy runs only the ${mine} items of what reads tools/gate: ${own.map(d => d.family).join(', ')}`);
    c.expect(cy.items.shared + cy.items.cached === cy.items.total - mine && cy.items.shared > 3000, `everything else comes from ada's jobs (${cy.items.shared} items shared) or from what they had already proven (${cy.items.cached})`);
    c.expect(sim.runs.length === alone.runs.length + own.length, `${sim.runs.length} jobs ran for the two requests: one more per check of tools/gate than for ada's alone (${alone.runs.length})`);
    c.expect(views['ada']!.verdict === 'pass' && cy.verdict === 'pass', 'both pass');
    const used = (who: string) => (sim.sched.usage.get(who)?.v ?? 0) / 60_000;
    c.expect(used('cy') > 0 && Math.abs(used('ada') - used('cy')) < 0.1 * used('ada'), `the shared jobs are charged to both in equal parts: ada ${used('ada').toFixed(0)} core-minutes, cy ${used('cy').toFixed(0)} (recent use, decayed)`);
    c.expect(numbers(old.sim).coreMin > 1.8 * numbers(sim).coreMin, `today both runs do all of it: ${numbers(old.sim).coreMin.toFixed(0)} core-minutes against ${numbers(sim).coreMin.toFixed(0)}`);
    return { sim, checks: c.list, notes: ['attach'], blocks: [{ title: 'Against today\'s gate', lines: compare(['gated', numbers(sim)], ['today', numbers(old.sim)]) }] };
  },
};

export const partialOverlap: Scenario = {
  name: 'partial-overlap',
  title: 'A wider request runs only what a narrower one has not proven',
  story:
    'ada\'s `test` ran Csmith on seeds 1 to 100. Her `checkpoint` asks for seeds 1 to 1,000 on the same tree, and while that runs bo, reviewing the same tree, asks for a `checkpoint` of seeds 1 to 500. ' +
    'Seeds are items, so coverage is set inclusion: no rule says that 1,000 seeds subsume 100.',
  run() {
    const c = new Checks();
    const sim = cluster();
    const t = edit(MAIN, ['packages/mid'], 'ada.1');
    const views: Record<string, RequestView> = {};
    const seeds = (n: number) => ask(t, 'csmith', { items: n });
    sim.at(0, () => sim.submit({ requester: 'ada', task: 'gvn-loads', event: 'test', tree: t.id, demands: seeds(100) }, v => (views['test'] = v)));
    sim.at(3 * MIN, () => sim.submit({ requester: 'ada', task: 'gvn-loads', event: 'checkpoint', tree: t.id, demands: seeds(1000) }, v => (views['checkpoint'] = v)));
    sim.at(3 * MIN + 5_000, () => sim.submit({ requester: 'bo', task: 'review', event: 'checkpoint', tree: t.id, demands: seeds(500) }, v => (views['bo'] = v)));
    sim.run();
    const cp = views['checkpoint']!;
    const bo = views['bo']!;
    c.expect(cp.items.cached === 100 && cp.items.run === 900, `the checkpoint takes seeds 1 to 100 from evidence and runs ${cp.items.run}`);
    c.expect(bo.items.cached === 100 && bo.items.shared === 400 && bo.items.run === 0, `bo runs nothing: ${bo.items.cached} from evidence, ${bo.items.shared} from ada's running job`);
    c.expect(sim.runs.length === 2, `two jobs in all (${sim.runs.map(r => `${r.items} seeds`).join(', ')})`);
    c.expect(bo.finishedAt === cp.finishedAt, `bo's verdict comes when ada's job ends, at ${clock(bo.finishedAt!)}`);
    return { sim, checks: c.list, notes: ['attach'] };
  },
};

export const supersede: Scenario = {
  name: 'supersede',
  title: 'An agent edits faster than its tests run: only the last request matters',
  story:
    'cy works on variable-length arrays in the C front end and asks for `test` three times, six seconds apart, each on a new tree. ' +
    'A new request for the same task and event replaces the old one: its queued jobs are cancelled, its running jobs stopped, unless another request also waits for them.',
  run() {
    const c = new Checks();
    const script = (replace: boolean) => {
      const sim = cluster();
      proveMain(sim);
      let t = MAIN;
      const views: RequestView[] = [];
      for (let i = 0; i < 3; i++)
        sim.at(i * 6_000, () => {
          t = edit(t, ['apps/c'], `cy.${i + 1}`);
          sim.submit(request('cy', 'c-vla', 'test', t, MAIN, { supersede: replace }), v => (views[i] = v));
        });
      sim.run();
      return { sim, views };
    };
    const { sim, views } = script(true);
    const all = script(false);
    const states = [...sim.sched.requests.values()].map(r => r.state);
    c.expect(states[0] === 'superseded' && states[1] === 'superseded' && states[2] === 'done', `the first two requests are superseded, the third is answered: ${states.join(', ')}`);
    c.expect(views[2]!.verdict === 'pass', 'the third passes');
    const stopped = sim.runs.filter(r => r.how.startsWith('nobody')).length;
    c.expect(stopped === 4, `${stopped} running jobs were stopped when their request was replaced`);
    c.expect(numbers(sim).coreMin < 0.6 * numbers(all.sim).coreMin, `${numbers(sim).coreMin.toFixed(1)} core-minutes, against ${numbers(all.sim).coreMin.toFixed(1)} when all three run to their end`);
    c.expect(views[2]!.finishedAt! <= all.views[2]!.finishedAt!, `the answer that matters comes at ${clock(views[2]!.finishedAt!)} (${clock(all.views[2]!.finishedAt!)} otherwise)`);
    return { sim, checks: c.list, notes: ['supersede'] };
  },
};
