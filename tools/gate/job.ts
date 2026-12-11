// job.ts — one job of gated on this host (CTK-029 design §6.3): `node <gate>/agent.ts --job DIR`, started detached
// (a session of its own) by the host's executor, src/hostd.ts, in the tree under test, so that the tree's own job
// code, runners and reporter run. Everything it needs and everything it leaves is in DIR:
//
//   job.json       what to run (GatedJob): a suite as the client's configuration resolved it (`run`: never the tree's
//                  .gate.d/), or a command of its own (a timed run)
//   items          the items, one per line (GATED_ITEMS), unless the suite runs whole
//   results.jsonl  one ctk-records/2 line per finished item (GATED_RESULTS): the executor follows this file and streams
//                  the lines to the server as they come, so a stopped job keeps what it finished
//   inner.jsonl    a suite run whole (no lister, or not listed): its runner's own lines (a package test's files); the
//                  job then writes one line for the suite's one item, judged by verdict.ts with its records attached
//   log            the runner's output;  agent.log  this process's own
//   status.json    {pid, started}: the executor signals the process group of `pid` to stop the job
//   stop           {at, signal}: the executor's request to stop it, written before it signals; a stop asked before the
//                  agent wrote status.json is found here (the agent reads it after writing status.json) or delivered
//                  by the executor once the pid appears
//   end.json       how it ended: {exit, signal, timedOut, ms, stopped?, infra?, setup?, enforced?, outside?, unenforced?};
//                  absent while it runs, or when the agent was killed outright (then reap.ts, run by the next agent
//                  on the host, cleans up)
//   enforce/       an enforced job's copy of its declared inputs (enforce.ts), removed at its end; trace/ its strace
//   workers        an elastic job's allowance (CTK-041): the batches that may run at once, rewritten by the executor
//   batches/       a batched job's batches: each one's items, results and log (batches.ts)
//
// Enforced (`enforce` in job.json; gated sends it for every suite): the runner runs in a copy of the tree that holds
// only the suite's declared inputs (`run.inputs`, resolved by the client: inputs.ts), under strace; end.json says `enforced: {files, traced}` and lists the
// files of the tree it read outside them (`outside`). The server takes a job's items as evidence only from such an end
// with nothing outside (remote.ts); a suite declared `unenforced` runs in the tree and says why. A host without strace
// cannot run an enforced job: it ends `infra`.
//
// SIGTERM (preemption, a timeout, a request nobody waits for) stops the runner's process group, then writes end.json
// with `stopped`. The job's work/ and tmp/ go at its end; its log and results stay until the executor prunes them.
//
// `node <gate>/agent.ts --list` reads {tree, root, env, suites} on stdin (the suites as the client's configuration
// resolved them) and prints {items, errors}: each suite's items by its lister (items.ts), after node_modules is ready in
// the tree. The server lists a request's suites so before it submits.

import { appendFileSync, closeSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cpuCount, runBatches } from './batches.ts';
import { haveStrace, outsideReads, readTraces, sparseTree, traceArgv, treeList } from './enforce.ts';
import { filesOf } from './inputs.ts';
import type { Resolved } from './inputs.ts';
import { checkNodeModules, errorLine, firstErrorLine, provision } from './prepare.ts';
import { listItems } from './items.ts';
import { lockFile } from './lock.ts';
import { onSpawn, spawnGroup, stopAll, tailOf } from './proc.ts';
import { reap, Registration } from './reap.ts';
import { ITEM_SCHEMA, parseItems, sumItems } from './records.ts';
import type { RunnerRecord } from './records.ts';
import type { Arch, Fetch, JobResult, Suite } from './types.ts';
import { judge } from './verdict.ts';

export interface GatedJob {
  schema: 'ctk-gated-job/1';
  /** unique on the host: the server's id and its job's */
  id: string;
  host: string;
  arch: Arch;
  /** a suite's name (the suite itself is `run.suite`) */
  suite?: string;
  /** what the client's configuration resolved for it: the suite, its inputs, the data it fetches, where the gate is */
  run?: { tool: string; suite?: Suite; inputs?: Resolved; fetch?: Fetch[] };
  /** or a command of its own, run in the tree's root (a timed run: tools/uu/timed.sh) */
  argv?: string[];
  items: string[];
  /** the items are the suite's one item: it runs whole, and one line reports it */
  coarse: boolean;
  tree: string;
  /** the host's directory for copies, caches and the reaper's registry (hosts.ts root) */
  root: string;
  /** the host's environment for jobs (hosts.ts env; `~/` expanded here) */
  env: Record<string, string>;
  /** the CPUs it runs on (taskset), or none */
  cpus?: string;
  /** elastic (CTK-041): the workers it was granted at start: its `{jobs}`, or with `batch` its batches at once (the
   * allowance file `workers` then overrides it as the grant changes) */
  workers?: number;
  /** run the items in runner processes of at most this many items each (batches.ts) */
  batch?: number;
  /** a backstop: the scheduler stops a job at its timeout; this stops it a minute later if nobody did */
  timeoutMs: number;
  /** CTK_COMMIT for runners that record one */
  commit?: string;
  /** run the suite in a copy of its declared inputs, traced (enforce.ts) */
  enforce?: boolean;
}

export interface JobEndFile {
  exit: number | null;
  signal: string | null;
  timedOut: boolean;
  ms: number;
  /** it was stopped (SIGTERM): what it finished stands, the rest has no outcome */
  stopped?: boolean;
  /** it could not run on this host (no tree, node_modules, data): the scheduler retries it, elsewhere when it can */
  infra?: string;
  /** it could not run for a reason in its tree, not its host's: a fetch of its suite failed. Its items are `error`, it
   * is not retried, and the host is not blamed (CTK-033 B2) */
  setup?: string;
  error?: string;
  /** enforced: how many files its copy of its inputs held, and whether strace watched it */
  enforced?: { files: number; traced: boolean };
  /** enforced: the files of the tree it read outside its declared inputs (its items do not pass) */
  outside?: string[];
  /** enforcement was asked, but the suite declares why it cannot run with only its inputs: it ran in the tree */
  unenforced?: string;
  /** the runner exited non-zero, was killed, or (run whole) wrote no records: the first line of its output that looks
   * like an error (prepare.ts firstErrorLine), which says why when it died before reporting (CTK-035) */
  firstError?: string;
}

const REPORTER = join(dirname(fileURLToPath(import.meta.url)), 'reporter.ts');
/** the gate's own lines at the top of a job's log */
const HEADER = '#gate ';

const expand = (p: string): string => (p === '~' ? homedir() : p.startsWith('~/') ? join(homedir(), p.slice(2)) : p);

/** the environment of a job: the host's, the job's own temporary directory, nothing inherited from a gate */
function jobEnv(j: Pick<GatedJob, 'env' | 'commit'>, tmp: string): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env, TMPDIR: tmp, ...(j.commit ? { CTK_COMMIT: j.commit } : {}) };
  delete env['NODE_TEST_CONTEXT'];
  delete env['GATED_ITEMS'];
  delete env['GATED_RESULTS'];
  for (const [k, v] of Object.entries(j.env)) env[k] = expand(v);
  return env;
}

/** node_modules for the tree, once: the first job of a tree provisions it (from the host's cache by lockfile, or npm
 * ci), the others wait for the lock and find it ready */
async function prepareTree(tree: string, root: string, env: NodeJS.ProcessEnv, log: string): Promise<string> {
  if (!checkNodeModules(tree)) return 'node_modules ready';
  const fd = await lockFile(join(tree, '.gated-prepare.lock'));
  try {
    if (!checkNodeModules(tree)) return 'node_modules ready (another job prepared it)';
    const how = await provision(tree, root, env, log);
    const bad = checkNodeModules(tree);
    if (bad) throw new Error(bad);
    return how;
  } finally {
    closeSync(fd);
  }
}

/** the one line of a suite run whole: pass when every verdict of verdict.ts holds, its records attached */
function coarseLine(j: GatedJob, s: Suite | null, item: string, r: JobResult): string {
  let ok: boolean;
  let error: string | undefined;
  let records: RunnerRecord[] | null = r.records;
  if (!s) {
    ok = r.exit === 0 && !r.timedOut && !r.signal;
    if (!ok) error = r.error ?? (r.timedOut ? 'timed out' : r.signal ? `killed by ${r.signal}` : `exited ${r.exit}`);
  } else {
    const v = judge(s, j.host, j.arch, r);
    ok = v.verdicts.every(x => x.ok);
    if (!ok) error = v.verdicts.filter(x => !x.ok).map(x => x.message.split('\n')[0]).slice(0, 3).join('\n');
    if (s.report === 'exit') records = v.records.map(x => ({ key: x.runnerKey, passed: x.passed, failed: x.failed, skipped: x.skipped }));
  }
  return `${JSON.stringify({ schema: ITEM_SCHEMA, item, key: 'suite', outcome: ok ? 'pass' : 'fail', ms: r.ms, ...(records ? { records: records.map(({ detail: _, ...x }) => x) } : {}), ...(error ? { error: error.slice(0, 2000) } : {}) })}\n`;
}

/** run the job in `dir`; the exit code is the agent's own (0 unless it could not write its end) */
export async function runJob(dirArg: string): Promise<number> {
  if (!dirArg) throw new Error('--job DIR');
  const dir = expand(dirArg);
  const j = JSON.parse(readFileSync(join(dir, 'job.json'), 'utf8')) as GatedJob;
  if (j.schema !== 'ctk-gated-job/1') throw new Error(`${dir}/job.json: not a ctk-gated-job/1`);
  const tree = expand(j.tree);
  const root = expand(j.root);
  const tmp = join(dir, 'tmp');
  const work = join(dir, 'work');
  const log = join(dir, 'log');
  const results = join(dir, 'results.jsonl');
  const inner = join(dir, 'inner.jsonl');
  const t0 = Date.now();
  // a stop is a SIGTERM once the pid is known, or the executor's stop file before: the handlers are in place before the
  // pid is written, and the file is read after it, so a stop asked at any moment is seen (the executor writes its file,
  // then reads the pid)
  let stopped = false;
  for (const sig of ['SIGTERM', 'SIGINT', 'SIGHUP'] as const)
    process.on(sig, () => {
      stopped = true;
      stopAll();
    });
  writeFileSync(join(dir, 'status.json'), JSON.stringify({ pid: process.pid, started: new Date().toISOString() }));
  if (existsSync(join(dir, 'stop'))) stopped = true;
  const run = `gated-${j.id}`;
  const registration = new Registration(root, { run, pid: process.pid, dir, tree, tmp, copy: false, groups: [], started: new Date().toISOString() });
  onSpawn(pgid => registration.add(pgid));
  const finish = (end: JobEndFile): number => {
    rmSync(work, { recursive: true, force: true });
    rmSync(tmp, { recursive: true, force: true });
    registration.remove();
    // the end appears whole or not at all: the executor reads it once it exists, and the results before it
    writeFileSync(`${join(dir, 'end.json')}.tmp`, JSON.stringify(end));
    renameSync(`${join(dir, 'end.json')}.tmp`, join(dir, 'end.json'));
    return 0;
  };
  const infra = (why: string): number => finish({ exit: null, signal: null, timedOut: false, ms: Date.now() - t0, infra: why });
  // stopped before it began: nothing to prepare or run
  if (stopped) return finish({ exit: null, signal: null, timedOut: false, ms: Date.now() - t0, stopped: true });
  mkdirSync(tmp, { recursive: true });
  mkdirSync(work, { recursive: true });
  const say = (m: string) => appendFileSync(log, `${HEADER}${m}\n`);
  {
    const r = reap(root, run);
    if (r.reaped.length) say(`reaped: ${r.reaped.join('; ')}`);
  }
  if (!existsSync(join(tree, 'package.json'))) return infra(`the tree ${tree} is not on ${j.host}`);
  const env = jobEnv(j, tmp);
  const suite = j.run?.suite ?? null;
  if (j.suite && suite?.name !== j.suite) return infra(`the job names the suite ${j.suite}, and its job file does not carry it (a server from before .gate.d/)`);
  try {
    say(await prepareTree(tree, root, env, join(dir, 'npm-ci.log')));
  } catch (e) {
    return infra(`node_modules: ${(e as Error).message}`);
  }
  if (stopped) return finish({ exit: null, signal: null, timedOut: false, ms: Date.now() - t0, stopped: true });
  const thirdParty = env['CTK_THIRD_PARTY'] || join(tree, '..', '_third_party');
  for (const f of j.run?.fetch ?? []) {
    // the repository's command for it, in the tree's root, before every job of the suite on whichever host runs it: it
    // must be safe to run twice at once (two jobs of a tree) and exit 0 when its data is already in place
    // (docs/config-api.md §8.5). Its failure is the tree's, not the host's: a setup end, not infra
    const e = await spawnGroup(f.argv, { cwd: tree, env, log, timeoutMs: (f.timeout ?? 10) * 60000 }).done;
    if (stopped) return finish({ exit: null, signal: null, timedOut: false, ms: Date.now() - t0, stopped: true });
    if (e.code !== 0) return finish({ exit: null, signal: null, timedOut: false, ms: Date.now() - t0, setup: `fetch ${f.name} failed on ${j.host} (${e.error ?? `exit ${e.code}`}): ${errorLine(log)}` });
  }
  for (const d of suite?.data ?? []) if (!existsSync(join(thirdParty, d))) return infra(`missing data on ${j.host}: ${join(thirdParty, d)}`);

  // the job contract: GATED_ITEMS names its items; GATED_RESULTS gets a line per finished item
  // a batched job's runner is one worker; parallelism is its batches at once (CTK-041 design §3)
  const batched = !!(j.batch && suite && !j.coarse && j.items.length > 1);
  const jobs = batched ? 1 : (j.workers ?? suite?.jobs ?? 1);
  // `{item}`: a command's items (a timed run's measure job has one, CTK-043)
  const subIn = (w: string) => (a: string) => a.replaceAll('{work}', w).replaceAll('{thirdParty}', thirdParty).replaceAll('{jobs}', String(jobs)).replaceAll('{item}', j.items.join(','));
  const sub = subIn(work);
  const argv = suite ? suite.argv.map(sub) : (j.argv ?? []).map(sub);
  if (!argv.length) return infra('the job names neither a suite nor a command');
  const jenv: NodeJS.ProcessEnv = { ...env, ...Object.fromEntries(Object.entries(suite?.env ?? {}).map(([k, v]) => [k, sub(expand(v))])) };
  if (!j.coarse) {
    writeFileSync(join(dir, 'items'), `${j.items.join('\n')}\n`);
    jenv['GATED_ITEMS'] = join(dir, 'items');
  }
  jenv['GATED_RESULTS'] = j.coarse ? inner : results;
  if (suite?.report === 'node-test') {
    const inherited = (env['NODE_OPTIONS'] ?? '').split(/\s+/).filter(o => o && !o.startsWith('--test-reporter'));
    jenv['NODE_OPTIONS'] = [...inherited, '--test-reporter=spec', '--test-reporter-destination=stdout', `--test-reporter=${REPORTER}`, '--test-reporter-destination=stderr'].join(' ');
  }
  let cwd = join(tree, suite?.cwd ?? '.');
  // enforced: a copy of its declared inputs (outside every tree: the job's directory), node_modules linked, traced
  let enforced: { root: string; all: string[]; files: string[]; links: Map<string, string>; trace: string } | null = null;
  const unenforced = j.enforce && suite?.inputs?.unenforced ? suite.inputs.unenforced : undefined;
  // a suite's job, or a campaign runner's (no suite: its run carries its inputs, and it runs in the tree's root)
  if (j.enforce && (suite || j.run?.inputs) && !unenforced) {
    if (!haveStrace()) return infra(`an enforced job needs strace, and ${j.host} has none that runs`);
    if (!j.run?.inputs) return infra(`an enforced job needs its suite's resolved inputs (run.inputs), and its job file has none`);
    const all = treeList(tree);
    const files = filesOf(j.run.inputs, all);
    const root = join(dir, 'enforce');
    rmSync(root, { recursive: true, force: true });
    const links = sparseTree(tree, root, files);
    enforced = { root, all, files, links, trace: join(dir, 'trace') };
    rmSync(enforced.trace, { recursive: true, force: true });
    mkdirSync(enforced.trace, { recursive: true });
    cwd = join(root, suite?.cwd ?? '.');
    jenv['CTK_THIRD_PARTY'] = thirdParty;
  }
  const command = enforced ? [...traceArgv(join(enforced.trace, 't')), ...argv] : argv;
  say(`${j.suite ?? 'command'}: ${argv.join(' ')}`);
  say(`in ${cwd}${j.cpus ? ` on CPUs ${j.cpus}` : ''}; ${j.coarse ? 'whole' : `${j.items.length} items`}${batched ? ` in batches of at most ${j.batch}, ${j.workers ?? suite!.jobs} at once to start` : j.workers ? ` with ${j.workers} workers` : ''}; ${new Date().toISOString()}`);
  if (enforced) say(`enforced: ${enforced.files.length} of the tree's ${enforced.all.length} files (its declared inputs), traced`);
  else if (unenforced) say(`not enforced: ${unenforced}`);
  if (stopped) return finish({ exit: null, signal: null, timedOut: false, ms: Date.now() - t0, stopped: true });
  // where the runner's output starts in the log: its first error line is looked for from there (not in a fetch's)
  const from = existsSync(log) ? statSync(log).size : 0;
  const e = batched
    ? await runBatches({
        items: j.items,
        batch: j.batch!,
        workers: j.workers ?? suite!.jobs,
        allowance: join(dir, 'workers'),
        ...(j.cpus ? { most: Math.max(1, cpuCount(j.cpus)) } : {}),
        argv: w => suite!.argv.map(subIn(w)),
        wrap: a => {
          const c = enforced ? [...traceArgv(join(enforced.trace, 't')), ...a] : a;
          return j.cpus ? ['taskset', '-c', j.cpus, ...c] : c;
        },
        cwd,
        env: jenv,
        dir: join(dir, 'batches'),
        work,
        results,
        log,
        deadline: t0 + j.timeoutMs + 60_000,
        stopped: () => stopped,
        say,
      }).then(b => {
        say(`batches: ${b.batches} runner processes, at most ${b.most} at once${b.requeued ? `, ${b.requeued} items run again after a batch was stopped for the allowance` : ''}`);
        return b;
      })
    : await spawnGroup(j.cpus ? ['taskset', '-c', j.cpus, ...command] : command, { cwd, env: jenv, log, timeoutMs: j.timeoutMs + 60_000 }).done;
  if (e.error) return infra(e.error);
  let outside: string[] = [];
  if (enforced) {
    try {
      outside = outsideReads(readTraces(enforced.trace, 't', cwd), enforced.root, enforced.all, new Set(enforced.files), enforced.links);
    } catch (x) {
      // what it read is unknown: no enforced end, so its items are not taken (remote.ts vet)
      return infra(`its trace could not be read: ${(x as Error).message}`);
    }
    rmSync(enforced.trace, { recursive: true, force: true });
    rmSync(enforced.root, { recursive: true, force: true });
    if (outside.length) say(`read outside its inputs: ${outside.join(', ')}`);
  }
  const how = { ...(enforced ? { enforced: { files: enforced.files.length, traced: true } } : {}), ...(outside.length ? { outside } : {}), ...(unenforced ? { unenforced } : {}) };
  let error: string | undefined;
  if (j.coarse && !stopped) {
    let recs: RunnerRecord[] | null = null;
    if (suite && suite.report !== 'exit') {
      const text = existsSync(inner) ? readFileSync(inner, 'utf8') : '';
      if (!text.trim()) error = `the runner wrote no item records to ${inner}`;
      else
        try {
          recs = sumItems(parseItems(text, inner));
        } catch (x) {
          error = (x as Error).message;
        }
    }
    const r: JobResult = { suite: j.suite ?? 'command', exit: e.code, signal: e.signal, timedOut: e.timedOut, ms: e.ms, log, records: recs, ...(error ? { error } : {}) };
    if (r.exit !== 0 || error) r.tail = tailOf(log, 22).filter(l => !l.startsWith(HEADER));
    appendFileSync(results, coarseLine(j, suite, j.items[0]!, r));
  }
  // a runner that failed as a process (not item by item): the line that says why, for a job that died before it reported
  const first = !stopped && (e.code !== 0 || e.signal || e.timedOut || error) ? firstErrorLine(log, from) : null;
  return finish({ exit: e.code, signal: e.signal, timedOut: e.timedOut, ms: Date.now() - t0, ...(stopped ? { stopped: true } : {}), ...(error ? { error } : {}), ...how, ...(first ? { firstError: first } : {}) });
}

/** `--list`: the items of some suites in a tree, by their listers */
export async function listMode(): Promise<number> {
  const input = await new Promise<string>(res => {
    let buf = '';
    process.stdin.on('data', (d: Buffer) => (buf += d.toString('utf8')));
    process.stdin.on('end', () => res(buf));
  });
  const o = JSON.parse(input) as { tree: string; root: string; env: Record<string, string>; suites: Suite[]; log: string };
  const tree = expand(o.tree);
  const env = jobEnv({ env: o.env }, join(expand(o.root), 'tmp'));
  mkdirSync(join(expand(o.root), 'tmp'), { recursive: true });
  const out: { items: Record<string, string[] | null>; errors: Record<string, string> } = { items: {}, errors: {} };
  try {
    await prepareTree(tree, expand(o.root), env, expand(o.log));
  } catch (e) {
    for (const s of o.suites) out.errors[s.name] = `node_modules: ${(e as Error).message}`;
    process.stdout.write(`${JSON.stringify(out)}\n`);
    return 0;
  }
  const thirdParty = env['CTK_THIRD_PARTY'] || join(tree, '..', '_third_party');
  // eight listers at a time: each is a node process
  const queue = [...o.suites];
  await Promise.all(
    Array.from({ length: Math.min(8, queue.length) }, async () => {
      for (let s = queue.shift(); s !== undefined; s = queue.shift())
        try {
          out.items[s.name] = await listItems(s, { tree, thirdParty, env });
        } catch (e) {
          out.errors[s.name] = ((e as Error).message ?? String(e)).split('\n').slice(0, 3).join(' / ');
        }
    }),
  );
  process.stdout.write(`${JSON.stringify(out)}\n`);
  return 0;
}
