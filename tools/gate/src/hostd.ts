// hostd.ts — a host's executor (CTK-029 design §6.3): the server's hands on one machine. It speaks JSON lines: commands
// on stdin, events on stdout. On uu it is the server's own child; on another host it is started over ssh and its
// stdio is joined to the server's socket: the server starts it over ssh (server.ts --ssh-hosts; bling from uu, with a
// key of its own), or `npm run gate -- server attach HOST` joins it from a machine that reaches both (deploy.ts).
//
//   node <gate>/src/hostd.ts --name HOST [--deploy FILE] [--root DIR]
//
// HOST is one of the hosts of FILE (default deploy.json in the current directory): what `server up` wrote beside the
// server's code from the client's configuration (deploy.ts), never a .gate.d/ of its own.
//
// Each job is one `node TREE/<gate>/agent.ts --job DIR` (job.ts; <gate> is where the gate is in the tree, the job's
// `run.tool`: the tree's own job code), started detached (a session of its
// own, setsid) in its own directory <root>/gated/jobs/<id>/, so it outlives this process and its connection. hostd
// follows the job's results file and streams each finished item's line as it is written, then the job's end. It
// stops a job by signalling the job's process group (SIGTERM, SIGKILL after 10 s, then the runner groups the job
// registered for reap.ts). Trees are <root>/gated/trees/<tree>/, uploaded by the client.
//
// When its input ends (the server or the connection is gone) it keeps its jobs running for 30 s: a new hostd that
// starts on the host within that time takes them over (it finds them in their directories and reports them); after
// that, if none did, it stops them and exits. The server, for its part, calls the host lost 45 s after the connection
// dropped and runs the jobs' remaining items again.
//
// Commands:                                                      Events:
//   {"op":"start","job":{…}}      start a job                     {"ev":"hello","name","arch","pid","nproc","jobs":[{id,state}],"toolchain"}
//   {"op":"kill","id"}            stop it                         {"ev":"item","id","line"}       a finished item (ctk-records/2)
//   {"op":"forget","id"}          its end was received            {"ev":"end","id","end"}         job.ts's end.json
//   {"op":"list","re","tree","tool","suites"}  the suites' items   {"ev":"listed","re","items","errors"}
//   {"op":"has","re","paths"}     which data paths exist           {"ev":"has","re","present"}
//   {"op":"trees","re","trees"}   which trees are here             {"ev":"trees","re","present"}
//   {"op":"tail","re","id","lines"}  a job's log, its last lines    {"ev":"tail","re","lines"|null,"why"?}
//   {"op":"sample"}               the load now                     {"ev":"load","load","nproc","at","busy","busyGate","gateCpus","slots"}
//                                                                  also every 10 s; busy: CPUs busy since the last sample
//                                                                  (/proc/stat), all and the gate's (usage.ts HostCpu)
//                                                                  {"ev":"usage","id","samples"}  every 10 s, a running job's
//                                                                  new samples of its process tree (usage.ts, CTK-037)
//
// Every second while a job runs it samples the job's process tree from /proc (usage.ts): CPU, resident memory, processes.
// The end it sends carries them (`usage`: totals and every sample), and usage.json in the job's directory keeps them.

import { spawn } from 'node:child_process';
import { closeSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { cpus, homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { writeAllowance } from '../batches.ts';
import { toolchain } from '../agent.ts';
import type { ServerDef } from '../config.ts';
import type { Host, Suite } from '../types.ts';
import type { JobRun } from './types.ts';
import { cpuList, HostCpu, JobUsage, machine, readCpuTimes, readHostSignals, readLockHolder, readProcs, readSchedstat, RunWait, treeUsage } from './usage.ts';

/** what `server up` writes beside the server's code (deploy.ts): the hosts and the server from the client's
 * configuration */
export interface Deployment {
  schema: 'ctk-gate-deploy/1';
  server: ServerDef;
  hosts: Record<string, Host>;
  /** the configuration it came from */
  config: string;
  /** where the gate is in the app (as in the repository: `tools/gate`) */
  tool: string;
}

export function readDeploy(file: string): Deployment {
  const d = JSON.parse(readFileSync(file, 'utf8')) as Deployment;
  if (d.schema !== 'ctk-gate-deploy/1') throw new Error(`${file}: not a ctk-gate-deploy/1 (npm run gate -- server up writes it)`);
  return d;
}

const expand = (p: string): string => (p === '~' ? homedir() : p.startsWith('~/') ? join(homedir(), p.slice(2)) : p);

/** what the server asks a host to run (the parts of tools/gate/job.ts's GatedJob the server decides) */
export interface StartJob {
  id: string;
  tree: string;
  /** the gate in the tree, the suite as the client's configuration resolved it */
  run: JobRun;
  suite?: string;
  argv?: string[];
  items: string[];
  coarse: boolean;
  cpus?: string;
  timeoutMs: number;
  commit?: string;
  /** run it in a copy of its suite's declared inputs, traced (tools/gate/job.ts, enforce.ts) */
  enforce?: boolean;
  /** elastic (CTK-041): its grant at start, and its batch size when it runs in batches (job.ts, batches.ts) */
  workers?: number;
  batch?: number;
  /** a timed job: the timing slot (CPU) the scheduler gave it, which tools/uu/timed.sh takes (CTK-043) */
  slot?: number;
}

export interface Tracked {
  id: string;
  dir: string;
  offset: number;
  /** a partial line read so far */
  rest: string;
  ended: boolean;
  killAt?: number;
  /** its process group has had the SIGTERM of a stop (a stop asked before the agent's pid was known is sent by poll) */
  stopSent?: boolean;
  /** its agent's pid, once status.json has it */
  pid?: number;
  /** what its process tree used (usage.ts) */
  usage?: JobUsage;
}

const ORPHAN_GRACE_MS = 30_000;
const DAY = 86_400_000;

/** the lock file of each timing CPU, as tools/uu/timed.sh takes them: the first CPU's is `.timing.lock` (every timed run's
 * before CTK-042, so a tree's older script and a new one never time on it at once), another's `.timing.CPU.lock` */
export function timingLocks(cpus: number[], dir: string): string[] {
  return cpus.map((c, k) => join(dir, k === 0 ? '.timing.lock' : `.timing.${c}.lock`));
}

/** the CPUs that share a CPU's L3 cache, itself included (sysfs); just the CPU where sysfs does not say */
export function l3Group(cpu: number, sys = '/sys/devices/system/cpu'): number[] {
  try {
    return cpuList(readFileSync(join(sys, `cpu${cpu}`, 'cache', 'index3', 'shared_cpu_list'), 'utf8').trim());
  } catch {
    return [cpu];
  }
}

/** a job's CPU list less the CPUs of the groups timed runs hold (CTK-042); the list as it was if nothing is left */
export function withoutHeld(cpus: string, held: number[]): string {
  if (!held.length) return cpus;
  const out = cpuList(cpus).filter(c => !held.includes(c));
  return out.length ? out.join(',') : cpus;
}

export class Hostd {
  readonly host: Host;
  readonly root: string;
  private readonly recover: boolean;
  readonly jobsDir: string;
  readonly treesDir: string;
  readonly node: string;
  private tracked = new Map<string, Tracked>();
  private out: (o: object) => void;
  private timers: NodeJS.Timeout[] = [];
  /** trees that are directories of their own (a local run's worktree), not uploads */
  private trees: Record<string, string>;
  /** clock ticks a second and the page size, for the samples */
  private mach = machine();
  /** the host's CPUs between load samples: all, and the gate's (its `cores`), design §5.4b */
  private hostCpu: HostCpu | null = null;
  private runWait: RunWait | null = null;

  /** the timing locks of a host with `timing`, one per reserved CPU (tools/uu/timed.sh holds one while it measures), and
   * whether any was held at the last look: the scheduler keeps the host quiet only then (CTK-040 design §3.6, CTK-042) */
  private readonly lockPaths: string[];
  /** each timing CPU's L3 group, where the host's timed runs hold their groups (timing.holds) */
  private readonly groups: number[][];
  private lockHeld: boolean | null = null;

  constructor(host: Host, out: (o: object) => void, o: { localJobs?: string; root?: string; node?: string; trees?: Record<string, string>; timingLocks?: string[]; sys?: string } = {}) {
    this.host = host;
    const cpus = host.timing?.groups.flat() ?? [];
    this.lockPaths = o.timingLocks ?? timingLocks(cpus, join(homedir(), 'ctk-uu'));
    this.groups = host.timing?.holds ? cpus.map(c => l3Group(c, o.sys)) : [];
    this.trees = o.trees ?? {};
    this.root = expand(o.root ?? host.root);
    this.recover = !o.localJobs;
    this.jobsDir = join(this.root, o.localJobs ?? 'gated/jobs');
    this.treesDir = join(this.root, 'gated', 'trees');
    this.node = o.node ?? process.execPath;
    this.out = out;
    mkdirSync(this.jobsDir, { recursive: true });
    mkdirSync(this.treesDir, { recursive: true });
  }

  /** take over the jobs left in their directories, say hello, and start following */
  start(): void {
    // Independent --here schedulers must never adopt and stop each other's jobs.
    if (this.recover) writeFileSync(join(this.root, 'gated', 'hostd.owner'), `${process.pid}\n`);
    const jobs: { id: string; state: 'running' | 'ended' }[] = [];
    for (const id of this.recover ? readdirSync(this.jobsDir) : []) {
      const dir = join(this.jobsDir, id);
      if (existsSync(join(dir, 'collected')) || !existsSync(join(dir, 'job.json'))) continue;
      const ended = existsSync(join(dir, 'end.json'));
      jobs.push({ id, state: ended ? 'ended' : 'running' });
      this.tracked.set(id, { id, dir, offset: 0, rest: '', ended: false });
    }
    // the versions its jobs run with (the jobs' node is this one; their environment is this one's with the host's env):
    // the toolchain part of the fingerprints the planner computes (tools/gate/inputs.ts)
    const env: NodeJS.ProcessEnv = { ...process.env, ...Object.fromEntries(Object.entries(this.host.env).map(([k, v]) => [k, expand(v)])) };
    const tc = toolchain(env);
    this.out({ ev: 'hello', name: this.host.name, arch: this.host.arch, pid: process.pid, nproc: cpus().length, jobs, toolchain: { node: tc.node, ...tc.tools } });
    this.prune();
    this.timers.push(setInterval(() => this.poll(), 300));
    this.timers.push(setInterval(() => this.sample(), 10_000));
    this.timers.push(setInterval(() => this.measure(), 1_000));
    this.timers.push(setInterval(() => this.prune(), 3_600_000));
    if (this.lockPaths.length) {
      this.watchLock();
      this.timers.push(setInterval(() => this.watchLock(), 1_000));
    }
    this.sample();
  }

  stop(): void {
    for (const t of this.timers) clearInterval(t);
  }

  handle(m: Record<string, unknown>): void {
    try {
      switch (m['op']) {
        case 'start':
          return this.startJob(m['job'] as StartJob);
        case 'kill':
          return this.kill(String(m['id']));
        case 'resize': {
          // an elastic job's grant changed: its allowance file, which its job.ts reads every half second (CTK-041)
          const dir = join(this.jobsDir, String(m['id']));
          const n = Number(m['workers']);
          if (existsSync(dir) && Number.isInteger(n) && n >= 1) writeAllowance(join(dir, 'workers'), n);
          return;
        }
        case 'forget': {
          const dir = join(this.jobsDir, String(m['id']));
          if (existsSync(dir)) writeFileSync(join(dir, 'collected'), '');
          this.tracked.delete(String(m['id']));
          return;
        }
        case 'list':
          return this.list(m['re'] as number, String(m['tree']), String(m['tool']), m['suites'] as Suite[]);
        case 'has': {
          const tp = expand(this.host.thirdParty ?? join(this.root, '_third_party'));
          return this.out({ ev: 'has', re: m['re'], present: (m['paths'] as string[]).filter(p => !p.includes('..') && existsSync(join(tp, p))) });
        }
        case 'trees':
          return this.out({ ev: 'trees', re: m['re'], present: (m['trees'] as string[]).filter(t => /^[0-9a-f]+$/.test(t) && existsSync(join(this.treesDir, t, '.complete'))) });
        case 'tail':
          return this.out({ ev: 'tail', re: m['re'], ...this.tail(String(m['id']), Number(m['lines'] ?? 40)) });
        case 'sample':
          return this.sample();
        default:
          return this.out({ ev: 'error', error: `unknown op ${String(m['op'])}` });
      }
    } catch (e) {
      this.out({ ev: 'error', error: (e as Error).message, ...(m['re'] !== undefined ? { re: m['re'] } : {}) });
    }
  }

  /** the last lines of a job's log (`gate log`, CTK-033 C1): what its runner printed, and the gate's own `#gate` lines */
  tail(id: string, lines: number): { lines: string[] | null; why?: string } {
    if (!/^[\w.-]+$/.test(id)) throw new Error(`not a job id: ${id}`);
    const dir = join(this.jobsDir, id);
    const f = join(dir, 'log');
    if (!existsSync(f)) return { lines: null, why: existsSync(dir) ? 'it wrote no log' : `its directory is gone from ${this.host.name} (pruned three days after its end)` };
    // the end of a long log is what matters: at most its last megabyte
    const size = statSync(f).size;
    const want = Math.min(size, 1 << 20);
    const buf = Buffer.alloc(want);
    const fd = openSync(f, 'r');
    try {
      readSync(fd, buf, 0, want, size - want);
    } finally {
      closeSync(fd);
    }
    const all = buf.toString('utf8').split('\n');
    if (all[all.length - 1] === '') all.pop();
    return { lines: all.slice(-Math.max(1, Math.min(lines, 5000))) };
  }

  private treePath(tree: string): string {
    if (this.trees[tree]) return this.trees[tree];
    if (!/^[0-9a-f]+$/.test(tree)) throw new Error(`not a tree name: ${tree}`);
    return join(this.treesDir, tree);
  }

  /** an upload is complete when it says so; a tree of its own (a worktree) always is */
  private complete(tree: string, path: string): boolean {
    return !!this.trees[tree] || existsSync(join(path, '.complete'));
  }

  startJob(j: StartJob): void {
    if (!/^[\w.-]+$/.test(j.id)) throw new Error(`not a job id: ${j.id}`);
    const dir = join(this.jobsDir, j.id);
    const tree = this.treePath(j.tree);
    mkdirSync(dir, { recursive: true });
    const end = (infra: string) => {
      writeFileSync(join(dir, 'end.json'), JSON.stringify({ exit: null, signal: null, timedOut: false, ms: 0, infra }));
      this.tracked.set(j.id, { id: j.id, dir, offset: 0, rest: '', ended: false });
    };
    if (!j.run || !/^[\w./-]*$/.test(j.run.tool) || j.run.tool.split('/').includes('..')) return end(`the job does not say where the gate is in its tree (run.tool)`);
    if (!this.complete(j.tree, tree) || !existsSync(join(tree, j.run.tool, 'job.ts'))) return end(`the tree ${j.tree} is not on ${this.host.name}${existsSync(tree) ? ` (incomplete, or without ${j.run.tool}/job.ts)` : ''}`);
    const now = new Date();
    if (!this.trees[j.tree]) utimesSync(join(tree, '.complete'), now, now); // in use: not pruned
    // a host with timing CPUs tells its jobs which (the lock files are named by their order), and a timed job its slot:
    // tools/uu/timed.sh takes that CPU's lock (CTK-043)
    const env = this.host.timing
      ? { ...this.host.env, CTK_UU_TIMING_CPUS: this.host.timing.groups.flat().join(' '), ...(j.slot !== undefined ? { CTK_UU_TIMING_CPU: String(j.slot) } : {}) }
      : this.host.env;
    // a timing group whose run holds its lock now is not the job's: timed.sh would move it off within 5 s (CTK-042)
    if (j.cpus && this.groups.length) j = { ...j, cpus: withoutHeld(j.cpus, this.heldGroups()) };
    writeFileSync(join(dir, 'job.json'), JSON.stringify({ schema: 'ctk-gated-job/1', ...j, host: this.host.name, arch: this.host.arch, tree, root: this.root, env }));
    if (j.batch && j.workers) writeAllowance(join(dir, 'workers'), j.workers);
    const log = openSync(join(dir, 'agent.log'), 'a');
    // detached: a session of its own (setsid), so it outlives this process and the connection
    const child = spawn(this.node, [join(tree, j.run.tool, 'agent.ts'), '--job', dir], { cwd: tree, detached: true, stdio: ['ignore', log, log] });
    closeSync(log);
    child.on('error', e => end(`${this.node}: ${e.message}`));
    child.unref();
    this.tracked.set(j.id, { id: j.id, dir, offset: 0, rest: '', ended: false });
    this.out({ ev: 'started', id: j.id, pid: child.pid ?? null });
  }

  /** SIGTERM to the job's process group; SIGKILL 10 s later if it has not ended. The stop is written to the job's
   * directory first (`stop`): an agent that has no pid yet reads it once it writes its pid, and poll sends the SIGTERM
   * when the pid appears (a tree whose job.ts does not read the file) */
  kill(id: string, sig: NodeJS.Signals = 'SIGTERM'): void {
    const t = this.tracked.get(id);
    const dir = join(this.jobsDir, id);
    if (sig !== 'SIGKILL')
      try {
        writeFileSync(join(dir, 'stop'), JSON.stringify({ at: new Date().toISOString(), signal: sig }));
      } catch {
        // no directory: nothing runs there
      }
    const pid = this.pidOf(dir);
    if (pid) {
      signal(-pid, sig);
      if (t && sig !== 'SIGKILL') t.stopSent = true;
    }
    if (sig === 'SIGKILL') {
      // what the agent started in groups of their own (it registered them for reap.ts)
      const reg = join(this.root, 'gate-agents', `gated-${id}.json`);
      try {
        for (const g of (JSON.parse(readFileSync(reg, 'utf8')) as { groups: number[] }).groups) signal(-g, 'SIGKILL');
      } catch {
        // no registration: nothing more
      }
    } else if (t) t.killAt = Date.now() + 10_000;
  }

  private pidOf(dir: string): number | null {
    try {
      return (JSON.parse(readFileSync(join(dir, 'status.json'), 'utf8')) as { pid: number }).pid;
    } catch {
      return null;
    }
  }

  /** new complete lines of each job's results, then its end once end.json exists */
  poll(): void {
    for (const t of [...this.tracked.values()]) {
      if (t.ended) continue;
      const endFile = join(t.dir, 'end.json');
      const ended = existsSync(endFile); // read before the results: every line written before the end is seen
      this.read(t);
      if (ended) {
        t.ended = true;
        let end: Record<string, unknown>;
        try {
          end = JSON.parse(readFileSync(endFile, 'utf8')) as Record<string, unknown>;
        } catch (e) {
          end = { exit: null, signal: null, timedOut: false, ms: 0, infra: `end.json: ${(e as Error).message}` };
        }
        // a last sample while the agent, its runner reaped, is still there; then the totals go with the end
        this.measure([t]);
        if (t.usage) {
          end = { ...end, usage: t.usage.toJSON() };
          try {
            writeFileSync(join(t.dir, 'usage.json'), JSON.stringify(t.usage.toJSON()));
          } catch {
            // its directory is gone: the end still carries it
          }
        }
        this.out({ ev: 'end', id: t.id, end });
        continue;
      }
      // a stop asked before the agent had a pid: sent once the pid is there
      if (!t.stopSent && existsSync(join(t.dir, 'stop'))) {
        const pid = this.pidOf(t.dir);
        if (pid) {
          signal(-pid, 'SIGTERM');
          t.stopSent = true;
        }
      }
      if (t.killAt && Date.now() > t.killAt) {
        t.killAt = undefined;
        this.kill(t.id, 'SIGKILL');
      }
      // an agent that died without an end (killed outright): its end is that
      const pid = this.pidOf(t.dir);
      if (pid && !alive(pid) && !existsSync(endFile)) {
        writeFileSync(endFile, JSON.stringify({ exit: null, signal: 'SIGKILL', timedOut: false, ms: 0, infra: `the job's agent (pid ${pid}) died without an end` }));
      }
    }
  }

  private read(t: Tracked): void {
    const f = join(t.dir, 'results.jsonl');
    if (!existsSync(f)) return;
    const size = statSync(f).size;
    if (size <= t.offset) return;
    const buf = Buffer.alloc(size - t.offset);
    const fd = openSync(f, 'r');
    try {
      readSync(fd, buf, 0, buf.length, t.offset);
    } finally {
      closeSync(fd);
    }
    t.offset = size;
    const text = t.rest + buf.toString('utf8');
    const lines = text.split('\n');
    t.rest = lines.pop() ?? '';
    for (const line of lines) if (line.trim()) this.out({ ev: 'item', id: t.id, line });
  }

  /** a sample of each running job's process tree (usage.ts): one read of /proc for all of them */
  /** a change of the timing lock, reported at once */
  /** the CPUs of the timing groups whose lock is held now */
  heldGroups(): number[] {
    return this.lockPaths.flatMap((p, k) => (this.groups[k] && readLockHolder(p) !== null ? this.groups[k] : []));
  }

  watchLock(): void {
    if (!this.lockPaths.length) return;
    const pids = this.lockPaths.map(p => readLockHolder(p));
    const pid = pids.find(x => x !== null) ?? null;
    const held = pid !== null;
    if (held === this.lockHeld) return;
    this.lockHeld = held;
    this.out({ ev: 'timing', held, ...(pid !== null ? { pid } : {}) });
  }

  measure(which?: Tracked[]): void {
    const live = (which ?? [...this.tracked.values()]).filter(t => !t.ended || which);
    if (!live.length) return;
    const procs = readProcs();
    const at = Date.now();
    for (const t of live) {
      t.pid ??= this.pidOf(t.dir) ?? undefined;
      if (!t.pid) continue;
      const u = treeUsage(procs, t.pid, this.mach);
      if (u) (t.usage ??= new JobUsage()).add(at, u);
    }
  }

  sample(): void {
    for (const t of this.tracked.values()) {
      const samples = !t.ended && t.usage ? t.usage.unsent() : [];
      if (samples.length) this.out({ ev: 'usage', id: t.id, samples });
    }
    let load: number[] = [];
    try {
      load = readFileSync('/proc/loadavg', 'utf8').split(' ').slice(0, 3).map(Number);
    } catch {
      // not Linux
    }
    this.hostCpu ??= new HostCpu(this.host.cores.flatMap(cpuList));
    const c = this.hostCpu.sample(readCpuTimes());
    // CPU pressure and memory (CTK-040 design §3.4): what pauses the overcommit and plans memory. The pressure is the
    // run-queue wait on the gate's CPUs less the timing groups held now (CTK-044 design §5.2); the host's PSI goes beside
    const sig = readHostSignals();
    const held = this.groups.length ? this.heldGroups() : [];
    this.runWait ??= new RunWait();
    const cpuWait = this.runWait.sample(readSchedstat(), this.host.cores.flatMap(cpuList).filter(c => !held.includes(c)));
    this.out({ ev: 'load', load, nproc: cpus().length, at: Date.now(), ...(c ? { busy: c.busy, busyGate: c.busyGate, gateCpus: c.gateCpus, slots: this.host.cores.length } : {}), ...(cpuWait !== null ? { cpuWait } : {}), ...(sig.cpuSome !== null ? { cpuSome: sig.cpuSome } : {}), ...(sig.memTotalKb !== undefined ? { memTotalKb: sig.memTotalKb } : {}), ...(sig.memAvailKb !== undefined ? { memAvailKb: sig.memAvailKb } : {}), ...(this.lockHeld !== null ? { timingLock: this.lockHeld } : {}) });
  }

  private list(re: number, tree: string, tool: string, suites: Suite[]): void {
    const path = this.treePath(tree);
    const fail = (why: string) => this.out({ ev: 'listed', re, items: {}, errors: Object.fromEntries(suites.map(s => [s.name, why])) });
    if (!/^[\w./-]*$/.test(tool) || tool.split('/').includes('..')) return fail(`not a path in the tree: ${tool}`);
    if (!this.complete(tree, path)) return fail(`the tree ${tree} is not on ${this.host.name}`);
    const child = spawn(this.node, [join(path, tool, 'agent.ts'), '--list'], { cwd: path, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    child.stdout.on('data', (d: Buffer) => (out += d.toString()));
    child.stderr.on('data', (d: Buffer) => (err = (err + d.toString()).slice(-2000)));
    child.on('error', e => fail(e.message));
    child.on('close', code => {
      try {
        const r = JSON.parse(out.trim().split('\n').pop() ?? '') as { items: unknown; errors: unknown };
        this.out({ ev: 'listed', re, items: r.items, errors: r.errors });
      } catch {
        fail(`the lister exited ${code}: ${err.trim().split('\n').pop() ?? ''}`);
      }
    });
    child.stdin.end(JSON.stringify({ tree: path, root: this.root, env: this.host.env, suites, log: join(this.root, 'gated', 'list-npm-ci.log') }));
  }

  /** collected job directories after 3 days, trees unused for a day */
  prune(): void {
    const now = Date.now();
    for (const id of readdirSync(this.jobsDir)) {
      const c = join(this.jobsDir, id, 'collected');
      try {
        if (existsSync(c) && now - statSync(c).mtimeMs > 3 * DAY) rmSync(join(this.jobsDir, id), { recursive: true, force: true });
      } catch {
        // being removed
      }
    }
    const inUse = new Set<string>();
    for (const t of this.tracked.values())
      try {
        if (!t.ended) inUse.add((JSON.parse(readFileSync(join(t.dir, 'job.json'), 'utf8')) as { tree: string }).tree);
      } catch {
        // a job that never started
      }
    for (const t of readdirSync(this.treesDir)) {
      const p = join(this.treesDir, t);
      const mark = join(p, '.complete');
      try {
        const age = now - (existsSync(mark) ? statSync(mark).mtimeMs : statSync(p).mtimeMs);
        if (age > DAY && !inUse.has(p)) rmSync(p, { recursive: true, force: true });
      } catch {
        // being removed
      }
    }
  }

  /** the server is gone: keep the jobs for ORPHAN_GRACE_MS, then stop them unless a new hostd took them over */
  orphaned(exit: () => void): void {
    this.stop();
    setTimeout(() => {
      let owner = '';
      try {
        owner = readFileSync(join(this.root, 'gated', 'hostd.owner'), 'utf8').trim();
      } catch {
        // none
      }
      if (owner !== String(process.pid)) return exit(); // a new hostd has them
      const left = [...this.tracked.values()].filter(t => !t.ended && !existsSync(join(t.dir, 'end.json')));
      for (const t of left) this.kill(t.id, 'SIGTERM');
      setTimeout(() => {
        for (const t of left) if (!existsSync(join(t.dir, 'end.json'))) this.kill(t.id, 'SIGKILL');
        exit();
      }, left.length ? 10_000 : 0);
    }, ORPHAN_GRACE_MS);
  }
}

function signal(pid: number, sig: NodeJS.Signals): void {
  try {
    process.kill(pid, sig);
  } catch {
    // gone
  }
}

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'EPERM';
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const arg = (n: string): string | undefined => {
    const i = process.argv.indexOf(n);
    return i >= 0 ? process.argv[i + 1] : undefined;
  };
  const name = arg('--name');
  const hosts = readDeploy(arg('--deploy') ?? 'deploy.json').hosts;
  const host = name ? hosts[name] : undefined;
  if (!host) throw new Error(`--name HOST: one of ${Object.keys(hosts).join(', ')}`);
  const d = new Hostd(host, o => process.stdout.write(`${JSON.stringify(o)}\n`), { ...(arg('--root') ? { root: arg('--root')! } : {}) });
  createInterface({ input: process.stdin })
    .on('line', line => {
      if (!line.trim()) return;
      try {
        d.handle(JSON.parse(line) as Record<string, unknown>);
      } catch (e) {
        process.stdout.write(`${JSON.stringify({ ev: 'error', error: `not JSON: ${(e as Error).message}` })}\n`);
      }
    })
    .on('close', () => d.orphaned(() => process.exit(0)));
  process.stdout.on('error', () => d.orphaned(() => process.exit(0)));
  d.start();
}
