// remote.test.ts — the server's driver (remote.ts) with a host executor (hostd.ts) on this machine and real agents
// (tools/gate/agent.ts --job) in a tree of their own: a copy of tools/gate, and fake suites (fixtures/items-runner.mjs)
// that each demand carries as the client resolved them (`run`: the tree has no .gate.d/, and no job reads one). Items are listed on the host before submission, lines stream back as each item
// ends, a suite run whole reports one line with its records, a preempted job keeps what it finished, and a host whose
// executor goes away is lost, then reconciled when one is back. Every suite's job runs enforced where strace runs: one that reads a file
// of the tree it does not declare fails every item, naming the file.

import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test, { after } from 'node:test';
import { fileURLToPath } from 'node:url';
import type { Host, Suite } from '../types.ts';
import { haveStrace } from '../enforce.ts';
import { resolve as resolveInputs } from '../inputs.ts';
import { needsOf } from '../src/catalogue.ts';
import { Hostd } from '../src/hostd.ts';
import { Remote } from '../src/remote.ts';
import type { Link } from '../src/remote.ts';
import type { Demand, Policy, RequestSpec } from '../src/types.ts';
import { DEFAULT as DEFAULT_POLICY } from '../src/policy.ts';
import { judgeRequest, renderVerdict, submittedVerdict } from '../src/verdict.ts';
import { allowedOf, ledgerLines } from '../src/cli.ts';
import { render } from '../src/render.ts';
import { until } from './sched-helpers.ts';
import { query } from '../src/db.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
const GATE = join(HERE, '..');
const RUNNER = join(HERE, 'fixtures/items-runner.mjs');
const tmp = mkdtempSync(join(tmpdir(), 'gated-remote-'));
after(() => rmSync(tmp, { recursive: true, force: true }));

const suite = (name: string, mode: string, over: Partial<Suite> = {}): Suite => ({
  name,
  what: name,
  cwd: '.',
  argv: ['node', RUNNER, mode, '40'],
  list: ['node', RUNNER, 'list', '20'],
  report: 'records',
  arch: ['x64'],
  jobs: 1,
  minutes: 0.1,
  timeout: 2,
  workspaces: ['w'],
  expect: { k: { min: 20 } },
  tiers: ['full'],
  ...over,
});
const SUITES: Suite[] = [
  suite('listed', 'run'),
  // 20 items of 800 ms: the preemption test's margin for listing the test's items on a loaded machine (it failed at
  // 400 ms in a full run of the gate's tests beside CTK-041's batch tests: the slow job ended before it was preempted)
  suite('slow', 'run', { argv: ['node', RUNNER, 'run', '800'] }),
  suite('whole', 'whole', { list: undefined, expect: { a: { min: 2 }, b: { min: 1 } } }),
  suite('known', 'run', { expect: { k: { min: 18 } }, failuresAllowed: 'two programs it refuses' }),
  suite('peeker', 'peek'),
  suite('declared', 'peek', { inputs: { paths: ['secret.txt'] } }),
  // runners that die before their first line: listed, and run whole (CTK-035)
  suite('crashing', 'crash'),
  suite('spinning', 'spin', { argv: ['node', RUNNER, 'spin', '120'] }),
  // elastic (CTK-041): its items in runner processes of at most 4, as many at once as its grant
  suite('batched', 'run', { upTo: 4, batch: 4 }),
  suite('crashing-whole', 'crash', { list: undefined }),
  // its fetch makes $CTK_THIRD_PARTY/new-data (FETCH); it fails unless that is there
  suite('fetching', 'run', { fetch: ['new-data'], env: { CHECK: '{thirdParty}/new-data' }, argv: ['node', '-e', "if (!require('fs').existsSync(process.env.CHECK)) process.exit(3); require('child_process').execFileSync(process.execPath, [process.argv[1], 'run', '1'], { stdio: 'inherit' })", RUNNER] }),
];
const BROKEN = { name: 'broken-data', what: 'data whose fetch fails', argv: ['node', '-e', "console.error('Error: ENOTEMPTY: directory not empty, rename'); process.exit(1)"] };
const FETCH = { name: 'new-data', what: "a branch's new data", argv: ['node', '-e', "require('fs').mkdirSync(process.env.CTK_THIRD_PARTY + '/new-data', { recursive: true })"] };

const TREE = 'abc123';
/** a host root with one tree: tools/gate, and node_modules as npm would leave it for no packages */
function hostRoot(name: string): string {
  const root = join(tmp, name);
  const tree = join(root, 'gated', 'trees', TREE);
  for (const e of readdirSync(GATE)) if (e !== 'out' && e !== 'node_modules' && e !== 'test') cpSync(join(GATE, e), join(tree, 'tools/gate', e), { recursive: true });
  writeFileSync(join(tree, 'package.json'), JSON.stringify({ name: 'fake', private: true }));
  writeFileSync(join(tree, 'package-lock.json'), JSON.stringify({ lockfileVersion: 3, packages: {} }));
  mkdirSync(join(tree, 'node_modules'), { recursive: true });
  writeFileSync(join(tree, 'node_modules', '.package-lock.json'), JSON.stringify({ lockfileVersion: 3, packages: {} }));
  writeFileSync(join(tree, 'secret.txt'), 'a file of the tree that only `declared` declares\n');
  writeFileSync(join(tree, '.complete'), '');
  return root;
}

const HOST = (root: string): Host => ({ name: 'here', arch: 'x64', root, env: {}, cores: ['0', '1', '2', '3']});

/** a Remote and an executor joined by a link, as the server joins them (asynchronously, as a pipe would); `node`: the
 * executor's node for its jobs and listers */
function cluster(root: string, lostAfterMs = 60_000, node?: string, policy?: Partial<Policy>) {
  // enforced where strace runs: not inside an enforced gate's job, which is traced already (strace does not nest)
  const remote = new Remote({ hosts: [{ spec: { name: 'here', arch: 'x64', cores: 4, data: ['data:spec'] }, cpus: [] }], state: join(root, 'state'), lostAfterMs, enforce: haveStrace(), ...(policy ? { policy } : {}) });
  const join_ = () => {
    let d: Hostd | null = null;
    const link: Link = { send: o => setImmediate(() => d?.handle(o as Record<string, unknown>)), close: () => d?.stop() };
    d = new Hostd(HOST(root), o => setImmediate(() => remote.event('here', o as Record<string, unknown>)), node ? { node } : {});
    remote.attach('here', link);
    d.start();
    return { d, link };
  };
  return { remote, join: join_ };
}

/** the item lines a job has sent so far (the scheduler counts its items when it ends) */
const linesOf = (root: string, job: string): number => {
  try {
    return readFileSync(join(root, 'state', 'lines', `${job}.jsonl`), 'utf8').split('\n').filter(Boolean).length;
  } catch {
    return 0;
  }
};

/** the jobs of a remote, for a failure message */
const jobsOf = (remote: Remote, root: string): string => `jobs: ${[...remote.sched.jobs.values()].map(j => `${j.id} ${j.family} ${j.state} (${linesOf(root, j.id)} item lines)`).join(', ') || 'none'}; host ${remote.sched.hosts.get('here')?.state}`;

const run = (name: string): Demand['run'] => {
  const s = SUITES.find(x => x.name === name)!;
  return { tool: 'tools/gate', suite: s, inputs: resolveInputs(s, []) };
};
const demand = (name: string, over: Partial<Demand> = {}): Demand => ({ family: name, variant: '', arch: 'x64', items: [name], inputs: 'x', strength: 'required', cores: 1, fixedMs: 100, perItemMs: 100, timeoutMs: 60_000, suite: name, itemize: true, run: run(name), ...over });
const request = (event: RequestSpec['event'], demands: Demand[], requester = 'ada'): RequestSpec => ({ requester, task: event, event, tree: TREE, demands });

test('remote: items listed on the host, lines streamed per item, a suite run whole, known failures by count', async () => {
  const root = hostRoot('one');
  const { remote, join: attach } = cluster(root);
  const ex = attach();
  try {
    const { id, notes } = await remote.submit(request('checkpoint', [demand('listed'), demand('whole', { itemize: false }), demand('known', { items: ['bad1', 'bad2', ...Array.from({ length: 18 }, (_, i) => `i${i + 1}`)], itemize: false })]));
    assert.match(notes.join('\n'), /listed 1 of 1 suites' items on here/);
    const v = await remote.report(id);
    assert.equal(v.verdict, 'fail', 'the scheduler sees the two known failures as failures');
    assert.equal(submittedVerdict(remote.records(id)), 'pass');
    assert.equal(submittedVerdict(remote.records(id).map(d => ({ ...d, submitted: undefined }))), undefined);
    const judged = judgeRequest(remote.records(id), SUITES);
    assert.deepEqual(judged.demands.map(x => [x.d.suite, x.ok, x.records.map(r => `${r.runnerKey} ${r.passed}/${r.failed}`).join(',')]), [
      ['listed', true, 'k 20/0'],
      ['whole', true, 'a 2/0,b 1/0'],
      ['known', true, 'k 18/2'],
    ]);
    assert.equal(judged.ok, true, 'by the suites\' counts, the request passes');
    assert.equal(remote.sched.ledger(id).length, 20 + 1 + 20);
  } finally {
    ex.d.stop();
    await remote.close();
  }
});

test('remote: a preempted job keeps what it finished; the rest runs in a new job', async () => {
  const root = hostRoot('two');
  const { remote, join: attach } = cluster(root);
  const ex = attach();
  try {
    // a preemptible pr job on all four cores, then a test that needs one
    const pr = await remote.submit(request('pr', [demand('slow', { cores: 4, preemptible: true, itemize: true })], 'bo'));
    // once the pr job runs and has finished some of its 20 items (800 ms each): its agent is up and can be stopped, and
    // the test, which preempts after waiting preempt.afterMs (2 s), has items left to take. (A fixed 1.5 s was not
    // enough where a job's agent took longer to start: the stop came before it had a process, and it ran to the end.)
    const slowJob = () => [...remote.sched.jobs.values()].find(j => j.family === 'slow');
    await until(
      'the slow job to run and finish some, not all, of its items',
      () => {
        const j = slowJob();
        const n = j ? linesOf(root, j.id) : 0;
        return j?.state === 'running' && n >= 1 && n < 20;
      },
      () => jobsOf(remote, root),
    );
    const t = await remote.submit(request('test', [demand('listed', { inputs: 'y' })]));
    const [vt, vp] = await Promise.all([remote.report(t.id), remote.report(pr.id)]);
    assert.deepEqual([vt.verdict, vp.verdict], ['pass', 'pass']);
    const slow = [...remote.sched.jobs.values()].filter(j => j.family === 'slow');
    assert.ok(slow.length >= 2, `the slow suite ran in ${slow.length} jobs`);
    assert.ok(remote.sched.stats.preemptions >= 1);
    const first = slow[0]!;
    assert.ok(first.items.length === 20 && slow[1]!.items.length < 20 && slow[1]!.items.length > 0, `the second job has the ${slow[1]!.items.length} items the first had not finished`);
    const judged = judgeRequest(remote.records(pr.id), SUITES);
    assert.equal(judged.ok, true, judged.demands.flatMap(x => x.verdicts.filter(v => !v.ok).map(v => v.message)).join('\n'));
  } finally {
    ex.d.stop();
    await remote.close();
  }
});

test('remote: a host whose executor goes away is lost; its jobs run again when one is back', async () => {
  const root = hostRoot('three');
  const { remote, join: attach } = cluster(root, 600);
  let ex = attach();
  try {
    const { id } = await remote.submit(request('checkpoint', [demand('slow')]));
    // its job runs on the host (an item line came back), then the executor's link drops: no new jobs meanwhile, and
    // after lostAfterMs the host is lost
    await until(
      'the slow job to run and send an item line',
      () => [...remote.sched.jobs.values()].some(j => j.family === 'slow' && j.state === 'running' && linesOf(root, j.id) >= 1),
      () => jobsOf(remote, root),
    );
    ex.d.stop();
    remote.detach('here', ex.link);
    await until('the host to be lost', () => remote.sched.hosts.get('here')!.state === 'lost', () => jobsOf(remote, root));
    assert.match(remote.sched.explain(id, Date.now()).join('\n'), /here unreachable/);
    // a new executor: the old job (still running on the host) is stopped, its unfinished items run again
    ex = attach();
    const v = await remote.report(id);
    assert.equal(v.verdict, 'pass');
    assert.ok(remote.sched.stats.lost >= 1);
    assert.ok(existsSync(join(root, 'state', 'scheduler.json')), 'the state is persisted');
  } finally {
    ex.d.stop();
    await remote.close();
  }
});

test('remote: every job enforced; a read outside the declared inputs fails each item by name; toolchains from the hello', { skip: !haveStrace() && 'no strace here (inside an enforced gate: strace does not nest)' }, async () => {
  const root = hostRoot('four');
  const { remote, join: attach } = cluster(root);
  const ex = attach();
  try {
    await until("the executor's hello", () => remote.toolchains().x64 !== undefined, () => jobsOf(remote, root));
    const tc = remote.toolchains();
    assert.equal(tc.x64?.node, process.version, 'the executor says which node its jobs run with');
    const { id } = await remote.submit(request('checkpoint', [demand('peeker'), demand('declared')]));
    await remote.report(id);
    const judged = judgeRequest(remote.records(id), SUITES);
    const [peeker, declared] = judged.demands;
    assert.equal(peeker!.ok, false);
    assert.equal(peeker!.d.lines.length, 20);
    assert.ok(peeker!.d.lines.every(l => l['outcome'] === 'fail' && /read outside its inputs: secret\.txt/.test(String(l['error']))));
    assert.deepEqual(peeker!.d.jobs[0]!.outside, ['secret.txt']);
    assert.equal(declared!.ok, true, declared!.verdicts.map(v => v.message).join('\n'));
    assert.equal(declared!.d.jobs[0]!.enforced?.traced, true);
    // only the declared suite's passes are evidence
    const proven = [...remote.sched.evidence.values()].reduce((n, m) => n + m.size, 0);
    assert.equal(proven, 20);
  } finally {
    ex.d.stop();
    await remote.close();
  }
});

/** a campaign's demand as the planner makes it (Catalogue.demand, Catalogue.run): its runner reads secret.txt, which
 * its inputs (the workspace w) do not declare */
const campaign = (inputs: boolean): Demand => ({
  family: 'fuzz',
  variant: '',
  arch: 'x64',
  items: ['seed1', 'seed2', 'seed3'],
  inputs: 'fuzz-fp',
  strength: 'required',
  cores: 1,
  fixedMs: 100,
  perItemMs: 100,
  timeoutMs: 60_000,
  params: { argv: JSON.stringify(['node', RUNNER, 'peek', '10']), runner: 'items' },
  run: { tool: 'tools/gate', ...(inputs ? { inputs: resolveInputs({ name: 'fuzz', workspaces: ['w'] }, []) } : {}) },
});
const proven = (remote: Remote) => [...remote.sched.evidence.values()].reduce((n, m) => n + m.size, 0);

test('remote: a campaign runs enforced, on its declared inputs: a read outside fails its seeds, and is no evidence', { skip: !haveStrace() && 'no strace here (inside an enforced gate: strace does not nest)' }, async () => {
  const root = hostRoot('campaign');
  const { remote, join: attach } = cluster(root);
  const ex = attach();
  try {
    const { id } = await remote.submit(request('campaign', [campaign(true)]));
    const v = await remote.report(id);
    const [d] = judgeRequest(remote.records(id), SUITES).demands;
    assert.equal(d!.ok, false);
    assert.ok(d!.d.lines.length === 3 && d!.d.lines.every(l => l['outcome'] === 'fail' && /read outside its inputs: secret\.txt/.test(String(l['error']))), JSON.stringify(d!.d.lines));
    assert.equal(d!.d.jobs[0]!.enforced?.traced, true);
    assert.equal(v.items.run, 3);
    assert.equal(proven(remote), 0);
  } finally {
    ex.d.stop();
    await remote.close();
  }
});

test("remote: the executor samples a job's CPU and memory, its end carries them, and the job database has them (CTK-037)", { skip: process.platform !== 'linux' ? 'needs /proc' : false }, async () => {
  const root = hostRoot('usage');
  const db = join(root, 'gate.db');
  const remote = new Remote({ hosts: [{ spec: { name: 'here', arch: 'x64', cores: 4, data: [] }, cpus: [] }], state: join(root, 'state'), enforce: false, db });
  let d: Hostd | null = null;
  const link: Link = { send: o => setImmediate(() => d?.handle(o as Record<string, unknown>)), close: () => d?.stop() };
  d = new Hostd(HOST(root), o => setImmediate(() => remote.event('here', o as Record<string, unknown>)));
  remote.attach('here', link);
  d.start();
  try {
    // twenty items, each a 120-ms busy loop: about 2.4 s of CPU in one runner under its agent
    const v = await remote.report((await remote.submit(request('checkpoint', [demand('spinning')]))).id);
    assert.equal(v.verdict, 'pass', jobsOf(remote, root));
    remote.save();
    const [cpu, rss, procs, samples] = query(db, "SELECT cpu_ms, peak_rss_kb, peak_procs, samples FROM jobs WHERE family = 'spinning'").rows[0] as number[];
    // sampled every second: what ran after the last sample is not counted
    assert.ok(cpu! >= 1_000 && cpu! < 20_000, `cpu ${cpu} ms`);
    assert.ok(rss! >= 20_000, `rss ${rss} KiB`);
    assert.ok(procs! >= 2, `${procs} processes (the agent and its runner)`);
    assert.ok(samples! >= 1);
    const job = [...remote.sched.jobs.values()].find(j => j.family === 'spinning')!;
    const usage = JSON.parse(readFileSync(join(root, 'gated', 'jobs', `${remote.serverId}-${job.id}`, 'usage.json'), 'utf8')) as { cpuMs: number; samples: unknown[] };
    assert.equal(usage.cpuMs, cpu);
    assert.equal(query(db, `SELECT count(*) FROM job_samples WHERE job = '${job.id}'`).rows[0]![0], usage.samples.length);
    // a second load sample has the host's busy CPUs since the first (the executor sent one when it started)
    d.sample();
    await until('the second load sample', () => {
      remote.save();
      return Number(query(db, 'SELECT count(*) FROM host_samples WHERE busy IS NOT NULL').rows[0]![0]) > 0;
    });
    const [busy, gateCpus, slots] = query(db, 'SELECT busy, gate_cpus, slots FROM host_samples WHERE busy IS NOT NULL').rows[0] as number[];
    assert.ok(busy! >= 0 && gateCpus! >= 1 && slots === 4, `busy ${busy}, ${gateCpus} gate CPUs, ${slots} slots`);
  } finally {
    d.stop();
    await remote.close();
  }
});

test('remote: an elastic job runs its items in batches, as many at once as its grant; every item reported once (CTK-041)', async () => {
  const root = hostRoot('elastic');
  // the executor reports this machine's real CPU pressure, which other work on it can push past the pause (20 %):
  // this test is about batches, so the pressure guard is out of reach (its own tests are in elastic.test.ts)
  const { remote, join: attach } = cluster(root, 60_000, undefined, { overcommit: { ...DEFAULT_POLICY.overcommit, pressureHigh: 2, pressureLow: 2 } });
  const ex = attach();
  try {
    const { id } = await remote.submit(request('checkpoint', [demand('batched', { upTo: 4, batch: 4 })]));
    const v = await remote.report(id);
    assert.equal(v.verdict, 'pass', jobsOf(remote, root));
    assert.equal(remote.sched.ledger(id).length, 20);
    const j = [...remote.sched.jobs.values()].find(x => x.family === 'batched')!;
    assert.equal(j.workers, 4, 'alone on the host: its most');
    const jobs = join(root, 'gated', 'jobs');
    const log = readdirSync(jobs)
      .map(d => join(jobs, d, 'log'))
      .filter(f => existsSync(f))
      .map(f => readFileSync(f, 'utf8'))
      .join('\n');
    assert.match(log, /20 items in batches of at most 4, 4 at once to start/);
    const m = /batches: (\d+) runner processes, at most 4 at once/.exec(log);
    assert.ok(m && Number(m[1]) >= 5 && Number(m[1]) <= 8, log);
  } finally {
    ex.d.stop();
    await remote.close();
  }
});

test('remote: a job that did not run enforced leaves no evidence: the same work runs again', async () => {
  const root = hostRoot('unenforced');
  // enforcement off (a host without strace, `--here`): its passes are outcomes for the request, not evidence
  const remote = new Remote({ hosts: [{ spec: { name: 'here', arch: 'x64', cores: 4, data: [] }, cpus: [] }], state: join(root, 'state'), enforce: false });
  let d: Hostd | null = null;
  const link: Link = { send: o => setImmediate(() => d?.handle(o as Record<string, unknown>)), close: () => d?.stop() };
  d = new Hostd(HOST(root), o => setImmediate(() => remote.event('here', o as Record<string, unknown>)));
  remote.attach('here', link);
  d.start();
  try {
    for (const dm of [demand('listed'), campaign(false)]) {
      const first = await remote.report((await remote.submit(request('checkpoint', [dm]))).id);
      assert.equal(first.verdict, 'pass', dm.family);
      const again = await remote.report((await remote.submit(request('checkpoint', [dm], 'bob'))).id);
      assert.equal(again.items.cached, 0, `${dm.family}: nothing already proven`);
      assert.equal(again.items.run, again.items.total, dm.family);
    }
    assert.equal(proven(remote), 0);
  } finally {
    d.stop();
    await remote.close();
  }
});

test('remote: a suite\'s own fetch runs in its job: data no host has yet reaches the first request, and the note says so (CTK-033 B1)', async () => {
  const root = hostRoot('fetch');
  const tp = join(root, 'third-party');
  mkdirSync(tp, { recursive: true });
  const s = SUITES.find(x => x.name === 'fetching')!;
  const remote = new Remote({ hosts: [{ spec: { name: 'here', arch: 'x64', cores: 4 }, cpus: [] }], state: join(root, 'state'), enforce: false });
  let d: Hostd | null = null;
  const link: Link = { send: o => setImmediate(() => d?.handle(o as Record<string, unknown>)), close: () => d?.stop() };
  d = new Hostd({ ...HOST(root), env: { CTK_THIRD_PARTY: tp }, thirdParty: tp }, o => setImmediate(() => remote.event('here', o as Record<string, unknown>)));
  remote.attach('here', link);
  d.start();
  try {
    const dm = demand('fetching', { needs: needsOf(s), itemize: false, run: { ...run('fetching')!, fetch: [FETCH] } });
    const { id, notes } = await remote.submit(request('test', [dm]));
    assert.match(notes.join('\n'), /fetching: fetch new-data \(a branch's new data\) runs before its jobs, on each host that runs one: no host has its data yet/);
    const v = await remote.report(id);
    assert.equal(v.verdict, 'pass', JSON.stringify(v.failures));
    assert.ok(existsSync(join(tp, 'new-data')));
    // the data is there now: no note
    const again = await remote.submit({ ...request('test', [dm], 'bob'), tree: TREE });
    assert.doesNotMatch(again.notes.join('\n'), /no host has its data yet/);
    await remote.report(again.id);
    // a fetch whose data is not under its name says where it is (Fetch.dir, as the spec fetch's
    // wasm-spectest-wazero-1.9.0): present there, no note; under its name only, the note
    const named = { ...FETCH, name: 'named-otherwise', dir: 'new-data' };
    const dir = await remote.submit({ ...request('test', [demand('fetching', { needs: needsOf(s), itemize: false, run: { ...run('fetching')!, fetch: [named] } })], 'cy'), tree: TREE });
    assert.doesNotMatch(dir.notes.join('\n'), /no host has its data yet/);
    remote.cancel(dir.id);
  } finally {
    d.stop();
    await remote.close();
  }
});

test('remote: log gives a request\'s failing items by job, with their errors and the end of the job\'s log, read by the executor; another request\'s job is refused (CTK-033 C1)', async () => {
  const root = hostRoot('log');
  const { remote, join: attach } = cluster(root);
  const ex = attach();
  try {
    const a = await remote.submit(request('checkpoint', [demand('listed'), demand('known', { items: ['bad1', 'bad2', ...Array.from({ length: 18 }, (_, i) => `i${i + 1}`)], itemize: false })]));
    await remote.report(a.id);
    // status's text agrees with the verdict: the allowed failures are known failures, not `fail` (CTK-033 C3)
    const text = render(remote.sched.view(a.id), { allowed: allowedOf(judgeRequest(remote.records(a.id), SUITES).demands, false) }).join('\n');
    assert.doesNotMatch(text, /: fail/);
    assert.match(text, /known @x64: 2 known failures \(allowed; 18 passed, at least 18 required\)/);
    const parts = await remote.logOf(a.id);
    assert.deepEqual(parts.map(p => [p.suite, p.host, p.items.map(i => `${i.item} ${i.outcome}`)]), [['known', 'here', ['bad1 fail', 'bad2 fail']]]);
    const [p] = parts;
    assert.match(p!.dir!, new RegExp(`^gated/jobs/${remote.serverId}-j\\d+$`));
    assert.ok(p!.log!.some(l => /^#gate known: node .*items-runner\.mjs run 40$/.test(l)), p!.log!.join('\n'));
    assert.ok((await remote.logOf(a.id, { tail: 1 }))[0]!.log!.length === 1);
    // a demand named: its jobs, though they passed
    const listed = await remote.logOf(a.id, { suite: 'listed' });
    assert.ok(listed.length >= 1 && listed.every(x => x.suite === 'listed' && x.items.length === 0 && x.log?.length), JSON.stringify(listed));
    await assert.rejects(remote.logOf(a.id, { suite: 'nothing' }), /r\d+ has no demand nothing \(listed@x64, known@x64\)/);
    // another request's job is not this one's to read
    const b = await remote.submit(request('checkpoint', [demand('whole', { itemize: false })], 'bo'));
    await remote.report(b.id);
    const theirs = remote.records(b.id)[0]!.jobs[0]!.id;
    await assert.rejects(remote.logOf(a.id, { job: theirs }), new RegExp(`${theirs} is not a job of ${a.id}`));
    assert.equal((await remote.logOf(b.id, { job: theirs, suite: 'whole' }))[0]!.job, theirs);
  } finally {
    ex.d.stop();
    await remote.close();
  }
});

test('remote: a submission names the request it supersedes, and the requester\'s other active requests of the event (CTK-033 C2)', async () => {
  const root = hostRoot('supersede');
  const { remote, join: attach } = cluster(root);
  const ex = attach();
  try {
    const slow = () => demand('slow', { itemize: false, items: ['s1', 's2'] });
    const a = await remote.submit({ ...request('checkpoint', [slow()]), task: 'milestone-1' });
    assert.deepEqual(a.notes.filter(n => /supersede|other active/.test(n)), []);
    const b = await remote.submit({ ...request('checkpoint', [slow()]), task: 'milestone-1' });
    assert.ok(b.notes.includes(`supersedes ${a.id} (ada, milestone-1, checkpoint): its queued jobs are cancelled and its running jobs stopped, unless this request shares them (--no-supersede keeps it)`), b.notes.join('\n'));
    assert.equal(remote.sched.view(a.id).state, 'superseded');
    // another task, or --no-supersede: no supersession, and a note on what else runs
    const c = await remote.submit({ ...request('checkpoint', [slow()]), task: 'milestone-2' });
    assert.match(c.notes.join('\n'), new RegExp(`ada has 1 other active checkpoint \\(${b.id} milestone-1: \\d+ items to go\\): each runs to its own end`));
    const d = await remote.submit({ ...request('checkpoint', [slow()]), task: 'milestone-2', supersede: false });
    assert.match(d.notes.join('\n'), new RegExp(`ada has 2 other active checkpoints \\(${b.id} milestone-1, ${c.id} milestone-2: `));
    assert.equal(remote.sched.view(c.id).state, 'active');
    for (const id of [b.id, c.id, d.id]) remote.cancel(id);
  } finally {
    ex.d.stop();
    await remote.close();
  }
});

// without B2 the failing fetch drains the only host and is retried there for free once it is drained (src/scheduler.ts
// unfinished, hostsFault): the request never ends; a timeout, not a hang
test('remote: a suite whose fetch fails ends its demand in error at once, not retried, and the host takes the next job (CTK-033 B2)', { timeout: 60_000 }, async () => {
  const root = hostRoot('broken-fetch');
  const { remote, join: attach } = cluster(root);
  const ex = attach();
  try {
    const { id } = await remote.submit(request('checkpoint', [demand('listed', { itemize: false, run: { ...run('listed')!, fetch: [BROKEN] } })]));
    const v = await remote.report(id);
    assert.equal(v.verdict, 'incomplete');
    assert.deepEqual(v.failures.map(f => f.outcome), ['error']);
    assert.match(v.failures[0]!.note!, /^fetch broken-data failed on here \(exit 1\): Error: ENOTEMPTY/);
    const kinds = remote.sched.log.map(l => l.kind);
    assert.ok(!kinds.includes('retry') && !kinds.includes('drain'), kinds.join(' '));
    assert.equal(remote.sched.hosts.get('here')!.infraStreak, 0);
    // the client's judge names it too
    const [d] = judgeRequest(remote.records(id), SUITES).demands;
    assert.match(d!.verdicts.filter(x => !x.ok).map(x => x.message).join('\n'), /fetch broken-data failed on here/);
    // the host is healthy: the next request runs
    assert.equal((await remote.report((await remote.submit(request('checkpoint', [demand('listed', { inputs: 'y' })], 'bo'))).id)).verdict, 'pass');
  } finally {
    ex.d.stop();
    await remote.close();
  }
});

test('remote: an ended request is judged by the suites it was submitted with, from any configuration and after a restart; asConfigured by the given ones (CTK-033 B3)', async () => {
  const root = hostRoot('as-submitted');
  const { remote, join: attach } = cluster(root);
  const ex = attach();
  let id: string;
  try {
    id = (await remote.submit(request('checkpoint', [demand('listed')]))).id;
    await remote.report(id);
  } finally {
    ex.d.stop();
    await remote.close();
  }
  // the configuration moved on: `listed` now expects a key its runner never writes
  const now = SUITES.map(s => (s.name === 'listed' ? { ...s, expect: { k: { min: 20 }, v2: { min: 1 } } } : s));
  const again = new Remote({ hosts: [{ spec: { name: 'here', arch: 'x64', cores: 4 }, cpus: [] }], state: join(root, 'state') });
  try {
    const recs = again.records(id);
    assert.deepEqual(recs[0]!.submitted?.expect, { k: { min: 20 } }, 'the snapshot keeps the submitted suite');
    const judged = judgeRequest(recs, now);
    assert.equal(judged.ok, true, judged.demands.flatMap(x => x.verdicts.filter(v => !v.ok).map(v => v.message)).join('\n'));
    assert.deepEqual([judged.by, judged.demands[0]!.by], ['submitted', 'submitted']);
    const asConfigured = judgeRequest(recs, now, {}, { asConfigured: true });
    assert.equal(asConfigured.ok, false);
    assert.equal(asConfigured.by, 'configured');
    assert.match(asConfigured.demands[0]!.verdicts.filter(v => !v.ok).map(v => v.message).join('\n'), /listed\/v2 on here: no record/);
    assert.equal(again.sched.view(id).config, undefined, 'this request carried no configuration stamp');
  } finally {
    await again.close();
  }
});

test('remote: a request carries where it came from (HEAD, branch, worktree) into its view and the server log; the other-requests note counts the same worktree under another name (CTK-033 B5)', async () => {
  const root = hostRoot('source');
  const lines: string[] = [];
  const remote = new Remote({ hosts: [{ spec: { name: 'here', arch: 'x64', cores: 4 }, cpus: [] }], state: join(root, 'state'), log: l => lines.push(l) });
  try {
    const source = { head: '1a2b3c4', dirty: true, branch: 'ctk-032/a', worktree: '/w/eh-a' };
    const a = await remote.submit({ ...request('checkpoint', [demand('listed')]), task: 'milestone-1', source });
    assert.deepEqual(remote.sched.view(a.id).source, source);
    assert.ok(lines.some(l => l.startsWith(`${a.id}: ada checkpoint milestone-1 on ${TREE} (HEAD 1a2b3c4 (+changes) on ctk-032/a, worktree /w/eh-a)`)), lines.join('\n'));
    // another requester name from the same worktree: not superseded (that is by requester), but named
    const b = await remote.submit({ ...request('checkpoint', [demand('listed')], 'eh-a-2'), task: 'milestone-1', source });
    assert.match(b.notes.join('\n'), new RegExp(`eh-a-2 has 1 other active checkpoint \\(${a.id} milestone-1 as ada, from this worktree: \\d+ items to go\\)`));
    // without a source (a client from before), only the requester counts
    const c = await remote.submit({ ...request('checkpoint', [demand('listed')], 'eh-a-3'), task: 'milestone-1' });
    assert.deepEqual(c.notes.filter(n => /other active/.test(n)), []);
    for (const id of [a.id, b.id, c.id]) remote.cancel(id);
  } finally {
    await remote.close();
  }
});

test('remote: log of a named demand shows every one of its jobs, the passing ones beside the failing; --job names a passing job alone (PR #31 review)', async () => {
  const root = hostRoot('log-passing');
  const { remote, join: attach } = cluster(root);
  const ex = attach();
  try {
    // two jobs of one demand: the first has the failures, the second passes whole
    const items = ['bad1', 'bad2', ...Array.from({ length: 18 }, (_, i) => `i${i + 1}`)];
    const a = await remote.submit(request('checkpoint', [demand('known', { items, itemize: false, maxItems: 10 })]));
    await remote.report(a.id);
    const jobs = remote.records(a.id)[0]!.jobs.map(j => j.id);
    assert.equal(jobs.length, 2, JSON.stringify(jobs));
    const failing = (await remote.logOf(a.id)).map(p => p.job);
    assert.equal(failing.length, 1, 'unnamed: the failing job only');
    const passing = jobs.find(j => !failing.includes(j))!;
    const named = await remote.logOf(a.id, { suite: 'known' });
    assert.deepEqual(named.map(p => [p.job, p.items.length > 0]), [[failing[0], true], [passing, false]]);
    assert.ok(named.every(p => p.log?.length), JSON.stringify(named));
    const one = await remote.logOf(a.id, { job: passing });
    assert.deepEqual(one.map(p => [p.job, p.suite, p.items.length]), [[passing, 'known', 0]]);
    assert.ok(one[0]!.log?.length);
  } finally {
    ex.d.stop();
    await remote.close();
  }
});

test('remote: a runner that dies before reporting: its job finds the first error line of its output, each item says it, and the client prints one line per job (CTK-035 item 1)', async () => {
  const root = hostRoot('crash');
  const { remote, join: attach } = cluster(root);
  const ex = attach();
  try {
    const { id } = await remote.submit(request('checkpoint', [demand('crashing'), demand('crashing-whole', { itemize: false })]));
    await remote.report(id);
    const line = "TypeError: Cannot read properties of undefined (reading 'tags')";
    const recs = remote.records(id);
    const [listed, whole] = recs;
    assert.equal(listed!.jobs[0]!.firstError, line, JSON.stringify(listed!.jobs[0]));
    assert.equal(listed!.jobs[0]!.unreported, 20);
    assert.equal(whole!.jobs[0]!.firstError, line);
    const notes = new Set(remote.sched.ledger(id).filter(l => l.family === 'crashing').map(l => l.note));
    assert.deepEqual([...notes], [`did not report: exited 1: ${line}`]);
    const judged = judgeRequest(recs, SUITES).demands;
    const text = renderVerdict(judged);
    assert.match(text.join('\n'), new RegExp(`FAIL  crashing @x64 +here +did not report \\(20 items\\): exited 1: TypeError: Cannot read properties of undefined \\(reading 'tags'\\)`));
    assert.match(text.join('\n'), /FAIL  crashing-whole @x64 +here +did not report: exited 1: TypeError: Cannot read/);
    const ledger = ledgerLines(remote.sched.ledger(id), judged, 20, id);
    const jobs = recs.map(r => r.jobs[0]!.id);
    assert.deepEqual(ledger.slice(1, 3), [
      `  crashing-whole @x64: did not report: exited 1: ${line}  [${jobs[1]}] npm run gate -- log ${id} --job ${jobs[1]}`,
      `  crashing @x64: did not report (20 items): exited 1: ${line}  [${jobs[0]}] npm run gate -- log ${id} --job ${jobs[0]}`,
    ]);
  } finally {
    ex.d.stop();
    await remote.close();
  }
});

test('firstErrorLine: the first line of the runner\'s output that looks like an error; the gate\'s lines, the setup before `from` and npm\'s epilogue are not the runner\'s (CTK-035 item 1)', async () => {
  const { firstErrorLine } = await import('../prepare.ts');
  const f = join(tmp, 'first-error.log');
  const setup = '#gate test/apps/c: npm test\nfetch: error: a retry that worked\n';
  writeFileSync(f, `${setup}> c@0.1.0 test\n> tsc && node --test\n\nsrc/wasm.ts(41,7): error TS2741: Property 'tags' is missing.\nsrc/wasm.ts(52,1): error TS2322: Type 'x' is not assignable.\nnpm error Lifecycle script \`test\` failed with error:\nnpm error code 2\n`);
  assert.equal(firstErrorLine(f, Buffer.byteLength(setup)), "src/wasm.ts(41,7): error TS2741: Property 'tags' is missing.");
  assert.equal(firstErrorLine(f), 'fetch: error: a retry that worked', 'from 0, the setup is read too');
  writeFileSync(f, 'file:///t/run.mjs:3\n  m.tags.length;\n    ^\n\nTypeError: Cannot read properties of undefined (reading \'tags\')\n    at file:///t/run.mjs:3:5\n');
  assert.equal(firstErrorLine(f), "TypeError: Cannot read properties of undefined (reading 'tags')");
  writeFileSync(f, "node:internal/modules/esm/resolve:1\nError [ERR_MODULE_NOT_FOUND]: Cannot find package 'x'\n");
  assert.equal(firstErrorLine(f), "Error [ERR_MODULE_NOT_FOUND]: Cannot find package 'x'");
  writeFileSync(f, 'all fine\nnpm error code 1\n');
  assert.equal(firstErrorLine(f), null);
  assert.equal(firstErrorLine(join(tmp, 'no-such.log')), null);
});

test('remote: a job stopped while its agent starts ends stopped at once, not after the SIGKILL (CTK-035 design §7c)', async () => {
  const root = hostRoot('stop-early');
  // the executor's node for jobs starts them 2 s late, as on a loaded machine; listing is not delayed
  const slowNode = join(root, 'slow-node.sh');
  writeFileSync(slowNode, `#!/bin/sh\ncase "$*" in *--job*) sleep 2;; esac\nexec ${JSON.stringify(process.execPath)} "$@"\n`, { mode: 0o755 });
  const { remote, join: attach } = cluster(root, 60_000, slowNode);
  const ex = attach();
  try {
    const { id } = await remote.submit(request('checkpoint', [demand('slow')]));
    const job = () => [...remote.sched.jobs.values()].find(j => j.family === 'slow');
    const dir = () => {
      const jobs = join(root, 'gated', 'jobs');
      const d = existsSync(jobs) && job() ? readdirSync(jobs).find(x => x === job()!.id || x.endsWith(`-${job()!.id}`)) : undefined;
      return d ? join(jobs, d) : undefined;
    };
    await until("the slow job's directory on the host", () => job()?.state === 'running' && !!dir() && existsSync(join(dir()!, 'job.json')), () => jobsOf(remote, root));
    // its agent is not up yet: no status.json, so no pid to signal
    assert.ok(!existsSync(join(dir()!, 'status.json')), 'the stop comes before the agent has a pid');
    const t0 = Date.now();
    remote.cancel(id);
    await until('the job to end', () => existsSync(join(dir()!, 'end.json')), () => jobsOf(remote, root), 20_000);
    const ms = Date.now() - t0;
    const end = JSON.parse(readFileSync(join(dir()!, 'end.json'), 'utf8')) as { stopped?: boolean; infra?: string };
    assert.equal(end.stopped, true, `its end: ${JSON.stringify(end)}`);
    assert.ok(ms < 6_000, `it ended ${ms} ms after the stop (the SIGKILL comes after 10 s)`);
    assert.equal(linesOf(root, job()!.id), 0, 'it ran nothing');
  } finally {
    ex.d.stop();
    await remote.close();
  }
});

test('fresh local executors leave another run alone', () => {
  const root = hostRoot('fresh');
  const events: object[] = [];
  const d = new Hostd(HOST(root), e => events.push(e), { localJobs: 'gated/local-jobs' });
  assert.notEqual(d.jobsDir, join(root, 'gated', 'jobs'));
  const dir = join(d.jobsDir, 'other-j1');
  mkdirSync(dir);
  writeFileSync(join(dir, 'job.json'), '{}');
  try {
    d.start();
    assert.deepEqual((events[0] as { jobs: unknown[] }).jobs, []);
    assert.equal(existsSync(join(root, 'gated', 'hostd.owner')), false);
  } finally {
    d.stop();
  }
});
