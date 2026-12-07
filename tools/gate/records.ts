// records.ts — what runners write and what the gate keeps (README.md, "Records").
//
// A runner (the spec runner, the corpus runners, tools/bench check, the real-world harness, npm test through
// reporter.ts) writes its results as records, one per measured thing, into the file the gate names: a JSON document
// of schema `ctk-records/1`, or several such documents one per line (the reporter appends one per `node --test`).
// The gate never reads a count out of a log: a runner that dies before writing leaves no records, and a missing
// record fails.

/** the runners' record schema */
export const RUNNER_SCHEMA = 'ctk-records/1';

/** one measured thing, as a runner reports it: its key is the runner's own (`v1`, `interp`, `checks-on`) */
export interface RunnerRecord {
  key: string;
  passed: number;
  failed: number;
  /** reported, never counted as passes */
  skipped: number;
  /** runner-specific: failing scripts, outcomes by kind, per-file counts … */
  detail?: Record<string, unknown>;
}

export interface RunnerRecords {
  schema: typeof RUNNER_SCHEMA;
  /** which runner wrote them (for messages) */
  runner: string;
  records: RunnerRecord[];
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

/** the records of one document; throws, naming `source`, when it is not one */
function fromDocument(doc: unknown, source: string): RunnerRecord[] {
  const d = doc as Partial<RunnerRecords> | null;
  if (!d || typeof d !== 'object' || d.schema !== RUNNER_SCHEMA) throw new Error(`${source}: not a ${RUNNER_SCHEMA} document`);
  if (!Array.isArray(d.records)) throw new Error(`${source}: no records array`);
  return d.records.map((r, i) => {
    const x = r as Partial<RunnerRecord> | null;
    if (!x || typeof x.key !== 'string' || !x.key) throw new Error(`${source}: record ${i} has no key`);
    for (const f of ['passed', 'failed', 'skipped'] as const)
      if (!isCount(x[f])) throw new Error(`${source}: record ${x.key}: ${f} is not a count (${JSON.stringify(x[f])})`);
    return { key: x.key, passed: x.passed!, failed: x.failed!, skipped: x.skipped!, ...(x.detail ? { detail: x.detail } : {}) };
  });
}

/** the records in a runner's file: one JSON document, or one per line; throws on anything else */
export function parseRunnerRecords(text: string, source: string): RunnerRecord[] {
  const t = text.trim();
  if (!t) throw new Error(`${source}: empty`);
  try {
    return fromDocument(JSON.parse(t), source);
  } catch (e) {
    const lines = t.split('\n').filter(l => l.trim());
    if (lines.length < 2) throw e;
  }
  return t
    .split('\n')
    .filter(l => l.trim())
    .flatMap((l, i) => {
      let doc: unknown;
      try {
        doc = JSON.parse(l);
      } catch {
        throw new Error(`${source}: line ${i + 1} is not JSON`);
      }
      return fromDocument(doc, `${source}:${i + 1}`);
    });
}
