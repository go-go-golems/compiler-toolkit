// reap.ts — what an agent killed outright leaves behind, removed by the next one on its host (README.md, "How a run
// works"). Every agent registers in <root>/gate-agents/<run>.json: its pid, its run directory, its tree (a copy, or
// the worktree itself), and the process group of every child it starts. Its normal end, and its end when the driver
// goes away (its input ends: a dropped connection, a crashed driver), remove its copy and the entry. An agent killed
// outright (SIGKILL, the OOM killer) cannot: its jobs run on in their own process groups and its copy stays. So every
// agent, when it starts, reaps the entries whose agent is gone: it kills the processes of the recorded groups that
// still run inside that run's directories (a process group number alone could have been reused), removes the copy and
// the run's work and tmp directories (its logs and records stay), and the entry.

import { existsSync, mkdirSync, readdirSync, readFileSync, readlinkSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export interface Entry {
  run: string;
  pid: number;
  /** the run directory (logs, records, work, tmp) */
  dir: string;
  /** the tree the jobs run in: a copy (removed with the run) or the worktree (never removed) */
  tree: string;
  copy: boolean;
  /** the jobs' temporary directory (in the run directory, or outside the tree for a run in place) */
  tmp?: string;
  /** the process groups of the children it started */
  groups: number[];
  started: string;
}

const entries = (root: string) => join(root, 'gate-agents');

/** this agent's entry: written now, a group added per child, removed at its end */
export class Registration {
  readonly file: string;
  readonly entry: Entry;
  constructor(root: string, entry: Entry) {
    mkdirSync(entries(root), { recursive: true });
    this.file = join(entries(root), `${entry.run}.json`);
    this.entry = entry;
    this.write();
  }
  add(pgid: number): void {
    this.entry.groups.push(pgid);
    this.write();
  }
  remove(): void {
    rmSync(this.file, { force: true });
  }
  private write(): void {
    writeFileSync(`${this.file}.${process.pid}.tmp`, JSON.stringify(this.entry));
    renameSync(`${this.file}.${process.pid}.tmp`, this.file);
  }
}

/** whether `pid` is a running gate agent (a pid alone could have been reused by another program) */
export function agentAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ESRCH') return false;
  }
  try {
    return readFileSync(`/proc/${pid}/cmdline`, 'utf8').includes('agent.ts');
  } catch {
    return true; // no /proc: trust the signal check
  }
}

/** this user's processes in one of `groups` whose working directory is inside one of `dirs` */
export function strays(groups: number[], dirs: string[]): number[] {
  const out: number[] = [];
  if (!groups.length || !existsSync('/proc')) return out;
  for (const p of readdirSync('/proc')) {
    if (!/^\d+$/.test(p)) continue;
    try {
      const stat = readFileSync(`/proc/${p}/stat`, 'utf8');
      // after "pid (comm) ": state, ppid, pgrp, …
      const pgrp = Number(stat.slice(stat.lastIndexOf(')') + 2).split(' ')[2]);
      if (!groups.includes(pgrp)) continue;
      const cwd = readlinkSync(`/proc/${p}/cwd`);
      if (dirs.some(d => cwd === d || cwd.startsWith(`${d}/`))) out.push(Number(p));
    } catch {
      // gone meanwhile, or not ours
    }
  }
  return out;
}

export interface Reaped {
  /** what was removed, one line per dead agent's run */
  reaped: string[];
  /** runs whose agent still runs: `run (pid)` */
  running: string[];
}

/** reap the runs on this host whose agent is gone (all but `self`) */
export function reap(root: string, self?: string): Reaped {
  const out: Reaped = { reaped: [], running: [] };
  const dir = entries(root);
  if (!existsSync(dir)) return out;
  for (const f of readdirSync(dir)) {
    if (!f.endsWith('.json')) continue;
    let e: Entry;
    try {
      e = JSON.parse(readFileSync(join(dir, f), 'utf8')) as Entry;
    } catch {
      continue; // being written
    }
    if (e.run === self) continue;
    if (agentAlive(e.pid)) {
      out.running.push(`${e.run} (agent ${e.pid})`);
      continue;
    }
    const killed = strays(e.groups, [e.dir, e.tree, ...(e.tmp ? [e.tmp] : [])]);
    for (const p of killed)
      try {
        process.kill(p, 'SIGKILL');
      } catch {
        // gone meanwhile
      }
    const copyLeft = e.copy && existsSync(e.tree);
    if (e.copy) rmSync(e.tree, { recursive: true, force: true });
    rmSync(join(e.dir, 'work'), { recursive: true, force: true });
    rmSync(e.tmp ?? join(e.dir, 'tmp'), { recursive: true, force: true });
    rmSync(join(dir, f), { force: true });
    out.reaped.push(`run ${e.run} (agent ${e.pid} gone): ${killed.length} stray process(es) killed${copyLeft ? ', its copy removed' : ''}`);
  }
  return out;
}
