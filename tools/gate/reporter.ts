// reporter.ts — a node:test reporter for the gate (docs/user-guide.md §3.2, `node-test`). The gate runs a workspace's own `npm test`
// with this reporter added through NODE_OPTIONS (beside the usual spec reporter on stdout):
//
//   NODE_OPTIONS="--test-reporter=spec --test-reporter-destination=stdout
//                 --test-reporter=<this file> --test-reporter-destination=stderr"
//   GATED_RESULTS=FILE
//
// It appends one `ctk-records/2` line to FILE per test file, as each file ends (node's summary of that file): the item
// `<mode>/<file>` (`checks-on/test/opt.test.ts`), keyed by the checks mode the run had (TK_CHECKS, read as the toolkit
// reads it), `checks-off` or `checks-on`. passed is node's own count, failed includes cancelled tests, skipped includes
// todo ones. A file that never ran (it did not load) has no summary of its own: its line comes from its events at the
// end of the run. It yields nothing (its destination stays empty). A run that dies before a file ends writes no line
// for it, and the gate fails the missing counts.
//
// The package tests have no lister: `npm test` runs every file of the workspace, so the suite is one item to gated, and
// these lines say which files passed.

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
    name?: string;
    skip?: boolean | string;
    todo?: boolean | string;
    details?: { type?: string; duration_ms?: number; error?: { failureType?: string; message?: string; cause?: unknown } };
    counts?: { passed: number; failed: number; cancelled: number; skipped: number; todo: number };
    duration_ms?: number;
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

/** a test file's ctk-records/2 line */
export interface FileLine {
  schema: 'ctk-records/2';
  item: string;
  key: 'checks-on' | 'checks-off';
  outcome: 'pass' | 'fail' | 'skip';
  ms: number;
  passed: number;
  failed: number;
  skipped: number;
  error?: string;
}

/** the item line of every test file of a run, as each ends (`emit`); also returned at the end */
export async function fileLines(source: AsyncIterable<TestEvent>, emit: (l: FileLine) => void = () => {}, cwd = process.cwd(), env = process.env): Promise<FileLine[]> {
  const key = checksMode(env);
  const events = new Map<string, Counts>();
  const errors = new Map<string, string>();
  const done = new Set<string>();
  const started = new Map<string, number>();
  const out: FileLine[] = [];
  const line = (file: string, c: Counts) => {
    const failed = c.failed + c.cancelled;
    const skipped = c.skipped + c.todo;
    const l: FileLine = {
      schema: 'ctk-records/2',
      item: `${key}/${file}`,
      key,
      outcome: failed ? 'fail' : !c.passed && skipped ? 'skip' : 'pass',
      ms: Math.round(performance.now() - (started.get(file) ?? performance.now())),
      passed: c.passed,
      failed,
      skipped,
      ...(failed && errors.has(file) ? { error: errors.get(file)! } : {}),
    };
    done.add(file);
    out.push(l);
    emit(l);
  };
  for await (const e of source) {
    const file = e.data?.file ? relative(cwd, e.data.file) : null;
    if (file && !started.has(file)) started.set(file, performance.now());
    if (e.type === 'test:pass' || e.type === 'test:fail') {
      const f = file ?? '?';
      if (!events.has(f)) events.set(f, zero());
      count(events.get(f)!, e);
      const err = e.data?.details?.error;
      if (e.type === 'test:fail' && !errors.has(f) && err)
        errors.set(f, `${e.data?.name ?? '?'}: ${String((err.cause as { message?: string } | undefined)?.message ?? err.message ?? err).split('\n').slice(0, 5).join('\n')}`);
    } else if (e.type === 'test:summary' && file && e.data?.counts && !done.has(file)) line(file, { ...zero(), ...e.data.counts });
  }
  // files without a summary of their own (one that did not load): from their events
  for (const [f, c] of events) if (!done.has(f)) line(f, c);
  return out;
}

export default async function* gateReporter(source: AsyncIterable<TestEvent>): AsyncGenerator<string> {
  const results = process.env['GATED_RESULTS'];
  await fileLines(source, l => {
    if (results) appendFileSync(results, `${JSON.stringify(l)}\n`);
  });
  yield* [];
}
