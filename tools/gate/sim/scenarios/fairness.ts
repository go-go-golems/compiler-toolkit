// fairness.ts — who waits, and for how long: an agent waiting on an answer beside long runs, wide jobs beside narrow
// ones, three agents on four AArch64 cores, background work that yields, and classes that must not starve.

import { TODAY } from '../../src/policy.ts';
import type { RequestView } from '../../src/types.ts';
import { Checks, cluster, loop, mean, proveMain, took, waited } from '../kit.ts';
import type { Scenario } from '../kit.ts';
import { MAIN, MIN, affected, ask, edit, request } from '../model.ts';
import { clock, compare, numbers } from '../report.ts';

export const waitingOnAnAnswer: Scenario = {
  name: 'waiting-on-an-answer',
  title: 'A short test does not wait behind two long runs',
  story:
    'dax asks for `pr` on a change to the toolkit, which reaches every suite. fay asks for `integrate` on a C front-end change. A minute later eve starts iterating on join ordering in apps/query: a ten-second `test`, forty seconds of thought, twelve times. ' +
    'A `test` outranks the long runs, and the long runs leave two of uu\'s twelve cores free for work like hers. Today, eve would wait for one of uu\'s two slots.',
  run() {
    const c = new Checks();
    const script = (policy: Parameters<typeof cluster>[0]) => {
      const sim = cluster(policy);
      proveMain(sim);
      const views: Record<string, RequestView> = {};
      sim.at(0, () => sim.submit(request('dax', 'pass-api', 'pr', edit(MAIN, ['packages/toolkit'], 'dax.1')), v => (views['dax'] = v)));
      sim.at(20_000, () => sim.submit(request('fay', 'c-vla', 'integrate', edit(MAIN, ['apps/c'], 'fay.1')), v => (views['fay'] = v)));
      const eve = loop(sim, 'eve', 'query-joins', { start: 60_000, iterations: 12, thinkMs: 40_000 });
      sim.run();
      return { sim, views, eve };
    };
    const { sim, views, eve } = script({});
    const old = script(TODAY);
    const times = eve.tests.map(took);
    const last = (tests: RequestView[]): number => Math.max(...tests.map(v => v.finishedAt!));
    c.expect(eve.tests.length === 12 && eve.tests.every(v => v.verdict === 'pass'), 'eve gets twelve verdicts');
    c.expect(Math.max(...times) < 20_000, `each of eve's tests takes ${clock(mean(times))} on average, the longest ${clock(Math.max(...times))}`);
    c.expect(Math.max(...eve.tests.map(waited)) === 0, 'none of them waits for a core');
    c.expect(took(old.eve.tests[0]!) > 15 * MIN, `today her first test takes ${clock(took(old.eve.tests[0]!))}: both slots of uu are held until a long run ends`);
    c.expect(last(old.eve.tests) > 2 * last(eve.tests), `her twelfth verdict comes at ${clock(last(eve.tests))}; today at ${clock(last(old.eve.tests))}`);
    c.expect(views['dax']!.verdict === 'pass' && views['fay']!.verdict === 'pass', `the long runs pass: dax after ${clock(took(views['dax']!))}, fay after ${clock(took(views['fay']!))}`);
    return { sim, checks: c.list, blocks: [{ title: 'Against today\'s gate', lines: compare(['gated', numbers(sim)], ['today', numbers(old.sim)]) }] };
  },
};

export const wideJob: Scenario = {
  name: 'wide-job',
  title: 'A wide job is not starved by a stream of narrow ones',
  story:
    'A Csmith campaign of 2,000 seeds runs as forty two-core batches, here not preemptible, and keeps uu busy. Thirty seconds in, gil asks for a checkpoint whose torture run is eight cores wide. ' +
    'It outranks the campaign but never fits in the two cores a finished batch frees. With backfilling, it reserves its start and batches run only where they do not delay it.',
  run() {
    const c = new Checks();
    const script = (backfill: boolean) => {
      const sim = cluster({ backfill });
      proveMain(sim);
      const t = edit(MAIN, ['apps/c'], 'gil.1');
      let wide: RequestView | undefined;
      let fuzz: RequestView | undefined;
      sim.at(0, () => sim.submit({ requester: 'fuzz', task: 'csmith', event: 'campaign', tree: t.id, demands: ask(t, 'csmith', { maxItems: 50 }) }, v => (fuzz = v)));
      sim.at(30_000, () => sim.submit({ requester: 'gil', task: 'c-vla', event: 'checkpoint', tree: t.id, demands: ask(t, 'corpus/torture', { cores: 8 }) }, v => (wide = v)));
      sim.run();
      return { sim, wide: wide!, fuzz: fuzz! };
    };
    const { sim, wide, fuzz } = script(true);
    const greedy = script(false);
    c.expect(waited(wide) < 60_000, `with backfilling the wide job starts ${clock(waited(wide))} after it was asked for`);
    c.expect(waited(greedy.wide) > 4 * MIN, `without, it waits ${clock(waited(greedy.wide))}: until no batch is left to take the cores`);
    c.expect(wide.verdict === 'pass' && fuzz.verdict === 'pass', 'both pass');
    const end = (r: typeof greedy): number => Math.max(r.wide.finishedAt!, r.fuzz.finishedAt!);
    c.expect(end({ sim, wide, fuzz }) <= end(greedy) + 30_000, `all of it is done at ${clock(end({ sim, wide, fuzz }))} (${clock(end(greedy))} without backfilling): holding cores for the wide job cost next to nothing overall`);
    return { sim, checks: c.list };
  },
};

export const armBottleneck: Scenario = {
  name: 'arm64-bottleneck',
  title: 'Three agents on four AArch64 cores',
  story:
    'ada asks for the checkpoint of her AArch64 work: three spec runs, apps/wasm\'s tests (four cores wide) and the benchmarks\' checksums, all on bling. bo and cy iterate on AArch64 changes of their own, each `test` a forty-script spec run on bling. ' +
    'The two who iterate should wait about equally, and the checkpoint, though outranked, must still end.',
  run() {
    const c = new Checks();
    const sim = cluster();
    proveMain(sim);
    let cp: RequestView | undefined;
    sim.at(0, () => sim.submit(request('ada', 'a64-addr', 'checkpoint', edit(MAIN, ['packages/backend'], 'ada.1')), v => (cp = v)));
    const bo = loop(sim, 'bo', 'a64-addr', { start: 5_000, iterations: 10, thinkMs: 15_000 });
    const cy = loop(sim, 'cy', 'a64-addr', { start: 8_000, iterations: 10, thinkMs: 15_000 });
    sim.run();
    const b = mean(bo.tests.map(took));
    const y = mean(cy.tests.map(took));
    c.expect(bo.tests.length === 10 && cy.tests.length === 10, 'bo and cy each get ten verdicts');
    c.expect(Math.abs(b - y) < 0.25 * Math.max(b, y), `their tests take about the same: bo ${clock(b)}, cy ${clock(y)} on average`);
    c.expect(cp?.verdict === 'pass' && took(cp) < 10 * MIN, `ada's checkpoint ends after ${cp ? clock(took(cp)) : 'never'}`);
    const u = numbers(sim).utilization;
    c.expect(u['bling']! > 2 * u['uu']!, `bling is the bottleneck: ${Math.round(u['bling']! * 100)}% busy, uu ${Math.round(u['uu']! * 100)}%`);
    return { sim, checks: c.list };
  },
};

export const sweepYields: Scenario = {
  name: 'sweep-yields',
  title: 'Background work yields, and keeps what it finished',
  story:
    'ada\'s background sweep runs everything her mid change reaches, each suite one preemptible job, the longest first. Four minutes in, xz, zstd and micropython, each minutes long, hold every core of uu. bo asks for a ten-second `test`. ' +
    'Work that can be stopped at once may use the cores other long work must leave free; an urgent job that has waited two seconds stops the piece that started last. The items that piece had finished stay proven, and a new job takes the rest.',
  run() {
    const c = new Checks();
    const script = (policy: Parameters<typeof cluster>[0]) => {
      const sim = cluster(policy);
      proveMain(sim);
      let test: RequestView | undefined;
      let sweep: RequestView | undefined;
      const t = edit(MAIN, ['packages/mid'], 'ada.1');
      sim.at(0, () => sim.submit({ requester: 'ada', task: 'gvn-loads', event: 'sweep', tree: t.id, demands: affected(t, MAIN, { preemptible: true }) }, v => (sweep = v)));
      sim.at(4 * MIN, () => sim.submit(request('bo', 'query-joins', 'test', edit(MAIN, ['apps/query'], 'bo.1')), v => (test = v)));
      sim.run();
      return { sim, test: test!, sweep: sweep! };
    };
    const off = { enabled: false, forRankAtMost: 2, victimsRankAtLeast: 3, afterMs: 2_000 };
    const { sim, test, sweep } = script({});
    const spare = script({ preempt: off }); // no preemption: the sweep leaves two cores free instead
    const neither = script({ preempt: off, headroom: { share: 0, forRankAtMost: 1, windowMs: 0, fillRankAtLeast: 5 } });
    c.expect(waited(test) <= 4_000, `bo's test starts ${clock(waited(test))} after it was asked for`);
    const stopped = sim.runs.filter(r => r.how.startsWith('preempted'));
    const old = stopped[0] && sim.sched.jobs.get(stopped[0].job);
    const next = old?.replacedBy ? sim.sched.jobs.get(old.replacedBy) : undefined;
    c.expect(stopped.length === 1 && !!next && next.items.length < old!.items.length, `one piece was stopped: ${old?.family}, with ${old ? old.items.length - (next?.items.length ?? 0) : '?'} of its ${old?.items.length} items done; the other ${next?.items.length} went to a new job`);
    c.expect(sweep.verdict === 'pass' && sweep.items.run === sweep.items.total, `the sweep still proves all ${sweep.items.total} of its items`);
    c.expect(waited(neither.test) > MIN, `with neither preemption nor spare cores, bo waits ${clock(waited(neither.test))} for a long piece to end`);
    c.expect(waited(spare.test) === 0 && took(spare.sweep) > took(sweep) + MIN, `with spare cores and no preemption bo does not wait, but the sweep, on ten cores, ends at ${clock(spare.sweep.finishedAt!)} instead of ${clock(sweep.finishedAt!)}`);
    return { sim, checks: c.list, notes: ['preempt'] };
  },
};

export const campaignInTheGaps: Scenario = {
  name: 'campaign-in-the-gaps',
  title: 'A campaign fills idle cores without slowing anyone waiting',
  story:
    'ada and eve iterate for ten minutes; their tests need a few cores for a few seconds at a time, and uu is mostly idle. The same ten minutes with a Csmith campaign of 2,000 seeds in the queue at the lowest rank.',
  run() {
    const c = new Checks();
    const script = (campaign: boolean) => {
      const sim = cluster();
      proveMain(sim);
      const ada = loop(sim, 'ada', 'gvn-loads', { iterations: 10, thinkMs: 30_000 });
      const eve = loop(sim, 'eve', 'query-joins', { start: 7_000, iterations: 12, thinkMs: 35_000 });
      let fuzz: RequestView | undefined;
      if (campaign) sim.at(0, () => sim.submit({ requester: 'fuzz', task: 'csmith', event: 'campaign', tree: 'main', demands: ask(MAIN, 'csmith', { maxItems: 50, preemptible: true }).map(d => ({ ...d, inputs: `${d.inputs}-campaign` })) }, v => (fuzz = v)));
      sim.run();
      return { sim, tests: [...ada.tests, ...eve.tests], fuzz };
    };
    const { sim, tests, fuzz } = script(true);
    const quiet = script(false);
    const busy = (s: typeof sim): number => numbers(s).coreMin;
    c.expect(fuzz?.verdict === 'pass', `the campaign's 2,000 seeds are done at ${fuzz ? clock(fuzz.finishedAt!) : 'never'}`);
    c.expect(mean(tests.map(took)) < mean(quiet.tests.map(took)) + 3_000, `tests take ${clock(mean(tests.map(took)))} on average with the campaign, ${clock(mean(quiet.tests.map(took)))} without`);
    c.expect(busy(sim) > 3 * busy(quiet.sim), `uu did ${busy(sim).toFixed(0)} core-minutes of work instead of ${busy(quiet.sim).toFixed(0)}`);
    c.expect(tests.length === 22 && tests.every(v => v.verdict === 'pass'), 'all 22 tests pass');
    return { sim, checks: c.list, notes: ['preempt'] };
  },
};

export const noClassStarves: Scenario = {
  name: 'no-class-starves',
  title: 'The lowest rank still gets its turn',
  story:
    'Three agents keep uu saturated with `integrate` requests, one after another, for forty minutes. A Csmith campaign waits at the lowest rank. ' +
    'Each five minutes a job waits raises it one rank, so after thirty minutes nothing ranks above it; among equals the campaign\'s requester has used the least and goes first.',
  run() {
    const c = new Checks();
    const script = (agingMs: number) => {
      const sim = cluster({ agingMs });
      proveMain(sim);
      for (const [who, feature, unit] of [['ada', 'gvn-loads', 'packages/mid'], ['cy', 'c-vla', 'apps/c'], ['dax', 'pass-api', 'packages/toolkit']] as const) {
        let n = 0;
        const again = (): void => {
          if (sim.now > 40 * MIN) return;
          sim.submit(request(who, feature, 'integrate', edit(MAIN, [unit], `${who}.${++n}`)), again);
        };
        sim.at(0, again);
      }
      sim.at(0, () => sim.submit({ requester: 'fuzz', task: 'csmith', event: 'campaign', tree: 'main', demands: ask(MAIN, 'csmith', { maxItems: 50 }).map(d => ({ ...d, inputs: `${d.inputs}-campaign` })) }));
      sim.run(40 * MIN);
      const fuzz = [...sim.sched.requests.values()].find(r => r.spec.requester === 'fuzz')!;
      return { sim, done: sim.sched.view(fuzz.id).items.run };
    };
    const { sim, done } = script(5 * MIN);
    const never = script(0);
    c.expect(done >= 500, `with aging, ${done} of the campaign's 2,000 seeds have run after forty minutes`);
    c.expect(never.done === 0, `without it, ${never.done}: there is always an integrate job to run first`);
    const first = sim.runs.find(r => r.family === 'csmith');
    c.expect(!!first && first.start >= 30 * MIN && first.start <= 37 * MIN, `its first batch starts at ${first ? clock(first.start) : 'never'}: after thirty minutes (six ranks, five minutes each) it is first in line, and starts when cores come free`);
    return { sim, checks: c.list };
  },
};
