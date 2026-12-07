// lock.ts — the per-host queue across agents (README.md, "Sharing a host"). A host has slots, one per gate run it
// allows at once, each with a CPU list; an agent takes a free slot or waits for one, and pins itself (and so every
// job it starts) to that slot's CPUs. A slot is a file locked with flock(2): the lock belongs to the open file, which
// this process keeps open, so it is released when the agent exits however it exits; nothing stale is left behind.
// (`flock -n -x 3` locks our descriptor, passed as its fd 3; the lock stays with our open file after flock exits.)

import { spawnSync } from 'node:child_process';
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export interface Slot {
  index: number;
  cpus: string;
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
export async function acquireSlot(dir: string, slots: string[], info: string, onWait: (holders: string[]) => void, pollMs = 5000): Promise<Slot> {
  const t0 = Date.now();
  let told = false;
  for (;;) {
    for (let i = 0; i < slots.length; i++) {
      const fd = trySlot(dir, i);
      if (fd !== null) {
        writeFileSync(join(dir, `slot-${i}.holder`), `${info}\n`);
        return { index: i, cpus: slots[i]!, fd, waitedMs: Date.now() - t0 };
      }
    }
    if (!told) onWait(holders(dir, slots.length));
    told = true;
    await new Promise(r => setTimeout(r, pollMs));
  }
}

/** pin this process (every thread) and so every child it starts to `cpus`; false when taskset is missing or refuses */
export function pinSelf(cpus: string): boolean {
  const r = spawnSync('taskset', ['-a', '-p', '-c', cpus, String(process.pid)], { stdio: 'ignore' });
  return r.status === 0;
}
