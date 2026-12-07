// verdict.ts — a job's records against its suite's expectations (README.md, "Verdicts"):
//   - a job that exits non-zero, is killed, times out or could not start fails;
//   - a job that wrote no records fails (it crashed, or its data was missing), whatever its exit status;
//   - an expected key with no record fails;
//   - a key that passed fewer than its expectation fails;
//   - a key with a failure fails, unless the suite says why its failures are allowed (a corpus);
//   - skips are reported with the counts, never counted as passes.

import type { GateRecord, RunnerRecord } from './records.ts';
import type { Arch, Expectation, JobResult, Suite, Verdict } from './types.ts';

/** the minimum of an expectation on an architecture (null: none for it) */
export function minimum(e: Expectation, arch: Arch): number | null {
  return typeof e.min === 'number' ? e.min : (e.min[arch] ?? null);
}

/** records with the same key summed (a workspace whose script runs `node --test` twice in one checks mode) */
export function mergeRecords(records: RunnerRecord[]): RunnerRecord[] {
  const out = new Map<string, RunnerRecord>();
  for (const r of records) {
    const p = out.get(r.key);
    if (!p) out.set(r.key, { ...r });
    else out.set(r.key, { ...p, passed: p.passed + r.passed, failed: p.failed + r.failed, skipped: p.skipped + r.skipped });
  }
  return [...out.values()];
}

const describeEnd = (j: JobResult): string | null => {
  if (j.timedOut) return `timed out after ${Math.round(j.ms / 1000)} s (its process group was killed)`;
  if (j.signal) return `killed by ${j.signal}`;
  if (j.exit === null) return j.error ?? 'did not run';
  if (j.exit !== 0) return `exited ${j.exit}`;
  return null;
};

const tail = (j: JobResult): string => (j.tail?.length ? `\n    ${j.tail.slice(-8).join('\n    ')}` : '');

/** the records and verdicts of one job of `suite` on a host of `arch` */
export function judge(suite: Suite, host: string, arch: Arch, j: JobResult): { records: GateRecord[]; verdicts: Verdict[] } {
  const prefix = suite.prefix ?? suite.name;
  const verdicts: Verdict[] = [];
  const v = (key: string, ok: boolean, message: string) => verdicts.push({ suite: suite.name, host, key, ok, message });
  let raw = j.records;
  if (suite.report === 'exit') raw = j.exit === 0 ? [{ key: 'ok', passed: 1, failed: 0, skipped: 0 }] : j.exit === null && !j.timedOut && !j.signal ? null : [{ key: 'ok', passed: 0, failed: 1, skipped: 0 }];
  const end = describeEnd(j);
  const expected = Object.entries(suite.expect)
    .filter(([, e]) => minimum(e, arch) !== null)
    .map(([k]) => k);
  if (!raw) {
    // one verdict says it all: how the job ended (or why it never started), that it left no records, what was expected
    const started = j.exit !== null || j.timedOut || !!j.signal;
    const why = started ? `${end ?? 'exited 0'}, and no records (${j.error ?? 'the runner wrote none'})` : `not run: ${j.error ?? 'no reason given'}`;
    v(suite.name, false, `${suite.name} on ${host}: ${why}${expected.length ? `; expected ${expected.map(k => `${prefix}/${k}`).join(', ')}` : ''}; log ${j.log}${started ? tail(j) : ''}`);
    return { records: [], verdicts };
  }
  if (end) v(suite.name, false, `${suite.name} on ${host}: ${end}; log ${j.log}${tail(j)}`);
  else v(suite.name, true, `${suite.name} on ${host}: exit 0, ${raw.length} record(s)`);
  const merged = mergeRecords(raw);
  const records: GateRecord[] = merged.map(r => ({
    key: `${prefix}/${r.key}`,
    runnerKey: r.key,
    suite: suite.name,
    host,
    passed: r.passed,
    failed: r.failed,
    skipped: r.skipped,
    exit: j.exit,
    ms: j.ms,
    log: j.log,
    ...(r.detail ? { detail: r.detail } : {}),
  }));
  const byKey = new Map(merged.map(r => [r.key, r]));
  for (const [key, e] of Object.entries(suite.expect)) {
    const min = minimum(e, arch);
    if (min === null) continue;
    const full = `${prefix}/${key}`;
    const r = byKey.get(key);
    if (!r) {
      v(full, false, `${full} on ${host}: no record (expected at least ${min} passed)`);
      continue;
    }
    const skipped = r.skipped ? `, ${r.skipped} skipped` : '';
    if (r.passed < min) v(full, false, `${full} on ${host}: ${r.passed} passed, expected at least ${min}${r.failed ? `; ${r.failed} failed` : ''}${skipped}`);
    else if (r.failed && !suite.failuresAllowed) v(full, false, `${full} on ${host}: ${r.failed} failed (${r.passed} passed${skipped})`);
    else v(full, true, `${full} on ${host}: ${r.passed} passed${r.failed ? `, ${r.failed} known failures` : ''}${skipped}${r.passed > min ? ` (expected ${min}: raise it in suites.ts)` : ''}`);
  }
  for (const r of merged) {
    if (r.key in suite.expect && minimum(suite.expect[r.key]!, arch) !== null) continue;
    const full = `${prefix}/${r.key}`;
    if (r.failed && !suite.failuresAllowed) v(full, false, `${full} on ${host}: ${r.failed} failed (${r.passed} passed; no expectation)`);
    else v(full, true, `${full} on ${host}: ${r.passed} passed${r.failed ? `, ${r.failed} known failures` : ''}${r.skipped ? `, ${r.skipped} skipped` : ''} (no expectation)`);
  }
  return { records, verdicts };
}
