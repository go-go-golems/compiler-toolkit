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
import { readdirSync, readFileSync } from 'node:fs';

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
