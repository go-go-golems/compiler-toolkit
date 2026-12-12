// usage.ts — what a job's process tree uses, sampled from /proc by its host's executor (hostd.ts, CTK-037 design §5.4).
//
// One pass reads /proc/<pid>/stat of every process once; a job's figure is the sum over its agent and the agent's
// descendants (by parent pid):
//
//   cpu    utime + stime + cutime + cstime, in ms: the CPU the tree's live processes used, and what the children they
//          reaped used (a compiler that ran and exited is in its parent's cutime once reaped). Kept monotonic: a
//          process that exited but is not reaped yet drops out of the sum for a moment. Missed: a process re-parented
//          to init (a daemon nobody waits for), and whatever ran after the last pass
//   rss    the resident memory of the tree's processes at the pass, KiB: shared pages count once per process, so it
//          is an upper bound
//   procs  how many processes the tree has
//
// Linux only; elsewhere a pass finds no processes and records nothing.

import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, statSync } from 'node:fs';

export interface ProcStat {
  pid: number;
  ppid: number;
  /** utime + stime + cutime + cstime, clock ticks */
  ticks: number;
  /** resident pages */
  rss: number;
}

/** one line of /proc/<pid>/stat; null when it cannot be read as one. The command (field 2) is in parentheses and may
 * hold spaces and parentheses itself: the fields after it start after its last `)` */
export function parseStat(line: string): ProcStat | null {
  const close = line.lastIndexOf(')');
  if (close < 0) return null;
  const pid = Number(line.slice(0, line.indexOf(' ')));
  const f = line.slice(close + 2).split(' ');
  // f[0] is field 3 (state): field n is f[n - 3]
  const n = (i: number): number => Number(f[i - 3]);
  const s: ProcStat = { pid, ppid: n(4), ticks: n(14) + n(15) + n(16) + n(17), rss: n(24) };
  return Number.isFinite(s.pid) && Number.isFinite(s.ppid) && Number.isFinite(s.ticks) && Number.isFinite(s.rss) ? s : null;
}

/** every process's stat, now */
export function readProcs(proc = '/proc'): ProcStat[] {
  let names: string[];
  try {
    names = readdirSync(proc);
  } catch {
    return [];
  }
  const out: ProcStat[] = [];
  for (const name of names) {
    if (!/^\d+$/.test(name)) continue;
    try {
      const s = parseStat(readFileSync(`${proc}/${name}/stat`, 'utf8'));
      if (s) out.push(s);
    } catch {
      // it exited meanwhile
    }
  }
  return out;
}

const getconf = (name: string, fallback: number): number => {
  try {
    const v = Number(execFileSync('getconf', [name], { encoding: 'utf8' }).trim());
    return v > 0 ? v : fallback;
  } catch {
    return fallback;
  }
};

/** clock ticks a second and the page size, from getconf (100 and 4096 when it cannot say) */
export const machine = (): { hz: number; page: number } => ({ hz: getconf('CLK_TCK', 100), page: getconf('PAGESIZE', 4096) });

/** the sums over `root` and its descendants: cpu ms, rss KiB, processes; null when `root` is not running */
export function treeUsage(procs: ProcStat[], root: number, m: { hz: number; page: number }): { cpuMs: number; rssKb: number; procs: number } | null {
  const kids = new Map<number, ProcStat[]>();
  let top: ProcStat | undefined;
  for (const p of procs) {
    if (p.pid === root) top = p;
    const list = kids.get(p.ppid);
    if (list) list.push(p);
    else kids.set(p.ppid, [p]);
  }
  if (!top) return null;
  let ticks = 0;
  let pages = 0;
  let n = 0;
  const seen = new Set<number>();
  for (const stack = [top]; stack.length; ) {
    const p = stack.pop()!;
    if (seen.has(p.pid)) continue;
    seen.add(p.pid);
    ticks += p.ticks;
    pages += p.rss;
    n++;
    for (const c of kids.get(p.pid) ?? []) stack.push(c);
  }
  return { cpuMs: Math.round((ticks * 1000) / m.hz), rssKb: Math.round((pages * m.page) / 1024), procs: n };
}

/** a job's usage as its executor follows it: the totals and the samples not yet sent */
export class JobUsage {
  cpuMs = 0;
  peakRssKb = 0;
  peakProcs = 0;
  /** [at, cpuMs (cumulative), rssKb, procs] */
  samples: [number, number, number, number][] = [];
  private sent = 0;

  add(at: number, u: { cpuMs: number; rssKb: number; procs: number }): void {
    this.cpuMs = Math.max(this.cpuMs, u.cpuMs);
    this.peakRssKb = Math.max(this.peakRssKb, u.rssKb);
    this.peakProcs = Math.max(this.peakProcs, u.procs);
    this.samples.push([at, this.cpuMs, u.rssKb, u.procs]);
  }

  /** the samples since the last call */
  unsent(): [number, number, number, number][] {
    const out = this.samples.slice(this.sent);
    this.sent = this.samples.length;
    return out;
  }

  toJSON(): { cpuMs: number; peakRssKb: number; peakProcs: number; samples: [number, number, number, number][] } {
    return { cpuMs: this.cpuMs, peakRssKb: this.peakRssKb, peakProcs: this.peakProcs, samples: this.samples };
  }
}

// ------------------------------------------------------------------ the host's CPUs (design §5.4b)

/** each CPU's busy and total jiffies from the text of /proc/stat: busy is user + nice + system + irq + softirq + steal
 * (guest time is inside user already), total adds idle and iowait */
export function parseCpuStat(text: string): Map<number, { busy: number; total: number }> {
  const out = new Map<number, { busy: number; total: number }>();
  for (const line of text.split('\n')) {
    const m = /^cpu(\d+)\s+(.*)$/.exec(line);
    if (!m) continue;
    const [user = 0, nice = 0, system = 0, idle = 0, iowait = 0, irq = 0, softirq = 0, steal = 0] = m[2]!.trim().split(/\s+/).map(Number);
    const busy = user + nice + system + irq + softirq + steal;
    out.set(Number(m[1]), { busy, total: busy + idle + iowait });
  }
  return out;
}

export function readCpuTimes(proc = '/proc'): Map<number, { busy: number; total: number }> {
  try {
    return parseCpuStat(readFileSync(`${proc}/stat`, 'utf8'));
  } catch {
    return new Map();
  }
}

/** the CPUs of a list: `0,16`, `0-3`, `0-3,16-19` */
export function cpuList(spec: string): number[] {
  const out: number[] = [];
  for (const part of spec.split(',').map(s => s.trim()).filter(Boolean)) {
    const [a, b] = part.split('-').map(Number);
    if (b === undefined) out.push(a!);
    else for (let c = a!; c <= b; c++) out.push(c);
  }
  return out;
}

/** a host's busy CPUs between two readings of /proc/stat: over all its CPUs, and over the gate's (the host's `cores`) */
export class HostCpu {
  private prev: Map<number, { busy: number; total: number }> | null = null;
  readonly gate: Set<number>;
  constructor(gateCpus: number[]) {
    this.gate = new Set(gateCpus);
  }

  /** the average number of busy hardware threads since the last call (null the first time, or without /proc/stat) */
  sample(now: Map<number, { busy: number; total: number }>): { busy: number; busyGate: number; gateCpus: number; cpus: number } | null {
    const prev = this.prev;
    this.prev = now;
    if (!prev || !now.size) return null;
    let busy = 0;
    let busyGate = 0;
    for (const [cpu, t] of now) {
      const p = prev.get(cpu);
      if (!p || t.total <= p.total) continue;
      const f = Math.min(1, Math.max(0, (t.busy - p.busy) / (t.total - p.total)));
      busy += f;
      if (this.gate.has(cpu)) busyGate += f;
    }
    const r = (x: number) => Math.round(x * 100) / 100;
    return { busy: r(busy), busyGate: r(busyGate), gateCpus: [...this.gate].filter(c => now.has(c)).length, cpus: now.size };
  }
}

// ------------------------------------------------------------------ what the scheduler charges (CTK-040 design §3)

/** a job's busy hardware threads in each window of `windowMs` ending at each sample (sliding), from its cumulative CPU
 * samples `[at, cpuMs, …]`; a window shorter than 90 % of `windowMs` (the job's first seconds) is left out */
export function windowThreads(samples: readonly (readonly number[])[], windowMs = 10_000): number[] {
  const out: number[] = [];
  let i = 0;
  for (let k = 0; k < samples.length; k++) {
    const at = samples[k]![0]!;
    while (at - samples[i]![0]! > windowMs) i++;
    const span = at - samples[i]![0]!;
    if (span >= 0.9 * windowMs) out.push(Math.max(0, samples[k]![1]! - samples[i]![1]!) / span);
  }
  return out;
}

/** the 90th percentile of a job's windowed threads: its bursts, without the rare spike. Null with fewer than 5 windows
 * (a job of a few seconds says nothing about its bursts) */
export function p90Threads(samples: readonly (readonly number[])[], windowMs = 10_000): number | null {
  const w = windowThreads(samples, windowMs).sort((a, b) => a - b);
  if (w.length < 5) return null;
  return Math.round(w[Math.floor(0.9 * (w.length - 1))]! * 100) / 100;
}

/** /proc/pressure/cpu: the share of the last 10 s in which some runnable task waited for a CPU anywhere on the host (0–1);
 * null without PSI. Recorded beside the gate's own reading (RunWait), which is what pauses the overcommit (CTK-044) */
export function parsePressure(text: string): number | null {
  const m = /^some\s.*\bavg10=([\d.]+)/m.exec(text);
  return m ? Number(m[1]) / 100 : null;
}

/** /proc/schedstat's run-queue wait per CPU: the cumulative nanoseconds tasks spent runnable but waiting on that CPU (the
 * eighth field of each `cpuN` line, sched_info's run_delay; versions 15 to 17 put it there) */
export function parseSchedstat(text: string): Map<number, number> {
  const out = new Map<number, number>();
  for (const line of text.split('\n')) {
    const m = /^cpu(\d+)((?:\s+\d+){8,})/.exec(line);
    if (m) out.set(Number(m[1]), Number(m[2]!.trim().split(/\s+/)[7]));
  }
  return out;
}

/** CPU pressure on the gate's CPUs (CTK-044 design §5.2): between two readings of /proc/schedstat, the mean over the
 * CPUs asked for of min(1, the time tasks waited on that CPU's run queue / the time between the readings). A job's
 * processes queued on CPUs the gate does not use, or the user's work there, do not count, as they do in the host's PSI */
export class RunWait {
  private prev: { at: number; wait: Map<number, number> } | null = null;

  /** the share (0-1) since the last call over `cpus`; null the first time, without schedstat, or for no CPU */
  sample(now: { at: number; wait: Map<number, number> }, cpus: number[]): number | null {
    const prev = this.prev;
    this.prev = now;
    const dtNs = prev ? (now.at - prev.at) * 1e6 : 0;
    if (!prev || dtNs <= 0 || !now.wait.size) return null;
    let sum = 0;
    let n = 0;
    for (const c of cpus) {
      const a = prev.wait.get(c);
      const b = now.wait.get(c);
      if (a === undefined || b === undefined) continue;
      sum += Math.min(1, Math.max(0, b - a) / dtNs);
      n++;
    }
    return n ? Math.round((sum / n) * 1000) / 1000 : null;
  }
}

/** this host's run-queue waits now (an empty map without /proc/schedstat) */
export function readSchedstat(proc = '/proc'): { at: number; wait: Map<number, number> } {
  try {
    return { at: Date.now(), wait: parseSchedstat(readFileSync(`${proc}/schedstat`, 'utf8')) };
  } catch {
    return { at: Date.now(), wait: new Map() };
  }
}

/** /proc/meminfo's MemTotal and MemAvailable, KiB */
export function parseMeminfo(text: string): { totalKb?: number; availKb?: number } {
  const get = (k: string) => {
    const m = new RegExp(`^${k}:\\s+(\\d+)\\s*kB`, 'm').exec(text);
    return m ? Number(m[1]) : undefined;
  };
  const totalKb = get('MemTotal');
  const availKb = get('MemAvailable');
  return { ...(totalKb !== undefined ? { totalKb } : {}), ...(availKb !== undefined ? { availKb } : {}) };
}

/** the host's CPU pressure and memory now (null fields: not available on this host) */
export function readHostSignals(proc = '/proc'): { cpuSome: number | null; memTotalKb?: number; memAvailKb?: number } {
  let cpuSome: number | null = null;
  try {
    cpuSome = parsePressure(readFileSync(`${proc}/pressure/cpu`, 'utf8'));
  } catch {
    /* no PSI */
  }
  let mem: { totalKb?: number; availKb?: number } = {};
  try {
    mem = parseMeminfo(readFileSync(`${proc}/meminfo`, 'utf8'));
  } catch {
    /* not Linux */
  }
  return { cpuSome, ...(mem.totalKb !== undefined ? { memTotalKb: mem.totalKb } : {}), ...(mem.availKb !== undefined ? { memAvailKb: mem.availKb } : {}) };
}

// ------------------------------------------------------------------ the timing lock (CTK-040 design §3.6)

/** the pid holding an flock on the file of inode `ino`, from the text of /proc/locks; null when none holds it. A line
 * is `1: FLOCK  ADVISORY  WRITE 1234 08:02:5678 0 EOF` (pid, then major:minor:inode); a waiter's line has `->` */
export function lockHolder(locks: string, ino: number): number | null {
  for (const line of locks.split('\n')) {
    if (line.includes('->')) continue;
    const f = line.trim().split(/\s+/);
    if (f[1] !== 'FLOCK') continue;
    const id = f[5]?.split(':')[2];
    if (id !== undefined && Number(id) === ino) return Number(f[4]);
  }
  return null;
}

/** who holds the lock file now, read from /proc/locks without touching the lock (timed.sh tries `flock -n` first and
 * would report a wait); null when nobody does, the file does not exist, or there is no /proc */
export function readLockHolder(path: string, proc = '/proc'): number | null {
  try {
    return lockHolder(readFileSync(`${proc}/locks`, 'utf8'), statSync(path).ino);
  } catch {
    return null;
  }
}
