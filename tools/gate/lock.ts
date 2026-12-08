// lock.ts — file locks and cores. A lock is a file locked with flock(2): the lock belongs to the open file, which this
// process keeps open, so it is released when the process exits however it exits; nothing stale is left behind.
// (`flock -n -x 3` locks our descriptor, passed as its fd 3; the lock stays with our open file after flock exits.) The
// first job of a tree takes one while it provisions node_modules (job.ts), and the server one so that only one runs
// (src/server.ts). The cores a host's jobs get: `Cores` (src/remote.ts).

import { spawnSync } from 'node:child_process';
import { closeSync, openSync } from 'node:fs';

/** lock `file` (flock, exclusive) now: its descriptor, or null when another process holds it. Close the descriptor to
 * release it, or exit: the lock goes with the process however it ends */
export function tryLockFile(file: string): number | null {
  const fd = openSync(file, 'a');
  const r = spawnSync('flock', ['-n', '-x', '3'], { stdio: ['ignore', 'ignore', 'pipe', fd] });
  if (r.error) {
    closeSync(fd);
    throw new Error(`flock: ${r.error.message}`);
  }
  if (r.status === 0) return fd;
  closeSync(fd);
  if (r.status !== 1) throw new Error(`flock exited ${r.status}: ${r.stderr.toString().trim()}`);
  return null;
}

/** lock `file`, waiting while another process holds it */
export async function lockFile(file: string, pollMs = 500): Promise<number> {
  for (;;) {
    const fd = tryLockFile(file);
    if (fd !== null) return fd;
    await new Promise(res => setTimeout(res, pollMs));
  }
}

/**
 * The cores of a host, handed to its jobs: each job gets as many free cores as it is wide, its own until it ends. The
 * scheduler keeps the widths running within the number of cores, so there are always enough. The search may start at
 * an offset, so that two users of one host overlap least.
 */
export class Cores {
  readonly cores: string[];
  private readonly offset: number;
  private readonly load: number[];
  constructor(cores: string[], offset = 0) {
    this.cores = cores;
    this.offset = offset;
    this.load = cores.map(() => 0);
  }
  /** the CPU list of `n` cores, the least loaded first (free ones while the budget holds), counted until `release` */
  take(n: number): { cpus: string; ids: number[] } {
    const k = this.cores.length;
    const order = Array.from({ length: k }, (_, i) => (this.offset + i) % k);
    const ids = order
      .map((c, rank) => ({ c, rank }))
      .sort((x, y) => this.load[x.c]! - this.load[y.c]! || x.rank - y.rank)
      .slice(0, Math.max(1, Math.min(n, k)))
      .map(x => x.c)
      .sort((x, y) => x - y);
    for (const c of ids) this.load[c]!++;
    return { cpus: ids.map(c => this.cores[c]).join(','), ids };
  }
  release(ids: number[]): void {
    for (const c of ids) this.load[c] = Math.max(0, this.load[c]! - 1);
  }
  /** every core's CPUs, as one list */
  get all(): string {
    return this.cores.join(',');
  }
}
