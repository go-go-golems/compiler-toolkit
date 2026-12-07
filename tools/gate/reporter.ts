// reporter.ts — a node:test reporter for the gate (README.md, "npm test"). The gate runs a workspace's own `npm test`
// with this reporter added through NODE_OPTIONS (beside the usual spec reporter on stdout):
//
//   NODE_OPTIONS="--test-reporter=spec --test-reporter-destination=stdout
//                 --test-reporter=<this file> --test-reporter-destination=stderr"
//   CTK_GATE_TEST_RECORDS=FILE
//
// At the end of each `node --test` run it appends one `ctk-records/1` line to FILE with one record, keyed by the
// checks mode the run had (TK_CHECKS, read as the toolkit reads it): `checks-off` or `checks-on`. passed is node's own
// count (its last test:summary, the `ℹ pass` line), failed includes cancelled tests, skipped includes todo ones; the
// detail has the counts per test file. It yields nothing (its destination stays empty). A run that dies before its
// end writes no line, and the gate fails the missing record.

import { appendFileSync } from 'node:fs';
import { relative } from 'node:path';

interface Counts {
  passed: number;
  failed: number;
  cancelled: number;
  skipped: number;
  todo: number;
}

const zero = (): Counts => ({ passed: 0, failed: 0, cancelled: 0, skipped: 0, todo: 0 });

interface TestEvent {
  type: string;
  data?: {
    file?: string;
    skip?: boolean | string;
    todo?: boolean | string;
    details?: { type?: string; error?: { failureType?: string } };
    counts?: { passed: number; failed: number; cancelled: number; skipped: number; todo: number };
  };
}

/** the checks mode of this process, as packages/toolkit/src/diag.ts reads it */
export function checksMode(env: NodeJS.ProcessEnv = process.env): 'checks-on' | 'checks-off' {
  const v = env['TK_CHECKS'];
  return v !== undefined && v !== '' && v !== '0' && v !== 'false' ? 'checks-on' : 'checks-off';
}

/** count one test:pass or test:fail event (suites are not tests, as in node's own counts) */
function count(c: Counts, e: TestEvent): void {
  const d = e.data ?? {};
  if (d.details?.type === 'suite') return;
  if (d.skip) c.skipped++;
  else if (d.todo) c.todo++;
  else if (e.type === 'test:pass') c.passed++;
  else if (d.details?.error?.failureType === 'cancelledByParent') c.cancelled++;
  else c.failed++;
}

/** the record of a run's events */
export async function recordOf(source: AsyncIterable<TestEvent>, cwd = process.cwd(), env = process.env) {
  const files = new Map<string, Counts>();
  const events = zero();
  let summary: Counts | null = null;
  for await (const e of source) {
    if (e.type === 'test:pass' || e.type === 'test:fail') {
      count(events, e);
      const f = e.data?.file ? relative(cwd, e.data.file) : '?';
      if (!files.has(f)) files.set(f, zero());
      count(files.get(f)!, e);
    } else if (e.type === 'test:summary' && e.data && e.data.file === undefined && e.data.counts) summary = { ...e.data.counts };
  }
  const c = summary ?? events;
  return {
    key: checksMode(env),
    passed: c.passed,
    failed: c.failed + c.cancelled,
    skipped: c.skipped + c.todo,
    detail: {
      cwd,
      node: process.version,
      cancelled: c.cancelled,
      todo: c.todo,
      files: Object.fromEntries([...files].map(([f, x]) => [f, { passed: x.passed, failed: x.failed + x.cancelled, skipped: x.skipped + x.todo }])),
    },
  };
}

export default async function* gateReporter(source: AsyncIterable<TestEvent>): AsyncGenerator<string> {
  const record = await recordOf(source);
  const out = process.env['CTK_GATE_TEST_RECORDS'];
  if (out) appendFileSync(out, `${JSON.stringify({ schema: 'ctk-records/1', runner: 'node:test', records: [record] })}\n`);
  yield* [];
}
