// items.ts — the job contract of the gate's runners (tools/gate/README.md, "Items"), for every runner behind a suite:
// apps/wasm's spec runner, apps/c's corpora, wasi-libc's tests and real-world harness, tools/bench check.
//
//   GATED_ITEMS     a file with one item name per line: run these only (unset: every item, as before)
//   GATED_RESULTS   a file to append one JSON line to per finished item (`ctk-records/2`, below)
//   --list-items    the runner prints its items, one per line, and runs nothing
//
// The gate (and gated) take results from that file, never from a runner's output, so a job stopped midway keeps what
// it finished. Only a runner's command line reads the two variables (`Items.fromEnv`): its library functions take an
// `Items` (or nothing), so that a package test calling them inside a gated job writes nothing.
//
// A line: {"schema":"ctk-records/2","item":"v1/address","key":"v1","outcome":"pass","ms":412,"passed":95,...}
//   item      the runner's name for it, as --list-items prints it
//   key       the record key it counts toward (a suite's expectation key: `v1`, `native`, `zlib/ref`, `ours`)
//   outcome   pass, fail, timeout, error, not-run, or skip (the item does not apply here: counted as skipped)
//   ms        its time
//   passed, failed, skipped   counts, when the item has more than one (a spec script's assertions); else the outcome's
//   error     on failure, its first lines

import { appendFileSync, readFileSync } from 'node:fs';

export const ITEM_SCHEMA = 'ctk-records/2';
export const OUTCOMES = ['pass', 'fail', 'timeout', 'error', 'not-run', 'skip'] as const;
export type Outcome = (typeof OUTCOMES)[number];

export interface ItemResult {
  item: string;
  key: string;
  outcome: Outcome;
  ms: number;
  passed?: number;
  failed?: number;
  skipped?: number;
  error?: string;
}

/** at most `lines` lines and 2,000 characters of a message: what an item line keeps of an error */
export function firstLines(text: string, lines = 10): string {
  const s = text.split('\n').slice(0, lines).join('\n');
  return s.length > 2000 ? `${s.slice(0, 2000)}…` : s;
}

/** the items a job asked for, and where its results go */
export class Items {
  declare readonly wanted: ReadonlySet<string> | null;
  declare readonly results: string | null;
  readonly #seen = new Set<string>();

  constructor(wanted: Iterable<string> | null = null, results: string | null = null) {
    this.wanted = wanted ? new Set(wanted) : null;
    this.results = results;
  }

  /** GATED_ITEMS and GATED_RESULTS (a runner's command line only) */
  static fromEnv(env: NodeJS.ProcessEnv = process.env): Items {
    const f = env['GATED_ITEMS'];
    const wanted = f ? readFileSync(f, 'utf8').split('\n').map(l => l.trim()).filter(Boolean) : null;
    return new Items(wanted, env['GATED_RESULTS'] || null);
  }

  /** whether the job runs this item */
  wants(item: string): boolean {
    return !this.wanted || this.wanted.has(item);
  }

  /** whether the job runs any item that starts with `prefix` (a program several items share) */
  wantsAny(prefix: string): boolean {
    if (!this.wanted) return true;
    for (const w of this.wanted) if (w.startsWith(prefix)) return true;
    return false;
  }

  /** one item's result, appended to GATED_RESULTS (unless the job did not ask for it) */
  record(r: ItemResult): void {
    if (!this.wants(r.item) || this.#seen.has(r.item)) return;
    this.#seen.add(r.item);
    if (!this.results) return;
    const line = { schema: ITEM_SCHEMA, ...r, ms: Math.round(r.ms), ...(r.error !== undefined ? { error: firstLines(r.error) } : {}) };
    appendFileSync(this.results, `${JSON.stringify(line)}\n`);
  }

  /** the items asked for that the runner does not have: an `error` line each, so they fail instead of waiting */
  unknown(known: Iterable<string>, key: (item: string) => string): void {
    if (!this.wanted) return;
    const k = new Set(known);
    for (const w of this.wanted) if (!k.has(w)) this.record({ item: w, key: key(w), outcome: 'error', ms: 0, error: `${w}: not an item of this runner (--list-items lists them)` });
  }
}

/** --list-items: print the items, one per line */
export function printItems(items: Iterable<string>): void {
  process.stdout.write([...items].map(i => `${i}\n`).join(''));
}
