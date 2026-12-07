// records.ts — what runners write and what the gate keeps (README.md, "Records" and "Items").
//
// A runner (the spec runner, the corpus runners, wasi-libc's tests, tools/bench check, the real-world harness, npm test
// through reporter.ts) appends one line per finished item to the file the gate names in GATED_RESULTS: schema
// `ctk-records/2` (apps/wasm/src/items.ts writes them). Each line names the record key the item counts toward; the gate
// sums the lines per key into the records its expectations are about (`v1` 18830 passed …). The gate never reads a
// count out of a log: a runner that dies before writing leaves no lines, and a missing record fails.

/** the runners' item-line schema */
export const ITEM_SCHEMA = 'ctk-records/2';
export const OUTCOMES = ['pass', 'fail', 'timeout', 'error', 'not-run', 'skip'] as const;
export type Outcome = (typeof OUTCOMES)[number];

/** one finished item, as a runner reports it */
export interface ItemRecord {
  item: string;
  /** the runner's record key it counts toward (`v1`, `native`, `zlib/ref`, `checks-on`) */
  key: string;
  outcome: Outcome;
  ms: number;
  /** counts, when the item has several (a spec script's assertions); else its outcome's (itemCounts) */
  passed?: number;
  failed?: number;
  skipped?: number;
  /** its error's first lines, on failure */
  error?: string;
}

/** the items of one key summed: what the expectations are about */
export interface RunnerRecord {
  key: string;
  passed: number;
  failed: number;
  /** reported, never counted as passes */
  skipped: number;
  /** the items (their number, and those that did not pass, with their errors' first lines) */
  detail?: Record<string, unknown>;
}

/** a record as the gate keeps it: the runner's, with the suite, the host and how its job ended */
export interface GateRecord {
  /** the full key: the suite's prefix (its name) and the runner's key, e.g. `spec/native/v1` */
  key: string;
  /** the runner's own key, e.g. `v1` */
  runnerKey: string;
  suite: string;
  host: string;
  passed: number;
  failed: number;
  skipped: number;
  /** the job's exit status (null: killed by a signal, or never started) */
  exit: number | null;
  /** the job's wall time */
  ms: number;
  /** the job's log on its host */
  log: string;
  detail?: Record<string, unknown>;
}

const isCount = (x: unknown): x is number => typeof x === 'number' && Number.isInteger(x) && x >= 0;

/** an item's counts: its own, else its outcome's (not-run counts nothing) */
export function itemCounts(r: ItemRecord): { passed: number; failed: number; skipped: number } {
  if (r.passed !== undefined || r.failed !== undefined || r.skipped !== undefined) return { passed: r.passed ?? 0, failed: r.failed ?? 0, skipped: r.skipped ?? 0 };
  return { passed: r.outcome === 'pass' ? 1 : 0, failed: r.outcome === 'fail' || r.outcome === 'timeout' || r.outcome === 'error' ? 1 : 0, skipped: r.outcome === 'skip' ? 1 : 0 };
}

/** the item lines of a results file; throws, naming `source` and the line, on anything else. A last line without its
 * newline is a write the job's end cut short: left out. */
export function parseItems(text: string, source: string): ItemRecord[] {
  const lines = text.split('\n');
  lines.pop(); // the empty string after the last newline, or an unfinished last line
  const seen = new Set<string>();
  const out: ItemRecord[] = [];
  lines.forEach((l, i) => {
    if (!l.trim()) return;
    const at = `${source}:${i + 1}`;
    let x: Partial<ItemRecord> & { schema?: unknown };
    try {
      x = JSON.parse(l) as typeof x;
    } catch {
      throw new Error(`${at}: not JSON`);
    }
    if (!x || typeof x !== 'object' || x.schema !== ITEM_SCHEMA) throw new Error(`${at}: not a ${ITEM_SCHEMA} line`);
    if (typeof x.item !== 'string' || !x.item) throw new Error(`${at}: no item`);
    if (typeof x.key !== 'string' || !x.key) throw new Error(`${at}: item ${x.item} has no key`);
    if (!(OUTCOMES as readonly unknown[]).includes(x.outcome)) throw new Error(`${at}: item ${x.item}: outcome ${JSON.stringify(x.outcome)} is not one of ${OUTCOMES.join(', ')}`);
    if (typeof x.ms !== 'number' || !(x.ms >= 0)) throw new Error(`${at}: item ${x.item}: ms is not a duration (${JSON.stringify(x.ms)})`);
    for (const f of ['passed', 'failed', 'skipped'] as const)
      if (x[f] !== undefined && !isCount(x[f])) throw new Error(`${at}: item ${x.item}: ${f} is not a count (${JSON.stringify(x[f])})`);
    if (seen.has(x.item)) throw new Error(`${at}: item ${x.item} is reported twice`);
    seen.add(x.item);
    out.push({
      item: x.item,
      key: x.key,
      outcome: x.outcome!,
      ms: x.ms,
      ...(x.passed !== undefined ? { passed: x.passed } : {}),
      ...(x.failed !== undefined ? { failed: x.failed } : {}),
      ...(x.skipped !== undefined ? { skipped: x.skipped } : {}),
      ...(typeof x.error === 'string' ? { error: x.error } : {}),
    });
  });
  return out;
}

/** the items summed per key, in the order the keys first appear; the detail lists the items that did not pass */
export function sumItems(items: ItemRecord[]): RunnerRecord[] {
  const out = new Map<string, RunnerRecord & { detail: { items: number; failing: string[]; notRun: string[] } }>();
  for (const r of items) {
    let rec = out.get(r.key);
    if (!rec) out.set(r.key, (rec = { key: r.key, passed: 0, failed: 0, skipped: 0, detail: { items: 0, failing: [], notRun: [] } }));
    const c = itemCounts(r);
    rec.passed += c.passed;
    rec.failed += c.failed;
    rec.skipped += c.skipped;
    rec.detail.items++;
    if (r.outcome === 'not-run') rec.detail.notRun.push(r.item);
    else if (r.outcome !== 'pass' && r.outcome !== 'skip') rec.detail.failing.push(`${r.item}: ${r.outcome}${r.error ? `: ${r.error.split('\n')[0]}` : ''}`);
  }
  return [...out.values()];
}
