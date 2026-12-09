// batches.ts — an elastic job's items in runner processes that grow and shrink with its grant (CTK-041 design §5).
//
// A suite that declares `batch` runs its job's items in batches: one runner process per batch, with GATED_ITEMS naming
// the batch's items, GATED_RESULTS a results file of its own and `{work}` a directory of its own. As many batches run
// at once as the job's allowance says: the file DIR/workers, which the executor rewrites when the scheduler changes the
// job's grant, read here every tick. Each complete line a batch writes is copied to the job's results file (the one the
// executor follows), so a stopped job keeps what it finished, as with one runner process.
//
// However many the allowance says, no more batches run at once than the CPUs the job was given (`most`, its taskset
// list): a shared host pins a job to the cores it held at its start, and a grant that grew later would pile runner
// processes onto them (CTK-JS-010).
//
// When the allowance falls below the batches running, no new batch starts until it is met again: the batches running
// finish (the wind-down). A grant exceeded for `graceMs` stops the youngest batch; its items without a line go back to
// the front of the queue and run again in a later batch. A batch that fails on its own (exit not 0, a signal) leaves
// its unreported items unreported, as one runner process would: the job's end says they did not report.

import { appendFileSync, closeSync, existsSync, mkdirSync, openSync, readFileSync, readSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { spawnGroup } from './proc.ts';
import type { Exit, Group } from './proc.ts';

export interface BatchOptions {
  items: string[];
  /** the most items in one batch */
  batch: number;
  /** the grant at start, used while the allowance file is missing or unreadable */
  workers: number;
  /** the allowance file (DIR/workers): one integer, the batches that may run at once */
  allowance: string;
  /** the most batches at once whatever the allowance: the CPUs the job may run on */
  most?: number;
  /** the runner's command for a batch, given the batch's work directory */
  argv: (work: string) => string[];
  /** what wraps a batch's command (taskset, strace): the same for every batch */
  wrap?: (argv: string[]) => string[];
  cwd: string;
  env: NodeJS.ProcessEnv;
  /** where batches keep their items, results and logs */
  dir: string;
  /** the batches' work directories go under it */
  work: string;
  /** the job's results file: every batch's complete lines are copied here */
  results: string;
  /** the job's log: a batch's log is appended to it when the batch ends */
  log: string;
  /** when the job's time is up (ms since the epoch): every batch is stopped */
  deadline: number;
  /** the job was asked to stop: no batch starts, and none is requeued */
  stopped: () => boolean;
  /** a line for the job's log */
  say: (m: string) => void;
  /** how long the batches may exceed the allowance before the youngest is stopped (default 60 s) */
  graceMs?: number;
  /** how often the allowance and the batches' results are read (default 500 ms) */
  tickMs?: number;
}

export interface BatchesEnd extends Exit {
  /** runner processes started */
  batches: number;
  /** the most that ran at once */
  most: number;
  /** items put back in the queue by a batch stopped for the allowance */
  requeued: number;
}

interface Batch {
  k: number;
  items: string[];
  reported: Set<string>;
  results: string;
  log: string;
  work: string;
  offset: number;
  partial: string;
  started: number;
  g: Group;
  /** stopped by this harness for the allowance: its unreported items run again */
  shrunk: boolean;
  ended: boolean;
  done: Promise<void>;
}

/** the allowance file's number, or `fallback` while it is missing or not a positive integer */
export function readAllowance(path: string, fallback: number): number {
  try {
    const n = Number(readFileSync(path, 'utf8').trim());
    return Number.isInteger(n) && n >= 1 ? n : fallback;
  } catch {
    return fallback;
  }
}

/** how many CPUs a CPU list names (`0,16,1,17`, `0-3,8`) */
export function cpuCount(list: string): number {
  let n = 0;
  for (const part of list.split(',')) {
    const [a, b] = part.split('-').map(Number);
    if (part.trim() === '' || !Number.isInteger(a)) continue;
    n += b !== undefined && Number.isInteger(b) && b >= a! ? b - a! + 1 : 1;
  }
  return n;
}

/** the allowance file, rewritten whole (a reader sees the old number or the new one) */
export function writeAllowance(path: string, workers: number): void {
  writeFileSync(`${path}.tmp`, `${workers}\n`);
  renameSync(`${path}.tmp`, path);
}

export async function runBatches(o: BatchOptions): Promise<BatchesEnd> {
  const t0 = Date.now();
  const grace = o.graceMs ?? 60_000;
  const tick = o.tickMs ?? 500;
  const queue = [...o.items];
  const running = new Map<number, Batch>();
  mkdirSync(o.dir, { recursive: true });
  let seq = 0;
  let most = 0;
  let requeued = 0;
  let over: number | null = null;
  let timedOut = false;
  let failed: { code: number | null; signal: string | null; error?: string } | null = null;

  /** the batch's complete new lines, copied to the job's results */
  const forward = (b: Batch): void => {
    if (!existsSync(b.results)) return;
    const size = statSync(b.results).size;
    if (size <= b.offset) return;
    const fd = openSync(b.results, 'r');
    const buf = Buffer.alloc(size - b.offset);
    readSync(fd, buf, 0, buf.length, b.offset);
    closeSync(fd);
    b.offset = size;
    const text = b.partial + buf.toString('utf8');
    const cut = text.lastIndexOf('\n');
    b.partial = cut < 0 ? text : text.slice(cut + 1);
    if (cut < 0) return;
    const lines = text.slice(0, cut + 1);
    appendFileSync(o.results, lines);
    for (const line of lines.split('\n'))
      if (line.trim())
        try {
          const it = (JSON.parse(line) as { item?: unknown }).item;
          if (typeof it === 'string') b.reported.add(it);
        } catch {
          // not a record: the job's reader reports it
        }
  };

  const start = (n: number): void => {
    const k = ++seq;
    const items = queue.splice(0, n);
    const base = join(o.dir, `b${k}`);
    const work = join(o.work, `b${k}`);
    mkdirSync(work, { recursive: true });
    writeFileSync(`${base}.items`, `${items.join('\n')}\n`);
    writeFileSync(`${base}.jsonl`, '');
    const argv = o.argv(work);
    const g = spawnGroup(o.wrap ? o.wrap(argv) : argv, {
      cwd: o.cwd,
      env: { ...o.env, GATED_ITEMS: `${base}.items`, GATED_RESULTS: `${base}.jsonl` },
      log: `${base}.log`,
      timeoutMs: Math.max(1000, o.deadline - Date.now()),
    });
    const b: Batch = { k, items, reported: new Set(), results: `${base}.jsonl`, log: `${base}.log`, work, offset: 0, partial: '', started: Date.now(), g, shrunk: false, ended: false, done: Promise.resolve() };
    b.done = g.done.then(e => {
      forward(b);
      b.ended = true;
      running.delete(k);
      const missing = b.items.filter(it => !b.reported.has(it));
      const how = e.error ?? (e.timedOut ? 'timed out' : e.signal ? `killed by ${e.signal}` : `exit ${e.code}`);
      appendFileSync(o.log, existsSync(b.log) ? readFileSync(b.log) : '');
      rmSync(b.work, { recursive: true, force: true });
      if (b.shrunk && !o.stopped()) {
        queue.unshift(...missing);
        requeued += missing.length;
        o.say(`batch ${k}: stopped for the allowance after ${b.reported.size} of ${b.items.length} items; ${missing.length} back in the queue`);
        return;
      }
      if (e.timedOut) timedOut = true;
      if ((e.code !== 0 || e.signal || e.error) && !o.stopped() && !failed) failed = { code: e.code, signal: e.signal, ...(e.error ? { error: e.error } : {}) };
      o.say(`batch ${k}: ${b.reported.size} of ${b.items.length} items reported, ${how}, ${((Date.now() - b.started) / 1000).toFixed(1)} s`);
    });
    running.set(k, b);
    most = Math.max(most, [...running.values()].filter(x => !x.shrunk).length);
  };

  for (;;) {
    const stopping = o.stopped() || Date.now() >= o.deadline;
    if (stopping) {
      if (Date.now() >= o.deadline && !o.stopped()) timedOut = true;
      for (const b of running.values()) b.g.stop(2000);
      await Promise.all([...running.values()].map(b => b.done));
      break;
    }
    const allowed = Math.min(readAllowance(o.allowance, o.workers), o.most ?? Infinity);
    const active = [...running.values()].filter(b => !b.shrunk);
    if (active.length < allowed && queue.length) {
      // the batches started together are the same size: at most `batch`, smaller near the end so the last ones finish
      // together
      const n = Math.min(o.batch, Math.max(1, Math.ceil(queue.length / allowed)));
      for (let free = allowed - active.length; free > 0 && queue.length; free--) start(n);
      over = null;
    } else if (active.length > allowed) {
      over ??= Date.now();
      if (Date.now() - over >= grace) {
        // the youngest has done the least: it goes, and its unreported items run again
        const y = active.sort((a, b) => b.started - a.started)[0]!;
        y.shrunk = true;
        y.g.stop(2000);
        over = Date.now();
      }
    } else over = null;
    for (const b of running.values()) forward(b);
    if (!running.size && !queue.length) break;
    await Promise.race([new Promise(r => setTimeout(r, tick)), ...[...running.values()].map(b => b.done)]);
  }
  const ms = Date.now() - t0;
  const f = failed as { code: number | null; signal: string | null; error?: string } | null;
  return { code: f ? f.code : timedOut ? null : 0, signal: f?.signal ?? null, timedOut, ms, ...(f?.error ? { error: f.error } : {}), batches: seq, most, requeued };
}
