// gate.ts — does this tree pass? (README.md). From any worktree:
//
//   npm run gate -- [quick|affected|full] [options]
//
//   quick            (default) the laptop: type-checks of every workspace a change reaches, tests of the changed ones
//   affected         the suites a change reaches (the workspace graph), on their hosts (uu for x64, bling for arm64)
//   full             every suite on every host: what a pull request needs
//   plan EVENT       what an event (test, checkpoint, pr, integrate, timing, sweep, campaign) requires of this tree,
//                    by the planner's table (events.ts; tools/gated/src/plan.ts has its options); nothing runs
//
// This header is the old in-process driver, reachable as `npm run gate -- --local quick|affected|full …` until it is
// deleted (CTK-029). Without --local, `npm run gate -- EVENT` is gated's client: tools/gated/src/cli.ts.
//
//   --hosts a,b      the hosts of this run (laptop, uu, bling): each runs the suites of its architecture
//   --suites p,q     only these suites: names, prefixes (`spec`, `corpus/torture`) or globs; names opt-in ones too
//   --with p,q       add opt-in suites to the tier
//   --engines a,b    also run the suites on these engines (interp, rv32emu): native only by default
//   --base REF       what quick and affected compare the tree with (default origin/main, from its merge base)
//   --changed f,g    the changed files instead of git's
//   --no-cache       run every suite, even those that passed on this tree, definition and toolchain before
//   --enforce        run each job in a copy of the tree holding only its declared inputs (inputs.ts), traced: a job
//                    that reads another file of the tree fails, naming it (enforce.ts; README.md "Declared inputs")
//   --keep           keep the remote copies and the work directories
//   --json FILE      also write the run record to FILE (it is always in tools/gate/out/runs/<id>.json)
//   --md FILE        write the run as Markdown to FILE (`-`: stdout), for a diary or a pull request
//   --dry-run        print what would run where, and stop
//   -v               print the agents' own messages (stderr) as they come
//
// Exits 0 only when every selected suite ran and passed.

import { spawn, spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { expand, fileName } from './agent.ts';
import { isGit, treeFiles, treeIndex, treeInfo } from './cache.ts';
import { dataPins, fingerprint } from './inputs.ts';
import type { TreeInfo } from './cache.ts';
import { HOSTS, TIER_HOSTS } from './hosts.ts';
import type { GateRecord } from './records.ts';
import { duration, markdown, summary } from './report.ts';
import { affected as affectedBy, changeAgainst, inputsOf, ON_REQUEST, readWorkspaces, select } from './select.ts';
import { SUITES } from './suites.ts';
import { TIERS } from './types.ts';
import type { AgentEvent, Arch, Host, HostRun, JobResult, JobRun, Plan, ReapRequest, Run, Suite, Tier, Verdict } from './types.ts';
import { judge } from './verdict.ts';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

export interface GateOptions {
  repo: string;
  tier: Tier;
  suites?: Suite[];
  hosts?: Record<string, Host>;
  /** the hosts of this run (names); default: the tier's */
  hostNames?: string[];
  only?: string[];
  with?: string[];
  /** engines that run only when asked for (interp, rv32emu): `--engines` */
  engines?: string[];
  base?: string;
  changed?: string[];
  noCache?: boolean;
  keep?: boolean;
  /** each job in a copy of its declared inputs, traced (enforce.ts) */
  enforce?: boolean;
  /** tools/gate/out */
  out?: string;
  /** how the agents treat node_modules (default: npm-ci in a copy, check in place) */
  deps?: Plan['deps'];
  log?: (line: string) => void;
  verbose?: boolean;
  dryRun?: boolean;
}

/** a path or a command word that may go into the one constant shell line of an ssh call */
const SAFE = /^[\w~./@:-]+$/;
const safe = (s: string, what: string): string => {
  if (!SAFE.test(s)) throw new Error(`${what} ${JSON.stringify(s)} has characters the gate will not put on an ssh command line`);
  return s;
};
/** a path under `~/` as ssh and rsync take it (relative to the home directory) */
const remote = (p: string): string => (p.startsWith('~/') ? p.slice(2) : p);

const stamp = (d: Date) => d.toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);

/** the architecture → host map of a run */
export function hostMap(tier: Tier, hosts: Record<string, Host>, names?: string[]): Partial<Record<Arch, Host>> {
  const out: Partial<Record<Arch, Host>> = {};
  if (names?.length) {
    for (const n of names) {
      const h = hosts[n];
      if (!h) throw new Error(`unknown host ${n} (${Object.keys(hosts).join(', ')})`);
      if (out[h.arch]) throw new Error(`two ${h.arch} hosts in --hosts: ${out[h.arch]!.name} and ${n}`);
      out[h.arch] = h;
    }
    return out;
  }
  for (const [arch, n] of Object.entries(TIER_HOSTS[tier === 'quick' ? 'quick' : 'remote'])) if (hosts[n!]) out[arch as Arch] = hosts[n!];
  return out;
}

/** after losing an agent: what it left on its host (its copy, its jobs' processes), removed now when its agent is gone */
async function leftovers(host: Host, id: string, treeDir: string, ssh: string[] | null): Promise<string> {
  // an agent whose input ended takes up to 3 s to stop its jobs and remove its copy
  await new Promise(r => setTimeout(r, 4000));
  if (!host.ssh && !existsSync(join(expand(treeDir), 'tools/gate/agent.ts')))
    return 'it left nothing behind (its copy is gone, and it stops its jobs before removing it)';
  const argv = ssh
    ? [...ssh, host.ssh!, `${host.envFile ? `. ${safe(host.envFile, 'env file')} && ` : ''}cd ${safe(remote(treeDir), 'path')} && exec node tools/gate/agent.ts`]
    : [process.execPath, join(expand(treeDir), 'tools/gate/agent.ts')];
  const request: ReapRequest = { schema: 'ctk-gate-reap/1', root: host.root };
  const r = spawnSync(argv[0]!, argv.slice(1), { input: `${JSON.stringify(request)}\n`, encoding: 'utf8', timeout: 60000, cwd: host.ssh ? undefined : expand(treeDir) });
  const event = (r.stdout ?? '')
    .split('\n')
    .flatMap(l => {
      try {
        return [JSON.parse(l) as AgentEvent];
      } catch {
        return [];
      }
    })
    .find(e => e.event === 'leftovers');
  if (!event || event.event !== 'leftovers') {
    if (host.ssh && r.status !== 255 && /No such file or directory/.test(r.stderr ?? ''))
      return 'it left nothing behind (its copy is gone, and it stops its jobs before removing it)';
    const why = (r.stderr || r.error?.message || `exit ${r.status}`).trim().split('\n').pop();
    return `what it left could not be checked (${why}): an agent whose input ends stops its jobs and removes its copy; the next gate run on ${host.name} reaps what a killed one left`;
  }
  const mine = (l: string) => l.startsWith(`run ${id} `) || l.startsWith(`${id} `);
  const reaped = event.reaped.find(mine);
  if (reaped) return `it left ${reaped.slice(reaped.indexOf(': ') + 2)} now`;
  if (event.running.some(mine)) return `its agent still runs there: it stops its jobs and removes its copy when it sees its input end`;
  return 'it left nothing behind (no copy, no processes)';
}

interface HostOutcome {
  hr: HostRun;
  results: JobResult[];
}

let interrupted = false;
const agents = new Set<{ end(): void }>();

/** one host's part of a run: the copy, the agent, its events */
async function driveHost(o: GateOptions, id: string, host: Host, suites: Suite[], tree: TreeInfo | null, local: string, t0: number): Promise<HostOutcome> {
  const log = o.log ?? (() => {});
  const say = (m: string) => log(`[${duration(Date.now() - t0).padStart(12)}] ${host.name.padEnd(6)} ${m}`);
  const hr: HostRun = { host: host.name, toolchain: null, slot: null, prepare: [], ms: 0 };
  const results = new Map<string, JobResult>();
  const hostDir = join(local, host.name);
  mkdirSync(hostDir, { recursive: true });
  const agentLog = join(hostDir, 'agent.log');
  const start = Date.now();
  const dir = host.copy ? `${host.root}/gate-${id}` : hostDir;
  const treeDir = host.copy ? `${dir}/tree` : o.repo;
  const ssh = host.ssh ? ['ssh', '-o', 'BatchMode=yes', '-o', 'ConnectTimeout=10', '-o', 'ServerAliveInterval=30', '-o', 'ServerAliveCountMax=4'] : null;
  try {
    // the copy: exactly the tree's files (cache.ts, treeFiles), into a directory of this run's own
    if (host.copy) {
      const files = treeFiles(o.repo);
      const dest = host.ssh ? `${safe(host.ssh, 'host')}:${safe(remote(treeDir), 'path')}/` : `${expand(treeDir)}/`;
      const t = Date.now();
      const r = spawnSync('rsync', ['-a', '--mkpath', '--from0', '--files-from=-', ...(ssh ? ['-e', ssh.join(' ')] : []), `${o.repo}/`, dest], {
        input: files.join('\0'),
        encoding: 'utf8',
        timeout: 300000,
      });
      if (r.status !== 0) {
        const lines = (r.stderr || r.error?.message || `exit ${r.status}`).trim().split('\n');
        // ssh's own message says why a host is unreachable; rsync's last lines only that the connection closed
        const why = [...lines.filter(l => l.startsWith('ssh:')), ...lines.slice(-1)].slice(0, 2).join(' / ');
        throw new Error(host.ssh ? `${host.name} unreachable, or the copy failed (rsync exit ${r.status}): ${why}` : `the copy failed: ${why}`);
      }
      hr.copyMs = Date.now() - t;
      say(`copied ${files.length} files in ${duration(hr.copyMs)} to ${treeDir}`);
    }
    const plan: Plan = {
      schema: 'ctk-gate-plan/1',
      run: id,
      host: { name: host.name, arch: host.arch, cores: host.cores, slots: host.slots, env: host.env, root: host.root, ...(host.thirdParty ? { thirdParty: host.thirdParty } : {}) },
      tree: treeDir,
      copy: host.copy,
      dir,
      deps: o.deps ?? (host.copy ? 'npm-ci' : 'check'),
      suites,
      treeHash: tree?.hash ?? null,
      noCache: !!o.noCache,
      commit: tree ? `${tree.head}${tree.dirty ? '+' : ''}` : 'unknown',
      keep: !!o.keep,
      ...(o.enforce ? { enforce: true } : {}),
    };
    const argv = ssh
      ? [...ssh, host.ssh!, `${host.envFile ? `. ${safe(host.envFile, 'env file')} && ` : ''}cd ${safe(remote(treeDir), 'path')} && exec node tools/gate/agent.ts`]
      : [process.execPath, join(expand(treeDir), 'tools/gate/agent.ts')];
    const child = spawn(argv[0]!, argv.slice(1), { cwd: host.ssh ? undefined : expand(treeDir), stdio: ['pipe', 'pipe', 'pipe'] });
    const handle = { end: () => child.stdin.end() };
    agents.add(handle);
    let stderr = '';
    child.stderr.on('data', (d: Buffer) => {
      stderr = (stderr + d.toString()).slice(-4000);
      appendFileSync(agentLog, d);
      if (o.verbose) for (const l of d.toString().split('\n').filter(Boolean)) say(`agent: ${l}`);
    });
    child.stdin.on('error', () => {}); // the agent may be gone already
    child.stdin.write(`${JSON.stringify(plan)}\n`);
    let done = false;
    const exited = new Promise<{ code: number | null; signal: string | null }>(res => child.on('close', (code, signal) => res({ code, signal })));
    const spawnError = new Promise<Error>(res => child.on('error', res));
    const lines = createInterface({ input: child.stdout });
    lines.on('line', line => {
      let e: AgentEvent;
      try {
        e = JSON.parse(line) as AgentEvent;
      } catch {
        appendFileSync(agentLog, `stdout: ${line}\n`);
        return;
      }
      switch (e.event) {
        case 'hello':
          hr.toolchain = e.toolchain;
          say(`agent ${e.pid}: node ${e.toolchain.node}${e.toolchain.tools['clang'] ? `, ${e.toolchain.tools['clang']}` : ''}`);
          break;
        case 'waiting':
          say(`waiting for a slot: ${e.holders.join('; ') || 'all held'}`);
          break;
        case 'slot':
          hr.slot = { index: e.index, cpus: e.cpus, waitedMs: e.waitedMs };
          say(`slot ${e.index}; cores on CPUs ${e.cpus}${e.waitedMs > 1000 ? ` (waited ${duration(e.waitedMs)})` : ''}`);
          break;
        case 'prepare':
          hr.prepare.push({ step: e.step, ok: e.ok, ms: e.ms, detail: e.detail });
          say(`${e.ok ? 'ready' : 'FAILED'} ${e.step}: ${e.detail} (${duration(e.ms)})`);
          break;
        case 'start':
          say(`start  ${e.suite}`);
          break;
        case 'end': {
          results.set(e.result.suite, e.result);
          if (e.result.outside?.length) say(`READ OUTSIDE ITS INPUTS ${e.result.suite}: ${e.result.outside.slice(0, 5).join(', ')}${e.result.outside.length > 5 ? ', …' : ''}`);
          const s = suites.find(x => x.name === e.result.suite);
          const v = s ? judge(s, host.name, host.arch, e.result) : null;
          const bad = v?.verdicts.filter(x => !x.ok) ?? [];
          const counts = (v?.records ?? []).map(r => `${r.runnerKey} ${r.passed}${r.failed ? ` (${r.failed} ${s?.failuresAllowed ? 'known failures' : 'failed'})` : ''}`).join(', ');
          say(`${e.result.cached ? 'cached' : bad.length ? 'FAIL  ' : 'pass  '} ${e.result.suite}${counts ? `: ${counts}` : ''}${e.result.cached ? '' : ` (${duration(e.result.ms)})`}${bad.length ? `: ${bad[0]!.message.split('\n')[0]}` : ''}`);
          break;
        }
        case 'done':
          done = true;
          child.stdin.end();
          break;
        case 'fatal':
          hr.error = `the agent failed: ${e.error}`;
          break;
      }
    });
    const end = await Promise.race([exited, spawnError.then(err => ({ code: null, signal: null, err }))]);
    agents.delete(handle);
    await new Promise(r => setImmediate(r));
    if ('err' in end) throw new Error(`${argv[0]}: ${(end as { err: Error }).err.message}`);
    if (!done && !hr.error) {
      const last = stderr.trim().split('\n').slice(-3).join(' / ');
      if (host.ssh && end.code === 255 && !hr.toolchain) hr.error = `${host.name} unreachable: ${last || 'ssh exited 255'}`;
      else if (interrupted) hr.error = 'interrupted';
      else {
        // lost: say how, and what it left behind on the host
        const how = host.ssh && end.code === 255 ? 'the connection dropped (ssh exit 255)' : end.signal ? `the agent was killed (${end.signal})` : `the agent exited ${end.code}`;
        hr.error = `${host.name} lost: ${how} before the run ended${last ? ` (${last})` : ''}; ${await leftovers(host, id, treeDir, ssh)} (${agentLog})`;
      }
    }
    // the logs and records come back (small), so the run's evidence is on this machine
    if (host.copy && hr.toolchain) {
      const src = host.ssh ? `${host.ssh}:${remote(dir)}/` : `${expand(dir)}/`;
      const r = spawnSync('rsync', ['-a', ...(ssh ? ['-e', ssh.join(' ')] : []), '--include=/logs/***', '--include=/records/***', '--exclude=*', src, `${hostDir}/`], { encoding: 'utf8', timeout: 120000 });
      if (r.status === 0)
        for (const res of results.values()) if (!res.cached) res.log = join(hostDir, 'logs', basename(res.log));
      else say(`could not fetch the logs: ${(r.stderr || '').trim().split('\n').pop()}`);
    }
  } catch (e) {
    hr.error = (e as Error).message;
  }
  if (hr.error) say(`ERROR: ${hr.error}`);
  hr.ms = Date.now() - start;
  // every suite has a result: one the agent never reported failed with the host's error
  const out = suites.map(
    s =>
      results.get(s.name) ?? {
        suite: s.name,
        exit: null,
        signal: null,
        timedOut: false,
        ms: 0,
        log: join(hostDir, 'logs', `${fileName(s.name)}.log`),
        records: null,
        error: hr.error ?? 'the agent did not report it',
      },
  );
  return { hr, results: out };
}

/** a whole run: selection, every host at once, verdicts, the run record */
export async function runGate(o: GateOptions): Promise<Run> {
  const t0 = Date.now();
  const started = new Date();
  const log = o.log ?? (() => {});
  const suites = o.suites ?? SUITES;
  const hosts = o.hosts ?? HOSTS;
  const git = isGit(o.repo);
  let tree: TreeInfo | null = null;
  if (git)
    try {
      tree = treeInfo(o.repo);
    } catch (e) {
      log(`no tree hash (${(e as Error).message.split('\n')[0]}): nothing is cached`);
    }
  let changed: string[] | undefined = o.changed;
  let aff: ReturnType<typeof affectedBy> | null = null;
  if (o.tier !== 'full' && (changed || git)) {
    const c = changeAgainst(o.repo, { base: o.base ?? 'origin/main', changed, git });
    changed = c.files;
    aff = affectedBy(readWorkspaces(o.repo), c.files, c.roots);
  }
  const sel = select(suites, { tier: o.tier, affected: aff, only: o.only, with: o.with, engines: o.engines, hostOf: hostMap(o.tier, hosts, o.hostNames) });
  const id = `${basename(o.repo).replace(/[^\w-]+/g, '_')}-${stamp(started)}-${Math.random().toString(16).slice(2, 6)}`;
  const outDir = o.out ?? join(o.repo, 'tools/gate/out');
  const local = join(outDir, 'runs', id);
  if (aff) {
    log(`changed: ${changed!.length} files; workspaces ${[...aff.direct].join(', ') || 'none'}${aff.docs.size ? `; documents of ${[...aff.docs].join(', ')}` : ''}${aff.all ? `; everything (${aff.outside.filter(x => x.includes(' (')).slice(0, 2).join(', ')})` : aff.outside.length ? `; outside the workspaces ${aff.outside.slice(0, 3).join(', ')}${aff.outside.length > 3 ? ', …' : ''} (what declares them)` : ''}`);
    for (const r of aff.roots) log(`  ${r}`);
  }
  log(`gate ${o.tier}: tree ${tree?.hash.slice(0, 12) ?? '(no git)'}${tree ? ` (HEAD ${tree.head}${tree.dirty ? ' + changes' : ''})` : ''}; ${sel.runs.map(r => `${r.host.name}: ${r.suites.length} suites`).join(', ') || 'nothing to run'}; run ${id}`);
  // with --hosts, suites of an architecture none of the named hosts has are left out, as asked; otherwise a suite
  // without a host is a failure
  const leftOut = o.hostNames?.length ? sel.notRun.map(n => ({ suite: n.suite, arch: /no (\w+) host/.exec(n.why)?.[1] ?? '?' })) : [];
  if (leftOut.length) sel.notRun = [];
  for (const n of sel.notRun) log(`not run: ${n.suite} (${n.why})`);
  if (sel.onRequest.length) log(`native only: ${sel.onRequest.length} suites on ${ON_REQUEST.join(' and ')} not run (--engines ${ON_REQUEST.join(',')} adds them)`);
  if (leftOut.length) log(`left out (--hosts ${o.hostNames!.join(',')}): ${leftOut.length} suite runs for ${[...new Set(leftOut.map(l => l.arch))].join(', ')}`);
  if (o.dryRun) {
    for (const r of sel.runs) for (const s of r.suites) log(`  ${r.host.name.padEnd(6)} ${s.name}  (${s.jobs} cores, ~${s.minutes} min)`);
  }
  const outcomes = o.dryRun ? [] : await Promise.all(sel.runs.map(r => driveHost(o, id, r.host, r.suites, tree, local, t0)));
  const records: GateRecord[] = [];
  const verdicts: Verdict[] = [];
  const jobs: JobRun[] = [];
  // each job's fingerprint: its declared inputs on this tree, with its host's toolchain (inputs.ts), so that two trees'
  // results can be compared
  let fp: ((s: Suite, tc: HostRun['toolchain']) => string) | null = null;
  if (tree && outcomes.length)
    try {
      const index = treeIndex(o.repo, tree.hash);
      const pins = dataPins(o.repo);
      const ws = readWorkspaces(o.repo);
      fp = (s, tc) => fingerprint(inputsOf(s, ws), index, pins, tc ? { node: tc.node, ...tc.tools } : null);
    } catch (e) {
      log(`no fingerprints (${(e as Error).message.split('\n')[0]})`);
    }
  sel.runs.forEach((r, i) => {
    const oc = outcomes[i];
    if (!oc) return;
    for (const res of oc.results) {
      const s = r.suites.find(x => x.name === res.suite)!;
      const j = judge(s, r.host.name, r.host.arch, res);
      records.push(...j.records);
      verdicts.push(...j.verdicts);
      jobs.push({ ...res, host: r.host.name, ...(s.failuresAllowed ? { failuresAllowed: true } : {}), ...(fp ? { inputs: fp(s, oc.hr.toolchain) } : {}) });
    }
  });
  if (!o.dryRun && !jobs.length && !sel.notRun.length) log('nothing to run: the change reaches no suite');
  const finished = new Date();
  const run: Run = {
    schema: 'ctk-gate-run/1',
    id,
    tier: o.tier,
    started: started.toISOString(),
    finished: finished.toISOString(),
    ms: Date.now() - t0,
    tree: { hash: tree?.hash ?? null, head: tree?.head ?? null, dirty: tree?.dirty ?? false, worktree: o.repo, ...(changed ? { changed } : {}) },
    notRun: sel.notRun,
    ...(leftOut.length ? { leftOut } : {}),
    hosts: outcomes.map(x => x.hr),
    jobs,
    records,
    verdicts,
    verdict: verdicts.every(v => v.ok) && outcomes.every(x => !x.hr.error) && !sel.notRun.length && !interrupted ? 'pass' : 'fail',
  };
  if (!o.dryRun) {
    mkdirSync(join(outDir, 'runs'), { recursive: true });
    writeFileSync(join(outDir, 'runs', `${id}.json`), `${JSON.stringify(run, null, 1)}\n`);
  }
  return run;
}

function parseArgs(argv: string[]): GateOptions & { json?: string; md?: string } {
  const o: GateOptions & { json?: string; md?: string } = { repo: REPO, tier: 'quick' };
  const list = (v: string | undefined) => (v ?? '').split(',').filter(Boolean);
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    const v = () => {
      const x = argv[++i];
      if (x === undefined) throw new Error(`${a} needs a value`);
      return x;
    };
    if ((TIERS as readonly string[]).includes(a)) o.tier = a as Tier;
    else if (a === '--hosts') o.hostNames = list(v());
    else if (a === '--suites') o.only = list(v());
    else if (a === '--with') o.with = list(v());
    else if (a === '--engines') o.engines = list(v());
    else if (a === '--base') o.base = v();
    else if (a === '--changed') o.changed = list(v());
    else if (a === '--no-cache') o.noCache = true;
    else if (a === '--keep') o.keep = true;
    else if (a === '--enforce') o.enforce = true;
    else if (a === '--json') o.json = resolve(v());
    else if (a === '--md') o.md = v();
    else if (a === '--dry-run') o.dryRun = true;
    else if (a === '-v') o.verbose = true;
    else if (a === '-h' || a === '--help') {
      process.stdout.write(`${headerHelp()}\n`);
      process.exit(0);
    } else throw new Error(`unknown argument ${a} (--help)`);
  }
  return o;
}

const headerHelp = (): string =>
  readFileSyncText(fileURLToPath(import.meta.url))
    .split('\n')
    .filter(l => l.startsWith('//'))
    .map(l => l.slice(3))
    .join('\n');

function readFileSyncText(f: string): string {
  return (spawnSync('cat', [f], { encoding: 'utf8' }).stdout as string) ?? '';
}

async function main(): Promise<number> {
  let o: ReturnType<typeof parseArgs>;
  try {
    o = parseArgs(process.argv.slice(2));
  } catch (e) {
    process.stderr.write(`gate: ${(e as Error).message}\n`);
    return 2;
  }
  o.log = l => process.stderr.write(`${l}\n`);
  const stop = () => {
    if (interrupted) process.exit(130);
    interrupted = true;
    process.stderr.write('gate: interrupted: stopping the agents (again to quit at once)\n');
    for (const a of agents) a.end();
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  const run = await runGate(o);
  if (o.dryRun) return 0;
  process.stdout.write(`${summary(run)}\n`);
  process.stdout.write(`run record: ${join(o.out ?? join(o.repo, 'tools/gate/out'), 'runs', `${run.id}.json`)}\n`);
  if (o.json) writeFileSync(o.json, `${JSON.stringify(run, null, 1)}\n`);
  if (o.md === '-') process.stdout.write(`\n${markdown(run)}`);
  else if (o.md) writeFileSync(resolve(o.md), markdown(run));
  return run.verdict === 'pass' ? 0 : 1;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (!existsSync(REPO)) throw new Error(`no repository at ${REPO}`);
  try {
    const args = process.argv.slice(2);
    // `plan EVENT`: the demands an event requires of this tree (tools/gated's planner; the policy is events.ts)
    if (args[0] === 'plan') process.exitCode = await (await import('../gated/src/plan.ts')).main(args.slice(1));
    // the old in-process driver, until it is deleted (CTK-029 tasks.md): quick, affected, full
    else if (args.includes('--local')) {
      process.argv = process.argv.filter(a => a !== '--local');
      process.exitCode = await main();
    } else if (!args.length || (TIERS as readonly string[]).includes(args[0]!) || args[0]!.startsWith('-')) {
      process.stderr.write(
        `gate: ${args[0] ? `\`${args[0]}\`` : 'no command'}: the gate is gated's client now (tools/gated/src/cli.ts):\n` +
          '  npm run gate -- test          while working: the checks of what you changed (agents)\n' +
          '  npm run gate -- checkpoint    at a milestone (agents)\n' +
          '  npm run gate -- pr | integrate   a pull request\'s final tree, a combined branch (the coordinator)\n' +
          '  npm run gate -- plan EVENT    what an event would run; hosts, explain ID, wait ID, status\n' +
          '  npm run gate -- --local quick|affected|full …   the old in-process driver, until it is deleted\n',
      );
      process.exitCode = 2;
    } else process.exitCode = await (await import('../gated/src/cli.ts')).main(args);
  } catch (e) {
    // a usage error (an unknown host, a --suites pattern that names no suite): one line, not a stack, and a failure
    process.stderr.write(`gate: ${e instanceof Error ? e.message : String(e)}\n`);
    process.exitCode = 2;
  }
}
