// lock.ts — the per-host queue across agents (README.md, "How a run works"). A host has slots, one per gate run it
// allows at once; an agent takes a free slot or waits for one. A slot is a file locked with flock(2): the lock belongs
// to the open file, which this process keeps open, so it is released when the agent exits however it exits; nothing
// stale is left behind. (`flock -n -x 3` locks our descriptor, passed as its fd 3; the lock stays with our open file
// after flock exits.) The cores a run's jobs get: `Cores`.

import { spawnSync } from 'node:child_process';
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export interface Slot {
  index: number;
  fd: number;
  waitedMs: number;
}

/** try to lock slot `i` in `dir`: its descriptor, or null when another agent holds it */
export function trySlot(dir: string, i: number): number | null {
  mkdirSync(dir, { recursive: true });
  const fd = openSync(join(dir, `slot-${i}.lock`), 'a');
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

/** who holds the slots (what each holder wrote when it took its slot) */
export function holders(dir: string, n: number): string[] {
  const out: string[] = [];
  for (let i = 0; i < n; i++) {
    const f = join(dir, `slot-${i}.holder`);
    if (existsSync(f)) out.push(`slot ${i}: ${readFileSync(f, 'utf8').trim()}`);
  }
  return out;
}

/** take the first free slot, waiting (polling every `pollMs`) while all are held; `info` names this run to waiters */
export async function acquireSlot(dir: string, slots: number, info: string, onWait: (holders: string[]) => void, pollMs = 5000): Promise<Slot> {
  const t0 = Date.now();
  let told = false;
  for (;;) {
    for (let i = 0; i < slots; i++) {
      const fd = trySlot(dir, i);
      if (fd !== null) {
        writeFileSync(join(dir, `slot-${i}.holder`), `${info}\n`);
        return { index: i, fd, waitedMs: Date.now() - t0 };
      }
    }
    if (!told) onWait(holders(dir, slots));
    told = true;
    await new Promise(r => setTimeout(r, pollMs));
  }
}

/**
 * The cores of a run, handed to its jobs: each job gets as many free cores as it is wide, its own until it ends. The
 * scheduler keeps the widths running within the number of cores, so there are always enough. The search starts at an
 * offset by slot (the second of two runs on uu starts at core 6), so two runs sharing a host overlap least.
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

/** pin this process (every thread) and so every child it starts to `cpus`; false when taskset is missing or refuses */
export function pinSelf(cpus: string): boolean {
  const r = spawnSync('taskset', ['-a', '-p', '-c', cpus, String(process.pid)], { stdio: 'ignore' });
  return r.status === 0;
}
