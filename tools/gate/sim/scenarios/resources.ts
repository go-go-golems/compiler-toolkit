// resources.ts — things other than cores: a board and a timing CPU that one job holds at a time, corpora that are
// on one host only, a machine that joins, and jobs that must run in order.

import type { RequestView } from '../../src/types.ts';
import { Checks, cluster, proveMain, took } from '../kit.ts';
import type { Scenario } from '../kit.ts';
import { HOSTS, MAIN, MIN, ask, edit, family, request } from '../model.ts';
import { clock, numbers } from '../report.ts';

export const exclusive: Scenario = {
  name: 'one-at-a-time',
  title: 'The P4 board and the timing CPUs take one job at a time',
  story:
    'gus and hal both changed the RV32 backend, and each checkpoint ends with the spec suite on the ESP32-P4 board, nine minutes. ivy and jon each ask for a timed benchmark run on uu\'s reserved CPUs, six minutes. dax\'s pull request keeps uu\'s other cores busy throughout. ' +
    'The board runs must not overlap, nor the timed runs, and neither waits for the cores of the gate.',
  run() {
    const c = new Checks();
    const sim = cluster();
    proveMain(sim);
    const views: Record<string, RequestView> = {};
    let why: string[] = [];
    const ids: Record<string, string> = {};
    sim.at(0, () => sim.submit(request('dax', 'pass-api', 'pr', edit(MAIN, ['packages/toolkit'], 'dax.1')), v => (views['dax'] = v)));
    for (const [who, at] of [['gus', 0], ['hal', 10_000]] as const)
      sim.at(at, () => (ids[who] = sim.submit(request(who, 'rv32-sched', 'checkpoint', edit(MAIN, ['packages/backend'], `${who}.1`)), v => (views[who] = v))));
    for (const [who, at] of [['ivy', 0], ['jon', 5_000]] as const) {
      const t = edit(MAIN, ['tools/bench'], `${who}.1`);
      sim.at(at, () => sim.submit({ requester: who, task: 'timing', event: 'timing', tree: t.id, demands: ask(t, 'bench/timed', { arch: 'x64' }) }, v => (views[who] = v)));
    }
    sim.at(MIN, () => (why = sim.sched.explain(ids['hal']!, sim.now)));
    sim.run();
    const of = (f: string) => sim.runs.filter(r => r.family === f).sort((a, b) => a.start - b.start);
    const board = of('p4/spec');
    const timed = of('bench/timed');
    c.expect(board.length === 2 && board[1]!.start >= board[0]!.end!, `the board: ${board.map(r => `${clock(r.start)} to ${clock(r.end!)}`).join(', then ')}`);
    c.expect(timed.length === 2 && timed[1]!.start >= timed[0]!.end!, `the timing CPUs: ${timed.map(r => `${clock(r.start)} to ${clock(r.end!)}`).join(', then ')}`);
    c.expect(board[0]!.start < 60_000 && timed[0]!.start < 5_000, 'the first of each starts at once, though the pull request has uu busy');
    const waiting = why.find(l => l.includes('board:p4'));
    c.expect(!!waiting, `hal, asking why at one minute, is told: "${waiting}"`);
    c.expect(Object.values(views).length === 5 && Object.values(views).every(v => v.verdict === 'pass'), 'all five requests pass');
    return { sim, checks: c.list };
  },
};

export const secondHost: Scenario = {
  name: 'a-machine-joins',
  title: 'A second x86-64 machine joins: it takes what it can run',
  story:
    'ada and cy ask for `integrate`. Three minutes in, vv joins: eight cores, x86-64, with the spec data and wasi-libc but none of the corpora. ' +
    'Jobs that need a corpus keep to uu; everything else may go to vv.',
  run() {
    const c = new Checks();
    const script = (join: boolean) => {
      const sim = cluster();
      proveMain(sim);
      const views: RequestView[] = [];
      sim.at(0, () => sim.submit(request('ada', 'gvn-loads', 'integrate', edit(MAIN, ['packages/mid'], 'ada.1')), v => views.push(v)));
      sim.at(5_000, () => sim.submit(request('cy', 'c-vla', 'integrate', edit(MAIN, ['apps/c'], 'cy.1')), v => views.push(v)));
      if (join) sim.at(3 * MIN, () => sim.addHost(HOSTS.vv));
      sim.run();
      return { sim, views };
    };
    const { sim, views } = script(true);
    const without = script(false);
    const onVv = sim.runs.filter(r => r.host === 'vv');
    const misplaced = onVv.filter(r => (family(r.family, r.variant || undefined).needs ?? []).some(n => !HOSTS.vv.data.includes(n)));
    c.expect(onVv.length > 0 && onVv.every(r => r.start >= 3 * MIN), `${onVv.length} jobs ran on vv after it joined: ${[...new Set(onVv.map(r => r.family))].slice(0, 4).join(', ')} …`);
    c.expect(misplaced.length === 0, 'none of them needed data vv does not have');
    c.expect(views.every(v => v.verdict === 'pass'), 'both requests pass');
    const last = (s: typeof sim): number => numbers(s).makespanMs;
    c.expect(last(sim) < last(without.sim), `the last verdict comes at ${clock(last(sim))} instead of ${clock(last(without.sim))}: most of this work is the ladder, which only uu can run`);
    return { sim, checks: c.list, notes: ['host'] };
  },
};

export const buildOnce: Scenario = {
  name: 'build-once',
  title: 'Jobs in order: compile the corpus once, then every engine',
  story:
    'Today each engine\'s torture job compiles the 1,644 programs itself (55 seconds of each run). Here cy\'s request compiles them once and runs the three engines after it. ' +
    'In a second run of the scenario three programs fail to compile: the engines must not run, and must not be reported as passed.',
  run() {
    const c = new Checks();
    const script = (broken: boolean) => {
      const sim = cluster({}, { outcome: (job, item) => (broken && job.family === 'corpus/torture-build' && ['prog3', 'prog40', 'prog41'].includes(item) ? 'fail' : 'pass') });
      proveMain(sim);
      const t = edit(MAIN, ['apps/c'], 'cy.1');
      let view: RequestView | undefined;
      const engines = ['native', 'interp', 'rv32emu'].flatMap(e => ask(t, 'corpus/torture', { variant: `engine=${e}`, after: ['build'] }));
      sim.at(0, () => sim.submit({ requester: 'cy', task: 'c-vla', event: 'checkpoint', tree: t.id, demands: [...ask(t, 'corpus/torture-build', { label: 'build' }), ...engines] }, v => (view = v)));
      sim.run();
      return { sim, view: view! };
    };
    const { sim, view } = script(false);
    const bad = script(true);
    const build = sim.runs.find(r => r.family === 'corpus/torture-build')!;
    const rest = sim.runs.filter(r => r.family === 'corpus/torture');
    c.expect(rest.length === 3 && rest.every(r => r.start >= build.end!), `the three engines start when the build ends, at ${clock(build.end!)}`);
    c.expect(view.verdict === 'pass', `the request passes after ${clock(took(view))}`);
    c.expect(bad.sim.runs.length === 1, 'when the build fails, no engine job runs');
    const f = bad.view.failures;
    c.expect(bad.view.verdict === 'fail' && f.filter(x => x.outcome === 'fail').length === 3 && f.filter(x => x.outcome === 'not-run').length === ['native', 'interp', 'rv32emu'].reduce((n, e) => n + family('corpus/torture', `engine=${e}`).items.length, 0), `the verdict is fail after ${clock(took(bad.view))}: 3 programs failed to compile, ${f.filter(x => x.outcome === 'not-run').length} runs are reported as not run ("${f.find(x => x.outcome === 'not-run')?.note}")`);
    return { sim, checks: c.list };
  },
};
