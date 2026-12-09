// verdict.ts — a job's records against its suite's expectations (docs/user-guide.md §3.3):
//   - a job that exits non-zero, is killed, times out or could not start fails;
//   - a job that wrote no records fails (it crashed, or its data was missing), whatever its exit status;
//   - an expected key with no record fails;
//   - a key that passed fewer than its expectation fails;
//   - a key with a failure fails, unless the suite says why its failures are allowed (a corpus);
//   - skips are reported with the counts, never counted as passes;
//   - an enforced job that read a file of the tree outside its declared inputs fails, naming the files (enforce.ts).

import type { GateRecord, RunnerRecord } from './records.ts';
import type { Arch, Expectation, JobResult, Suite, Verdict } from './types.ts';

/** the minimum of an expectation on an architecture (null: none for it) */
export function minimum(e: Expectation, arch: Arch): number | null {
  return typeof e.min === 'number' ? e.min : (e.min[arch] ?? null);
}

const describeEnd = (j: JobResult): string | null => {
  if (j.timedOut) return `timed out after ${Math.round(j.ms / 1000)} s (its process group was killed)`;
  if (j.signal) return `killed by ${j.signal}`;
  if (j.exit === null) return j.error ?? 'did not run';
  if (j.exit !== 0) return `exited ${j.exit}`;
  return null;
};

/** the first items of a record that did not pass, as sumItems lists them (`checks-on/test/opt.test.ts: fail: …`): a
 * failing key names what failed (CTK-JS-010) */
const failing = (r: RunnerRecord): string => {
  const f = (r.detail as { failing?: string[] } | undefined)?.failing ?? [];
  return f.length ? `: ${f.slice(0, 3).join('; ')}${f.length > 3 ? `; and ${f.length - 3} more` : ''}` : '';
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
  if (j.outside?.length)
    v(`${suite.name}#inputs`, false, `${suite.name} on ${host}: read outside its inputs: ${j.outside.slice(0, 8).join(', ')}${j.outside.length > 8 ? `, and ${j.outside.length - 8} more` : ''} (declare them in the suite's inputs in .gate.d/, the file \`npm run gate -- config\` names; docs/user-guide.md §5.3)`);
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
  const merged: RunnerRecord[] = raw;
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
      // the key is the runner's (a record's `key`), not a script's or a test's name: show the keys there are (CTK-033 C6)
      const keys = merged.map(x => x.key);
      const have = keys.length ? `the records have keys: ${keys.slice(0, 8).join(', ')}${keys.length > 8 ? `, and ${keys.length - 8} more` : ''}` : 'the runner wrote no records';
      v(full, false, `${full} on ${host}: no record with key "${key}" (expected at least ${min} passed); ${have}`);
      continue;
    }
    const skipped = r.skipped ? `, ${r.skipped} skipped` : '';
    if (r.passed < min) v(full, false, `${full} on ${host}: ${r.passed} passed, expected at least ${min}${r.failed ? `; ${r.failed} failed` : ''}${skipped}${suite.failuresAllowed ? '' : failing(r)}`);
    else if (r.failed && !suite.failuresAllowed) v(full, false, `${full} on ${host}: ${r.failed} failed (${r.passed} passed${skipped})${failing(r)}`);
    else v(full, true, `${full} on ${host}: ${r.passed} passed${r.failed ? `, ${r.failed} known failures` : ''}${skipped}${r.passed > min ? ` (expected ${min}: raise the suite's expect in .gate.d/, the file \`npm run gate -- config\` names)` : ''}`);
  }
  for (const r of merged) {
    if (r.key in suite.expect && minimum(suite.expect[r.key]!, arch) !== null) continue;
    const full = `${prefix}/${r.key}`;
    if (r.failed && !suite.failuresAllowed) v(full, false, `${full} on ${host}: ${r.failed} failed (${r.passed} passed; no expectation)${failing(r)}`);
    else v(full, true, `${full} on ${host}: ${r.passed} passed${r.failed ? `, ${r.failed} known failures` : ''}${r.skipped ? `, ${r.skipped} skipped` : ''} (no expectation)`);
  }
  return { records, verdicts };
}
