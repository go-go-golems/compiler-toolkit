// proc.ts — child processes the gate can always stop: each in a process group of its own (spawned detached: it leads
// a new session), stdout and stderr into its log, killed by group (SIGTERM, then SIGKILL) on a timeout, when the gate
// stops, and after it exits (whatever it left running goes with it). Exit statuses are always returned, never
// lost in a pipe.

import { spawn } from 'node:child_process';
import { closeSync, openSync, readSync, statSync } from 'node:fs';

export interface Exit {
  code: number | null;
  signal: string | null;
  timedOut: boolean;
  ms: number;
  /** the process could not start (ENOENT …) */
  error?: string;
}

export interface Group {
  pid: number | undefined;
  done: Promise<Exit>;
  /** SIGTERM to the group, SIGKILL after `graceMs` */
  stop(graceMs?: number): void;
}

const live = new Set<Group>();
let spawned: ((pgid: number) => void) | null = null;

/** call `fn` with the process group of every child started from now on (the agent records them for a reaper) */
export function onSpawn(fn: (pgid: number) => void): void {
  spawned = fn;
}

/** stop every group still running (on SIGINT, SIGTERM, or when the driver is gone): SIGTERM, SIGKILL after 2 s */
export function stopAll(): void {
  for (const g of live) g.stop(2000);
}

/** SIGKILL every group still running, now (the process is exiting: no timer will fire) */
export function killAll(): void {
  for (const g of live) killGroup(g.pid, 'SIGKILL');
}

function killGroup(pid: number | undefined, sig: NodeJS.Signals): void {
  if (!pid) return;
  try {
    process.kill(-pid, sig);
  } catch {
    // ESRCH: the group is gone
  }
}

/** run argv in `cwd` with `env`, output appended to `log` (or ignored), killed after `timeoutMs` */
export function spawnGroup(argv: string[], o: { cwd: string; env: NodeJS.ProcessEnv; log?: string; timeoutMs?: number; stdin?: 'ignore' | 'inherit' }): Group {
  const t0 = Date.now();
  const fd = o.log ? openSync(o.log, 'a') : 'ignore';
  let timedOut = false;
  let timer: NodeJS.Timeout | undefined;
  let killTimer: NodeJS.Timeout | undefined;
  const child = spawn(argv[0]!, argv.slice(1), { cwd: o.cwd, env: o.env, detached: true, stdio: [o.stdin ?? 'ignore', fd, fd] });
  if (typeof fd === 'number') closeSync(fd);
  if (child.pid) spawned?.(child.pid);
  const g: Group = {
    pid: child.pid,
    done: new Promise<Exit>(res => {
      let settled = false;
      const finish = (e: Exit) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        clearTimeout(killTimer);
        live.delete(g);
        // whatever the leader left behind in its group goes too
        killGroup(child.pid, 'SIGKILL');
        res(e);
      };
      child.on('error', err => finish({ code: null, signal: null, timedOut: false, ms: Date.now() - t0, error: `${argv[0]}: ${err.message}` }));
      child.on('exit', (code, signal) => finish({ code, signal, timedOut, ms: Date.now() - t0 }));
    }),
    stop(graceMs = 10000) {
      killGroup(child.pid, 'SIGTERM');
      killTimer ??= setTimeout(() => killGroup(child.pid, 'SIGKILL'), graceMs);
    },
  };
  live.add(g);
  if (o.timeoutMs)
    timer = setTimeout(() => {
      timedOut = true;
      g.stop();
    }, o.timeoutMs);
  return g;
}

/** the last `n` lines of a file (at most its last 64 KiB) */
export function tailOf(file: string, n = 20): string[] {
  try {
    const size = statSync(file).size;
    const len = Math.min(size, 65536);
    const buf = Buffer.alloc(len);
    const fd = openSync(file, 'r');
    try {
      readSync(fd, buf, 0, len, size - len);
    } finally {
      closeSync(fd);
    }
    return buf
      .toString('utf8')
      .split('\n')
      .filter(l => l.trim())
      .slice(-n);
  } catch {
    return [];
  }
}
