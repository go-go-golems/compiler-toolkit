// failures.ts — what goes wrong, and what a requester is told: a failing check, a flake, a slow job and a hung one,
// a lost host, a host that fails everything it is given, data that is nowhere, and the scheduler itself restarting.

import type { RequestView } from '../../src/types.ts';
import { Checks, cluster, proveMain, took } from '../kit.ts';
import type { Scenario } from '../kit.ts';
import { HOSTS, MAIN, MIN, ask, edit, family, request } from '../model.ts';
import { clock } from '../report.ts';

export const failFast: Scenario = {
  name: 'fail-fast',
  title: 'A failing check ends the request early and frees its cores',
  story:
    'cy\'s VLA change breaks one c-testsuite program. Her `test` asks for three test files of apps/c (about forty seconds on four cores) and sixty c-testsuite programs (about twenty), and says to stop at the first failure. ' +
    'The verdict should come when the corpus job ends, and the apps/c job, which only this request waits for, should be stopped. After her fix the same request passes.',
  run() {
    const c = new Checks();
    const sim = cluster({}, { outcome: (job, item) => (job.tree === 'cy.1' && job.family === 'corpus/c-testsuite' && item === 'prog7' ? 'fail' : 'pass') });
    proveMain(sim);
    const t1 = edit(MAIN, ['apps/c'], 'cy.1');
    const t2 = edit(t1, ['apps/c'], 'cy.2');
    let bad: RequestView | undefined;
    let good: RequestView | undefined;
    sim.at(0, () => sim.submit(request('cy', 'c-vla', 'test', t1, MAIN, { stopOnFail: true }), v => (bad = v)));
    sim.at(2 * MIN, () => sim.submit(request('cy', 'c-vla', 'test', t2, MAIN, { stopOnFail: true }), v => (good = v)));
    sim.run();
    const f = bad!.failures.filter(x => x.outcome === 'fail');
    c.expect(bad!.verdict === 'fail' && f.length === 1 && f[0]!.item === 'prog7', `the verdict is fail, for one item: ${f[0]?.family} ${f[0]?.item}`);
    c.expect(took(bad!) < 25_000, `it comes after ${clock(took(bad!))}, when the corpus job ends`);
    const stopped = sim.runs.filter(r => r.how.startsWith('nobody'));
    c.expect(stopped.length === 1 && stopped[0]!.family === 'test/apps/c', `the apps/c job is stopped after ${clock((stopped[0]?.end ?? 0) - (stopped[0]?.start ?? 0))} instead of running its forty seconds`);
    c.expect(bad!.failures.filter(x => x.outcome === 'not-run').length === 3, 'its three test files are reported as not run, not as passed');
    c.expect(good!.verdict === 'pass' && good!.items.run === 63, 'after the fix all 63 items run and pass');
    return { sim, checks: c.list };
  },
};

export const flaky: Scenario = {
  name: 'flaky',
  title: 'A failure that passes on a second run is a flake, not a pass',
  story:
    'bo asks for `pr` on his AArch64 change and asks for failures to be confirmed. One spec script fails on bling and passes when run again on the same inputs. ' +
    'The request must not pass, the item must not become evidence, and the next request for it must run it again.',
  run() {
    const c = new Checks();
    let runsOfIt = 0;
    const sim = cluster({}, {
      outcome: (job, item) => {
        if (job.family !== 'spec/native' || job.arch !== 'arm64' || item !== 'script17') return 'pass';
        return ++runsOfIt === 1 ? 'fail' : 'pass';
      },
    });
    proveMain(sim);
    const t = edit(MAIN, ['packages/backend'], 'bo.1');
    let first: RequestView | undefined;
    let second: RequestView | undefined;
    sim.at(0, () => sim.submit(request('bo', 'a64-addr', 'pr', t, MAIN, { confirmFailures: true }), v => (first = v)));
    sim.at(10 * MIN, () => sim.submit({ requester: 'bo', task: 'a64-addr', event: 'checkpoint', tree: t.id, demands: ask(t, 'spec/native', { arch: 'arm64' }) }, v => (second = v)));
    sim.run();
    const f = first!.failures;
    c.expect(first!.verdict === 'fail' && f.length === 1 && f[0]!.outcome === 'flaky', `the pull request does not pass: ${f[0]?.family} ${f[0]?.item} is ${f[0]?.outcome} (${f[0]?.note})`);
    c.expect(sim.sched.stats.confirmations === 1 && sim.runs.some(r => r.items === 1 && r.family === 'spec/native'), 'one more job ran, for that one script');
    c.expect(second!.items.cached === 239 && second!.items.run === 1, `the next request takes the other ${second!.items.cached} scripts from evidence and runs the flaky one again`);
    c.expect(sim.sched.flaky.size === 1, 'the scheduler remembers the item as flaky on these inputs');
    return { sim, checks: c.list, notes: ['confirm'] };
  },
};

export const slowNotHung: Scenario = {
  name: 'slow-not-hung',
  title: 'A job that times out under load is given one more, longer run',
  story:
    'The suite\'s declaration notes that xz\'s round-trip suite takes 14 minutes on a busy uu and over 20 beside Csmith; its timeout is 45. Here it runs four times slower than declared. ' +
    'The scheduler stops it at 45 minutes, keeps the runs it had finished, and gives the rest one more job with twice the time.',
  run() {
    const c = new Checks();
    const sim = cluster({}, { factor: job => (job.family === 'realworld-rt/xz' && job.attempt === 1 ? 4 : 1) });
    proveMain(sim);
    const t = edit(MAIN, ['apps/c'], 'dax.1');
    let view: RequestView | undefined;
    sim.at(0, () => sim.submit({ requester: 'dax', task: 'ladder-xz', event: 'checkpoint', tree: t.id, demands: [...ask(t, 'realworld/xz'), ...ask(t, 'realworld-rt/xz')] }, v => (view = v)));
    sim.run();
    const retry = sim.runs.filter(r => r.family === 'realworld-rt/xz')[1];
    c.expect(sim.sched.stats.timeouts === 1 && sim.sched.stats.retries === 1, 'one timeout, one retry');
    // the counts follow the suite's configured minimums (.gate.d/36-suites-realworld.ts), not this scenario
    const all = family('realworld-rt/xz').items.length;
    c.expect(!!retry && retry.items > 0 && retry.items < all, `the retry runs the ${retry?.items} runs the first attempt had not reached, not all ${all}`);
    c.expect(view!.verdict === 'pass', `the request passes after ${clock(took(view!))}`);
    const again = cluster({ retryTimeout: false }, { factor: job => (job.family === 'realworld-rt/xz' ? 4 : 1) });
    proveMain(again);
    let strict: RequestView | undefined;
    again.at(0, () => again.submit({ requester: 'dax', task: 'ladder-xz', event: 'checkpoint', tree: t.id, demands: ask(t, 'realworld-rt/xz') }, v => (strict = v)));
    again.run();
    c.expect(strict!.verdict === 'fail' && strict!.failures.every(f => f.outcome === 'timeout') && strict!.failures.length > 0 && strict!.failures.length < all, `without the retry it fails with ${strict!.failures.length} runs timed out, and says so: "${strict!.failures[0]?.note}"`);
    return { sim, checks: c.list, notes: ['timeout'] };
  },
};

export const hung: Scenario = {
  name: 'hung',
  title: 'A job that hangs fails as a timeout, twice, and nothing else waits for it',
  story:
    'The image check of apps/gb hangs. eve\'s checkpoint asks for it beside three other checks. ' +
    'It is stopped at its timeout, run once more with twice the time, stopped again, and reported as timed out. The other checks pass meanwhile and its core is the only one held.',
  run() {
    const c = new Checks();
    const sim = cluster({}, { hangs: job => job.family === 'gb/image-check' });
    proveMain(sim);
    let view: RequestView | undefined;
    sim.at(0, () => sim.submit(request('eve', 'gb-audio', 'checkpoint', edit(MAIN, ['apps/gb'], 'eve.1')), v => (view = v)));
    sim.run();
    const f = view!.failures;
    c.expect(view!.verdict === 'fail' && f.length === 1 && f[0]!.outcome === 'timeout', `the verdict is fail: ${f[0]?.family} ${f[0]?.outcome} (${f[0]?.note})`);
    c.expect(took(view!) > 45 * MIN && took(view!) < 46 * MIN, `it comes after ${clock(took(view!))}: 15 minutes, then 30`);
    c.expect(view!.items.run === family('test/apps/gb').items.length + 3 && sim.runs.filter(r => r.family !== 'gb/image-check').every(r => r.how === 'done' && r.end! < MIN), 'the other three checks passed within the first minute');
    return { sim, checks: c.list, notes: ['timeout'] };
  },
};

export const hostLost: Scenario = {
  name: 'host-lost',
  title: 'A host drops out: its jobs wait for it, and nobody is told "pass" meanwhile',
  story:
    'ada asks for the checkpoint of her AArch64 work and wants a report after three minutes whatever the state. bling drops off the network two and a half minutes in, and is back after eight. ' +
    'What bling had finished stays proven. Its running jobs are queued again. The three-minute report says what is known and what is owed.',
  run() {
    const c = new Checks();
    const sim = cluster();
    proveMain(sim);
    let view: RequestView | undefined;
    let why: string[] = [];
    const id = { v: '' };
    sim.at(0, () => (id.v = sim.submit(request('ada', 'a64-addr', 'checkpoint', edit(MAIN, ['packages/backend'], 'ada.1'), MAIN, { deadlineMs: 3 * MIN }), v => (view = v))));
    sim.at(150_000, () => sim.loseHost('bling'));
    sim.at(5 * MIN, () => (why = sim.sched.explain(id.v, sim.now)));
    sim.at(8 * MIN, () => sim.returnHost('bling'));
    sim.run();
    const interim = sim.interim[0];
    c.expect(!!interim && interim.verdict === null && interim.items.pending > 0, `after three minutes: no verdict, ${interim?.items.run} items known, ${interim?.items.pending} owed`);
    c.expect(why.length > 0 && why.every(l => l.includes('bling unreachable')), `asked why at five minutes: "${why[0]}"`);
    c.expect(sim.sched.stats.lost === 1 && sim.sched.stats.retries === 1, `${sim.sched.stats.lost} job was running on bling (apps/wasm's tests); it was queued again`);
    c.expect(view!.verdict === 'pass' && view!.finishedAt! > 8 * MIN, `the verdict, pass, comes at ${clock(view!.finishedAt!)}, after bling is back`);
    const before = sim.runs.filter(r => r.host === 'bling' && r.how === 'done' && r.end! < 150_000).length;
    const after = sim.runs.filter(r => r.host === 'bling' && r.start >= 8 * MIN).length;
    c.expect(before === 3 && after === 2, `${before} of its five AArch64 jobs had ended before the loss and did not run again; ${after} ran after it`);
    return { sim, checks: c.list, notes: ['host', 'retry'] };
  },
};

export const sickHost: Scenario = {
  name: 'sick-host',
  title: 'A host that fails every job fast does not eat the queue',
  story:
    'CTK-017 records a fresh copy on uu without node_modules: every runner died with ERR_MODULE_NOT_FOUND. A host like that ends jobs in seconds and so looks like the fastest host in the cluster. ' +
    'Here uu is broken for five minutes while ada and cy ask for `integrate`; vv, a second x86-64 machine without the corpora, is healthy. ' +
    'After three such failures in a row uu gets no jobs for two minutes, then one job as a probe, then four minutes, then a probe again.',
  run() {
    const c = new Checks();
    const script = (suspectAfter: number) => {
      const sim = cluster({ suspectAfter }, { infra: (_job, host, now) => (host === 'uu' && now < 5 * MIN ? 'ERR_MODULE_NOT_FOUND: node_modules is missing in the copy' : null) }, [HOSTS.uu, HOSTS.vv, HOSTS.bling]);
      proveMain(sim);
      const views: RequestView[] = [];
      sim.at(0, () => sim.submit(request('ada', 'gvn-loads', 'integrate', edit(MAIN, ['packages/mid'], 'ada.1')), v => views.push(v)));
      sim.at(5_000, () => sim.submit(request('cy', 'c-vla', 'integrate', edit(MAIN, ['apps/c'], 'cy.1')), v => views.push(v)));
      sim.run();
      return { sim, views };
    };
    const { sim, views } = script(3);
    const naive = script(1_000_000);
    c.expect(views.length === 2 && views.every(v => v.verdict === 'pass'), 'both requests pass, once uu is whole again');
    c.expect(sim.sched.stats.infra <= 8 && sim.sched.stats.drains === 2, `${sim.sched.stats.infra} jobs died on uu in all: the ones already started when it was found out, and one probe; it was paused ${sim.sched.stats.drains} times`);
    c.expect(sim.runs.some(r => r.host === 'vv' && r.start < 5 * MIN && r.how === 'done'), `meanwhile ${sim.runs.filter(r => r.host === 'vv' && r.start < 5 * MIN).length} jobs that need no corpus ran on vv`);
    const errors = naive.views.flatMap(v => v.failures).filter(f => f.outcome === 'error').length;
    c.expect(naive.views.every(v => v.verdict === 'incomplete') && naive.sim.sched.stats.infra > 5 * sim.sched.stats.infra, `without the pause, ${naive.sim.sched.stats.infra} jobs die on uu and both requests end incomplete, with ${errors} items never run`);
    return { sim, checks: c.list, notes: ['drain', 'host'] };
  },
};

export const nowhereToRun: Scenario = {
  name: 'nowhere-to-run',
  title: 'A check no host can run fails at once, with the reason',
  story:
    'The Game Boy ROMs are not on this uu. eve\'s checkpoint includes the image check, which needs them. And bo asks for an AArch64 run in a cluster that has no AArch64 host. ' +
    'Neither may be skipped quietly and neither may wait for ever: both end incomplete, naming what is missing.',
  run() {
    const c = new Checks();
    const uu = { ...HOSTS.uu, data: HOSTS.uu.data.filter(d => d !== 'data:gb-roms') };
    const sim = cluster({}, {}, [uu]);
    proveMain(sim);
    let eve: RequestView | undefined;
    let bo: RequestView | undefined;
    sim.at(0, () => sim.submit(request('eve', 'gb-audio', 'checkpoint', edit(MAIN, ['apps/gb'], 'eve.1')), v => (eve = v)));
    sim.at(0, () => sim.submit(request('bo', 'a64-addr', 'test', edit(MAIN, ['packages/backend'], 'bo.1')), v => (bo = v)));
    sim.run();
    c.expect(eve!.verdict === 'incomplete' && eve!.failures.length === 1, `eve's verdict is incomplete, not pass: ${eve!.failures[0]?.family}: ${eve!.failures[0]?.note}`);
    c.expect(eve!.items.run === family('test/apps/gb').items.length + 3, 'her other three checks ran and passed');
    c.expect(bo!.verdict === 'incomplete' && bo!.failures.every(f => f.note === 'no arm64 host') && took(bo!) < 30_000, `bo's is incomplete after ${clock(took(bo!))}: ${bo!.failures.length} items, "${bo!.failures[0]?.note}"; his x86-64 test file ran`);
    return { sim, checks: c.list, notes: ['unrunnable'] };
  },
};

export const restart: Scenario = {
  name: 'scheduler-restart',
  title: 'The scheduler restarts in the middle of everything',
  story:
    'ada and cy have `integrate` running, with jobs on both hosts and many queued. The scheduler process dies and a new one starts from its last snapshot, which is plain JSON. ' +
    'The hosts\' jobs never noticed. Nothing should run twice, nothing should be lost, and what was proven before must still be evidence afterwards.',
  run() {
    const c = new Checks();
    const script = (restartAt: number | null) => {
      const sim = cluster();
      proveMain(sim);
      const views: Record<string, RequestView> = {};
      const t = edit(MAIN, ['packages/mid'], 'ada.1');
      sim.at(0, () =>
        sim.submit(request('ada', 'gvn-loads', 'integrate', t), v => {
          views['ada integrate'] = v;
          sim.after(MIN, () => sim.submit(request('ada', 'gvn-loads', 'pr', t), p => (views['ada pr'] = p)));
        }),
      );
      sim.at(5_000, () => sim.submit(request('cy', 'c-vla', 'integrate', edit(MAIN, ['apps/c'], 'cy.1')), v => (views['cy integrate'] = v)));
      if (restartAt !== null) sim.at(restartAt, () => sim.restartScheduler());
      sim.run();
      return { sim, views };
    };
    const { sim, views } = script(3 * MIN);
    const calm = script(null);
    const ids = sim.runs.map(r => r.job);
    const when = (v: Record<string, RequestView>): string => Object.entries(v).sort().map(([k, x]) => `${k} ${clock(x.finishedAt!)}`).join(', ');
    c.expect(new Set(ids).size === ids.length && ids.length === calm.sim.runs.length, `${ids.length} jobs ran, each once: as many as without the restart`);
    c.expect(Object.keys(views).length === 3 && Object.values(views).every(v => v.verdict === 'pass'), 'all three requests pass');
    c.expect(when(views) === when(calm.views), `their verdicts come when they would have without it: ${when(views)}`);
    const before = sim.runs.filter(r => r.how === 'done' && r.start < 3 * MIN && r.end! > 3 * MIN).length;
    c.expect(before > 0, `${before} jobs that were running across the restart reported to the new scheduler and were accepted`);
    c.expect(views['ada pr']!.items.run === 0 && views['ada pr']!.items.cached > 4000, `ada's pull request, asked for afterwards, needs no job: ${views['ada pr']!.items.cached} items from evidence, some of it proven before the restart`);
    return { sim, checks: c.list };
  },
};
