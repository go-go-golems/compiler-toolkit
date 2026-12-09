// runner.ts — what a runner of benchmark rounds needs besides its workloads: the timing context of tools/uu/timed.sh (the
// timed CPU's clock before each round, how busy the other reserved CPUs were during it), the commit a run measures, a
// log, and where a run's files go. bench.ts uses it, and so does tools/bench-js (the JS workloads, CTK-JS-008).

import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { hostname } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Results, Round } from './results.ts';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

export const log = (s: string): void => void process.stderr.write(`${s}\n`);

/** CTK_COMMIT, else the repository's HEAD, with `+` when apps, packages or tools have changes */
export function commit(): string | null {
  if (process.env['CTK_COMMIT']) return process.env['CTK_COMMIT'];
  try {
    const head = execFileSync('git', ['-C', REPO, 'rev-parse', '--short', 'HEAD'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    const dirty = execFileSync('git', ['-C', REPO, 'status', '--porcelain', '--', 'apps', 'packages', 'tools'], { encoding: 'utf8' }).trim();
    return head + (dirty ? '+' : '');
  } catch {
    return null;
  }
}

// ------------------------------------------------------------------ the timing context (tools/uu/timed.sh)

/** whether this process runs under tools/uu/timed.sh */
export const timed = !!process.env['CTK_UU_TIMING'];
const reserved = (process.env['CTK_UU_RESERVED'] ?? '').split(/\s+/).filter(c => c && c !== process.env['CTK_UU_CPU']);

/** Results' `timing`: whether the run is a timed one, and on which CPU */
export const timing = (): Results['timing'] => ({ timed, cpu: timed ? Number(process.env['CTK_UU_CPU'] ?? NaN) : null });

/** busy and total jiffies of the other reserved CPUs */
function jiffies(): Map<string, [number, number]> {
  const m = new Map<string, [number, number]>();
  for (const line of readFileSync('/proc/stat', 'utf8').split('\n')) {
    const f = line.split(/\s+/);
    const cpu = f[0]!.replace(/^cpu/, '');
    if (!reserved.includes(cpu)) continue;
    const x = f.slice(1).map(Number);
    const busy = x[0]! + x[1]! + x[2]! + x[5]! + x[6]! + x[7]!;
    m.set(cpu, [busy, busy + x[3]! + x[4]!]);
  }
  return m;
}

function clockMHz(): number | null {
  const calib = process.env['CTK_UU_CALIB'];
  if (!timed || !calib) return null;
  try {
    return Number(execFileSync(calib, { encoding: 'utf8' }).trim());
  } catch {
    return null;
  }
}

/** Start round `r` of `of`: logs it with the clock, and returns what ends it: its Round (start, duration, clock, and
 * the other reserved CPUs' interference when the run is a timed one). */
export function startRound(r: number, of: number): () => Round {
  const t0 = Date.now();
  const clock_mhz = clockMHz();
  const j0 = jiffies();
  log(`== round ${r} of ${of}${clock_mhz ? ` (cpu at ${clock_mhz} MHz)` : ''}`);
  return () => {
    const j1 = jiffies();
    const interference = timed
      ? Object.fromEntries([...j1].map(([c, [b1, t1]]) => { const [b0, t0j] = j0.get(c) ?? [b1, t1]; return [`cpu${c}`, t1 > t0j ? Math.round((1000 * (b1 - b0)) / (t1 - t0j)) / 10 : 0]; }))
      : null;
    return { round: r, started: new Date(t0).toISOString(), seconds: Math.round((Date.now() - t0) / 100) / 10, clock_mhz, interference };
  };
}

// ------------------------------------------------------------------ a run's files

/** where a run's results go: `out`, else `<work>/results/<date>-<host>[-label].json` */
export const resultsFile = (r: Results, work: string, out: string | null, label: string): string =>
  out ?? join(work, 'results', `${r.started.slice(0, 10)}-${hostname()}${label ? `-${label.replace(/[^\w.+-]+/g, '-')}` : ''}.json`);

/** FILE.json and its renderings beside it: `files` maps a suffix (`.md`, `.csv`) to its text; an empty text is not written */
export function writeResults(json: string, r: Results, files: Record<string, string>): void {
  mkdirSync(dirname(json), { recursive: true });
  writeFileSync(json, `${JSON.stringify(r, null, 1)}\n`);
  const written = Object.entries(files).filter(([, text]) => text);
  for (const [suffix, text] of written) writeFileSync(json.replace(/\.json$/, suffix), text);
  log(`wrote ${json}${written.length ? ` (and ${written.map(([s]) => s).join(', ')})` : ''}`);
}
