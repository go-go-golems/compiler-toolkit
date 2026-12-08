// agent.ts — the gate on one host (README.md, "How a run works"). The driver (gate.ts) starts it in the tree to test,
// over ssh or as a local process, and writes one JSON line on its stdin: the plan (types.ts, Plan). It answers with
// JSON lines on stdout (AgentEvent), and keeps reading stdin: when stdin ends the driver is gone, and the agent stops
// every job (by process group) and exits. Nothing else crosses ssh: no shell strings, no arguments.
//
//   1. hello: the toolchain (node, npm, cc, clang, gcc versions): part of the cache key;
//   2. the cache: jobs that passed on this tree, suite definition and toolchain are answered from it;
//   3. a slot of the host's queue (lock.ts), waiting while all are held; the agent keeps to the host's cores, and
//      each job runs on as many of them as it is wide, its own while it runs (lock.ts, Cores);
//   4. preparation: node_modules (npm ci, cached by the lockfile's hash; or checked, in place), the spec data (fetched
//      by its pinned sha256), every suite's data directories;
//   5. the jobs, packed into the host's budget (schedule.ts), each in a process group of its own with a timeout, its
//      output in logs/, its records in records/; with `enforce`, each in a copy of the tree that holds only its
//      declared inputs, traced, failing by name when it reads another file of the tree (enforce.ts);
//   6. done: the copy and the work directories are removed (logs and records stay; runs older than 3 days go).

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { haveStrace, outsideReads, readTraces, sparseTree, traceArgv, treeList } from './enforce.ts';
import { filesOf, resolve as resolveInputs } from './inputs.ts';
import { acquireSlot, Cores, pinSelf } from './lock.ts';
import { killAll, onSpawn, spawnGroup, stopAll, tailOf } from './proc.ts';
import { reap, Registration } from './reap.ts';
import { parseItems, sumItems } from './records.ts';
import type { RunnerRecord } from './records.ts';
import { runPacked, width } from './schedule.ts';
import { readWorkspaces } from './select.ts';
import type { AgentEvent, JobResult, Plan, ReapRequest, Suite, Toolchain } from './types.ts';
import { judge } from './verdict.ts';

const REPORTER = join(dirname(fileURLToPath(import.meta.url)), 'reporter.ts');
/** the gate's own lines at the top of a job's log */
const HEADER = '#gate ';

/** the line of a log that says what went wrong: the last that looks like an error, else the last */
function errorLine(log: string): string {
  const lines = tailOf(log, 40);
  return [...lines].reverse().find(l => /\b\w*Error\b|error:|ERR_/.test(l))?.trim() ?? lines.at(-1) ?? '(empty log)';
}

/** `~/x` → $HOME/x */
export const expand = (p: string): string => (p === '~' ? homedir() : p.startsWith('~/') ? join(homedir(), p.slice(2)) : p);

/** a suite's name as a file name */
export const fileName = (suite: string): string => suite.replace(/[^\w.+-]+/g, '_');

function firstLine(cmd: string, args: string[], env: NodeJS.ProcessEnv): string | null {
  try {
    return execFileSync(cmd, args, { env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 20000 }).split('\n')[0]!.trim() || null;
  } catch {
    return null;
  }
}

/** the versions this host's runs depend on */
export function toolchain(env: NodeJS.ProcessEnv): Toolchain {
  const clang = env['CLANG'] || 'clang';
  return {
    node: process.version,
    npm: firstLine('npm', ['--version'], env) ?? undefined,
    arch: process.arch,
    platform: process.platform,
    tools: {
      cc: firstLine(env['CC'] || 'cc', ['--version'], env),
      clang: firstLine(clang, ['--version'], env),
      gcc: firstLine('gcc', ['-dumpfullversion'], env),
      make: firstLine('make', ['--version'], env),
      // wasi-sdk where one is installed (its VERSION file's first line); no suite uses one today
      'wasi-sdk': env['WASI_SDK_PATH'] && existsSync(join(env['WASI_SDK_PATH'], 'VERSION')) ? readFileSync(join(env['WASI_SDK_PATH'], 'VERSION'), 'utf8').split('\n')[0]!.trim() : null,
    },
  };
}

/** the cache key of a suite on a tree with a toolchain; an enforced pass is its own (a pass in the whole tree does
 * not show that the suite keeps to its inputs) */
export function cacheKey(tree: string, suite: Suite, tc: Toolchain, enforce = false): string {
  return createHash('sha256').update(JSON.stringify({ tree, suite, tc, ...(enforce ? { enforce } : {}) })).digest('hex');
}

/** the workspaces of the repository at `tree` (directories), from its package.json */
function workspaces(tree: string): { dir: string; name: string }[] {
  const pkg = JSON.parse(readFileSync(join(tree, 'package.json'), 'utf8')) as { workspaces?: string[] };
  const out: { dir: string; name: string }[] = [];
  for (const w of pkg.workspaces ?? []) {
    const dirs = w.endsWith('/*') ? readdirSync(join(tree, w.slice(0, -2))).map(d => `${w.slice(0, -2)}/${d}`) : [w];
    for (const d of dirs) {
      const f = join(tree, d, 'package.json');
      if (existsSync(f)) out.push({ dir: d, name: (JSON.parse(readFileSync(f, 'utf8')) as { name: string }).name });
    }
  }
  return out;
}

/** node_modules usable for this lockfile: every workspace linked, and npm's own record of it matching the lockfile */
export function checkNodeModules(tree: string): string | null {
  const nm = join(tree, 'node_modules');
  if (!existsSync(nm)) return `node_modules is missing in ${tree}: run \`npm ci\` there`;
  for (const w of workspaces(tree)) if (!existsSync(join(nm, w.name))) return `node_modules lacks the workspace ${w.name} (${w.dir}): run \`npm ci\` in ${tree}`;
  const hidden = join(nm, '.package-lock.json');
  if (!existsSync(hidden)) return `node_modules in ${tree} was not made by npm ci (no .package-lock.json): run \`npm ci\``;
  type Entries = Record<string, { version?: string; optional?: boolean }>;
  const want = (JSON.parse(readFileSync(join(tree, 'package-lock.json'), 'utf8')) as { packages: Entries }).packages;
  const have = (JSON.parse(readFileSync(hidden, 'utf8')) as { packages: Entries }).packages;
  // every package the lockfile installs on any platform (optional ones are other platforms' builds), at its version
  const stale = Object.entries(want)
    .filter(([k, v]) => k.startsWith('node_modules/') && !v.optional && (!have[k] || have[k]!.version !== v.version))
    .map(([k, v]) => `${k.slice(13)}${have[k] ? ` ${have[k]!.version} (the lockfile has ${v.version})` : ' missing'}`);
  if (stale.length) return `node_modules in ${tree} does not match package-lock.json (${stale.slice(0, 3).join(', ')}${stale.length > 3 ? ', …' : ''}): run \`npm ci\``;
  return null;
}

/** node_modules for the copy at `tree`: a copy of the host's cached one for this lockfile (its sha256, the platform
 * and node's major version), else `npm ci`, whose result fills the cache; what it did, or throws */
async function provision(tree: string, root: string, env: NodeJS.ProcessEnv, log: string): Promise<string> {
  const lock = readFileSync(join(tree, 'package-lock.json'));
  const key = `${createHash('sha256').update(lock).digest('hex').slice(0, 16)}-${process.platform}-${process.arch}-node${process.versions.node.split('.')[0]}`;
  const cached = join(root, 'gate-cache', 'node_modules', key);
  const marker = (dir: string) => join(dir, 'node_modules', '.ctk-gate-lock');
  if (existsSync(marker(cached))) {
    cpSync(join(cached, 'node_modules'), join(tree, 'node_modules'), { recursive: true, verbatimSymlinks: true });
    return `node_modules copied from the host's cache (lockfile ${key})`;
  }
  const e = await spawnGroup(['npm', 'ci', '--no-audit', '--no-fund', '--loglevel=error'], { cwd: tree, env, log, timeoutMs: 10 * 60000 }).done;
  if (e.code !== 0) throw new Error(`npm ci failed (${e.error ?? (e.timedOut ? 'timed out' : `exit ${e.code}`)}): ${errorLine(log)}`);
  writeFileSync(marker(tree), `${key}\n`);
  if (!existsSync(cached)) {
    const tmp = `${cached}.tmp-${process.pid}`;
    cpSync(join(tree, 'node_modules'), join(tmp, 'node_modules'), { recursive: true, verbatimSymlinks: true });
    try {
      renameSync(tmp, cached);
    } catch {
      rmSync(tmp, { recursive: true, force: true }); // another agent filled it first
    }
  }
  return `npm ci (lockfile ${key}); cached on the host for the next run`;
}

async function main(): Promise<number> {
  const out = (e: AgentEvent) => process.stdout.write(`${JSON.stringify(e)}\n`);
  const request = await new Promise<Plan | ReapRequest>((res, rej) => {
    let buf = '';
    const onData = (d: Buffer) => {
      buf += d.toString('utf8');
      const nl = buf.indexOf('\n');
      if (nl < 0) return;
      process.stdin.off('data', onData);
      try {
        res(JSON.parse(buf.slice(0, nl)) as Plan | ReapRequest);
      } catch (e) {
        rej(new Error(`the plan is not JSON: ${(e as Error).message}`));
      }
    };
    process.stdin.on('data', onData);
    process.stdin.on('end', () => rej(new Error('stdin ended before a plan')));
  });
  // a reap request (the driver, after losing an agent): what dead agents left on this host, removed
  if (request.schema === 'ctk-gate-reap/1') {
    out({ event: 'leftovers', ...reap(expand(request.root)) });
    return 0;
  }
  if (request.schema !== 'ctk-gate-plan/1') throw new Error(`unknown plan schema ${String((request as { schema: unknown }).schema)}`);
  const plan = request;
  // a plan from another version of the gate, or written by hand, must not leave the agent waiting for nothing
  const h = plan.host;
  if (!Array.isArray(h.cores) || !h.cores.length || !h.cores.every(c => typeof c === 'string' && /^[\d,-]+$/.test(c)))
    throw new Error(`the plan's host.cores is not a list of CPU lists: ${JSON.stringify(h.cores)}`);
  if (!Number.isInteger(h.slots) || h.slots < 1) throw new Error(`the plan's host.slots is not a count of runs: ${JSON.stringify(h.slots)}`);
  const root = expand(plan.host.root);
  const dir = expand(plan.dir);
  const tree = resolve(expand(plan.tree));
  // the jobs' temporary files: in the run's directory beside a copy; outside the tree for a run in place (the laptop's
  // run directory is under tools/gate/out/: a TMPDIR there put the gate's own tests' temporary copies inside the tree)
  const tmp = plan.copy ? join(dir, 'tmp') : join(root, 'tmp', plan.run);
  // the enforced jobs' copies of their inputs: outside every tree, so that no module resolution climbs into one
  const enforceDir = plan.copy ? join(dir, 'enforce') : join(root, 'enforce', plan.run);
  // the end of the run, however it ends: its copy and its work and temporary directories go (logs and records stay),
  // and so does its entry for the reaper
  let registration: Registration | null = null;
  const cleanup = () => {
    if (!plan.keep) {
      if (plan.copy) rmSync(tree, { recursive: true, force: true });
      rmSync(join(dir, 'work'), { recursive: true, force: true });
      rmSync(tmp, { recursive: true, force: true });
      rmSync(enforceDir, { recursive: true, force: true });
    }
    registration?.remove();
  };
  // the driver is gone when stdin ends (it stopped, crashed, or its connection dropped): stop everything and leave
  let gone = false;
  process.stdin.on('end', () => {
    gone = true;
    process.stderr.write('agent: stdin ended (the driver is gone): stopping every job\n');
    stopAll();
    setTimeout(() => process.exit(3), 3000).unref();
  });
  process.stdin.resume();
  // however the agent ends (its driver gone, a crash, the driver's pipe closing under a write), no job outlives it
  // and its copy goes; only SIGKILL skips this, and the next agent on the host reaps what it left (reap.ts)
  process.on('exit', () => {
    killAll();
    cleanup();
  });
  process.stdout.on('error', () => {
    gone = true;
    stopAll();
    setTimeout(() => process.exit(3), 3000).unref();
  });
  for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const)
    process.on(sig, () => {
      stopAll();
      setTimeout(() => process.exit(130), 3000).unref();
    });

  const t0 = Date.now();
  for (const d of ['logs', 'records', 'work']) mkdirSync(join(dir, d), { recursive: true });
  mkdirSync(tmp, { recursive: true });
  if (plan.copy) writeFileSync(join(dir, '.ctk-gate-run'), `${plan.run}\n`);
  registration = new Registration(root, { run: plan.run, pid: process.pid, dir, tree, tmp, copy: plan.copy, groups: [], started: new Date().toISOString() });
  onSpawn(pgid => registration?.add(pgid));
  // every job's temporary files in the run's own directory, removed with it
  const env: NodeJS.ProcessEnv = { ...process.env, CTK_COMMIT: plan.commit, CTK_GATE_RUN: plan.run, TMPDIR: tmp };
  // a gate started from a test (the gate's own tests, run by a gate) must not hand node:test's child-process context
  // to its jobs: a `node --test` that inherits it runs no files
  delete env['NODE_TEST_CONTEXT'];
  for (const [k, v] of Object.entries(plan.host.env)) env[k] = expand(v);
  const tc = toolchain(env);
  out({ event: 'hello', host: plan.host.name, pid: process.pid, toolchain: tc });
  // what agents killed outright left on this host
  {
    const t = Date.now();
    const r = reap(root, plan.run);
    if (r.reaped.length) out({ event: 'prepare', step: 'leftovers', ok: true, ms: Date.now() - t, detail: r.reaped.join('; ') });
  }

  // 2. the cache
  const results: JobResult[] = [];
  const cacheDir = join(root, 'gate-cache', 'passed');
  let todo = plan.suites;
  if (plan.treeHash && !plan.noCache) {
    todo = [];
    for (const s of plan.suites) {
      const f = join(cacheDir, `${cacheKey(plan.treeHash, s, tc, !!plan.enforce && !s.inputs?.unenforced)}.json`);
      if (existsSync(f)) {
        const hit = JSON.parse(readFileSync(f, 'utf8')) as JobResult & { run: string; date: string };
        const r: JobResult = { ...hit, cached: { run: hit.run, date: hit.date } };
        results.push(r);
        out({ event: 'end', result: r });
      } else todo.push(s);
    }
  }
  const finish = () => {
    // 6. clean up: the copy, the work and temporary directories (logs and records stay)
    cleanup();
    out({ event: 'done', ms: Date.now() - t0 });
    return 0;
  };
  if (!todo.length) return finish();

  // 3. a slot (unless this agent runs inside a job of another gate run, which holds one already and whose job's cores
  // this agent's jobs share, unpinned); the agent keeps to the host's cores, each job to cores of its own
  let cores: Cores | null = null;
  if (!process.env['CTK_GATE_SLOT']) {
    const slot = await acquireSlot(join(root, 'gate-locks'), plan.host.slots, `run ${plan.run} (agent pid ${process.pid}, since ${new Date().toISOString()})`, holders =>
      out({ event: 'waiting', holders }),
    );
    const c = new Cores(plan.host.cores, Math.round((slot.index * plan.host.cores.length) / plan.host.slots));
    if (pinSelf(c.all)) cores = c;
    else process.stderr.write(`agent: could not pin to CPUs ${c.all} (taskset); jobs run unpinned\n`);
    out({ event: 'slot', index: slot.index, cpus: c.all, waitedMs: slot.waitedMs });
  }
  env['CTK_GATE_SLOT'] = 'held';

  // 4. preparation: a failed step fails the jobs that need it, with its message
  const blocked = new Map<string, string>();
  const step = (name: string, ok: boolean, ms: number, detail: string) => out({ event: 'prepare', step: name, ok, ms, detail });
  if (plan.copy) pruneOldRuns(root, plan.run);
  if (plan.deps !== 'none') {
    const t = Date.now();
    let err: string | null = null;
    let detail = '';
    if (plan.deps === 'check') {
      err = checkNodeModules(tree);
      detail = `checked against package-lock.json in ${tree}`;
    } else {
      try {
        detail = await provision(tree, root, env, join(dir, 'logs', 'npm-ci.log'));
      } catch (e) {
        err = `node_modules: ${(e as Error).message}`;
      }
      err ??= checkNodeModules(tree);
    }
    step('node_modules', !err, Date.now() - t, err ?? detail);
    if (err) for (const s of todo) blocked.set(s.name, err);
  }
  const thirdParty = env['CTK_THIRD_PARTY'] || join(tree, '..', '_third_party');
  if (todo.some(s => s.specData && !blocked.has(s.name))) {
    const t = Date.now();
    const log = join(dir, 'logs', 'spec-data.log');
    const g = spawnGroup(['node', 'apps/wasm/src/spec/data.ts'], { cwd: tree, env, log, timeoutMs: 10 * 60000 });
    const e = await g.done;
    const ok = e.code === 0;
    const detail = ok ? tailOf(log, 1).join('') : `the spec data could not be fetched or checked (${e.error ?? `exit ${e.code}`}): ${errorLine(log)}`;
    step('spec data', ok, Date.now() - t, detail);
    if (!ok) for (const s of todo) if (s.specData) blocked.set(s.name, detail);
  }
  for (const s of todo)
    for (const d of s.data ?? []) {
      const p = join(thirdParty, d);
      if (!existsSync(p) && !blocked.has(s.name)) blocked.set(s.name, `missing data: ${p} (the corpora are read from $CTK_THIRD_PARTY; copy them there)`);
    }

  // 5. the jobs (enforced: the tree's files and workspaces, read once)
  let all: string[] | null = null;
  let ws: ReturnType<typeof readWorkspaces> | null = null;
  const traced = !!plan.enforce && haveStrace();
  if (plan.enforce) step('enforce', true, 0, traced ? 'each job in a copy of its declared inputs, traced (strace)' : 'each job in a copy of its declared inputs; strace is not here: a read outside them fails, unnamed');
  const runOne = async (s: Suite): Promise<JobResult> => {
    const name = fileName(s.name);
    const log = join(dir, 'logs', `${name}.log`);
    const records = join(dir, 'records', `${name}.jsonl`);
    const work = join(dir, 'work', name);
    const why = blocked.get(s.name);
    if (why || gone) {
      const r: JobResult = { suite: s.name, exit: null, signal: null, timedOut: false, ms: 0, log, records: null, error: why ?? 'the driver is gone' };
      out({ event: 'end', result: r });
      return r;
    }
    rmSync(records, { force: true });
    mkdirSync(work, { recursive: true });
    const sub = (a: string) => a.replaceAll('{work}', work).replaceAll('{thirdParty}', thirdParty).replaceAll('{jobs}', String(s.jobs));
    const argv = s.argv.map(sub);
    const jenv: NodeJS.ProcessEnv = { ...env, ...Object.fromEntries(Object.entries(s.env ?? {}).map(([k, v]) => [k, sub(expand(v))])) };
    // the job contract (README.md, "Items"): every item, its lines appended to the records file; nothing inherited
    // from a gate or a gated job this agent runs inside
    delete jenv['GATED_ITEMS'];
    delete jenv['GATED_RESULTS'];
    if (s.report !== 'exit') jenv['GATED_RESULTS'] = records;
    if (s.report === 'node-test') {
      const inherited = (env['NODE_OPTIONS'] ?? '').split(/\s+/).filter(o => o && !o.startsWith('--test-reporter'));
      jenv['NODE_OPTIONS'] = [...inherited, '--test-reporter=spec', '--test-reporter-destination=stdout', `--test-reporter=${REPORTER}`, '--test-reporter-destination=stderr'].join(' ');
    }
    let cwd = join(tree, s.cwd);
    // enforced: a copy of its declared inputs, its own node_modules, the data where the host has it
    let enforced: { root: string; files: string[]; links: Map<string, string>; trace: string } | null = null;
    if (plan.enforce && !s.inputs?.unenforced) {
      all ??= treeList(tree);
      ws ??= readWorkspaces(tree);
      const files = filesOf(resolveInputs(s, ws), all);
      const sparse = join(enforceDir, name);
      rmSync(sparse, { recursive: true, force: true });
      const links = sparseTree(tree, sparse, files);
      enforced = { root: sparse, files, links, trace: join(enforceDir, `${name}.trace`) };
      cwd = join(sparse, s.cwd);
      jenv['CTK_THIRD_PARTY'] = thirdParty;
      mkdirSync(enforced.trace, { recursive: true });
    }
    const command = enforced && traced ? [...traceArgv(join(enforced.trace, 't')), ...argv] : argv;
    writeFileSync(log, `${HEADER}${s.name}: ${argv.join(' ')}\n${HEADER}in ${cwd}; ${new Date().toISOString()}\n`);
    if (enforced) appendFileSync(log, `${HEADER}enforced: ${enforced.files.length} of the tree's ${all!.length} files (its declared inputs)${traced ? ', traced' : ''}\n`);
    else if (plan.enforce) appendFileSync(log, `${HEADER}not enforced: ${s.inputs!.unenforced}\n`);
    const mine = cores?.take(width(s, plan.host.cores.length));
    if (mine) appendFileSync(log, `${HEADER}on CPUs ${mine.cpus}\n`);
    out({ event: 'start', suite: s.name });
    const e = await spawnGroup(mine ? ['taskset', '-c', mine.cpus, ...command] : command, { cwd, env: jenv, log, timeoutMs: s.timeout * 60000 }).done;
    if (mine) cores!.release(mine.ids);
    let outside: string[] = [];
    if (enforced && traced) {
      outside = outsideReads(readTraces(enforced.trace, 't', cwd), enforced.root, all!, new Set(enforced.files), enforced.links);
      if (!plan.keep) rmSync(enforced.trace, { recursive: true, force: true });
      if (outside.length) appendFileSync(log, `${HEADER}read outside its inputs: ${outside.join(', ')}\n`);
    }
    let recs: RunnerRecord[] | null = null;
    let error = e.error;
    if (s.report !== 'exit') {
      const lines = existsSync(records) ? readFileSync(records, 'utf8') : '';
      if (!lines.trim()) error ??= `the runner wrote no item records to ${records}`;
      else
        try {
          recs = sumItems(parseItems(lines, records));
        } catch (x) {
          error ??= (x as Error).message;
        }
    }
    const r: JobResult = {
      suite: s.name,
      exit: e.code,
      signal: e.signal,
      timedOut: e.timedOut,
      ms: e.ms,
      log,
      records: recs,
      ...(error ? { error } : {}),
      ...(enforced ? { enforced: { files: enforced.files.length, traced } } : {}),
      ...(outside.length ? { outside } : {}),
    };
    if (enforced && !plan.keep) rmSync(enforced.root, { recursive: true, force: true });
    const verdict = judge(s, plan.host.name, plan.host.arch, r);
    if (verdict.verdicts.some(v => !v.ok)) r.tail = tailOf(log, 22).filter(l => !l.startsWith(HEADER));
    else if (plan.treeHash) {
      mkdirSync(cacheDir, { recursive: true });
      const f = join(cacheDir, `${cacheKey(plan.treeHash, s, tc, !!plan.enforce && !s.inputs?.unenforced)}.json`);
      // a name of its own: two agents may pass the same key at once
      writeFileSync(`${f}.${process.pid}.tmp`, JSON.stringify({ ...r, run: plan.run, date: new Date().toISOString() }));
      renameSync(`${f}.${process.pid}.tmp`, f);
    }
    out({ event: 'end', result: r });
    return r;
  };
  results.push(...(await runPacked(todo, plan.host.cores.length, runOne)));
  return finish();
}

/** remove this host's gate run directories older than 3 days (only directories the gate made: they carry its marker) */
function pruneOldRuns(root: string, current: string): void {
  const limit = Date.now() - 3 * 86400000;
  for (const d of readdirSync(root)) {
    if (!d.startsWith('gate-') || d === `gate-${current}`) continue;
    const marker = join(root, d, '.ctk-gate-run');
    try {
      if (existsSync(marker) && statSync(marker).mtimeMs < limit) rmSync(join(root, d), { recursive: true, force: true });
    } catch {
      // another agent's, being removed: leave it
    }
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().then(
    code => {
      process.exitCode = code;
      // stdin stays open (it watches the driver): leave once the output is flushed
      process.stdout.write('', () => process.exit(code));
    },
    (e: Error) => {
      process.stdout.write(`${JSON.stringify({ event: 'fatal', error: e.message } satisfies AgentEvent)}\n`, () => process.exit(1));
    },
  );
}
