// verdict.ts — a finished request judged as the gate judges a run (CTK-029 design §5, §6.2), by the client, with the
// suites the request was submitted with (each demand carries its suite as the submitting checkout's configuration
// resolved it: DemandRecords.submitted), so a request is judged the same from any checkout, however its configuration
// moved on (CTK-033 B3). `asConfigured` judges by the given suites instead (`wait --as-configured`: does an old request
// meet a minimum raised since?); a request from before B3 carries no suites and is judged by the given ones.
//
// Per demand (a suite on an architecture), from its items' ctk-records/2 lines and its jobs' ends (the server's
// `records`):
//   - a suite run whole: its one line carries the records its runner wrote, summed (job.ts);
//   - a listed suite: the lines summed per key (records.ts sumItems), as the gate sums a job's;
//   - then tools/gate's judge(): the counts against the suite's per-key minimums (.gate.d/, `expect`). A suite whose failures are allowed
//     (the corpora, the real-world ladder: `failuresAllowed`) passes on its counts, so its known failures do not fail
//     the request; any other suite fails on any failed item, as before;
//   - an item with no outcome fails the demand ("not run"), whatever the suite; items the budget deferred (recommended
//     work) do not, and are listed.
// A demand without a suite (a timed run's command) passes when every item passed.

import { sumItems } from '../records.ts';
import type { GateRecord, ItemRecord, RunnerRecord } from '../records.ts';
import type { JobResult, Suite, Verdict } from '../types.ts';
import { judge } from '../verdict.ts';
import type { DemandRecords } from './evidence.ts';

export interface DemandVerdict {
  d: DemandRecords;
  /** the suite it was judged by (absent: a demand without one), and whose it is */
  suite?: Suite;
  by: 'submitted' | 'configured';
  ok: boolean;
  hosts: string[];
  records: GateRecord[];
  verdicts: Verdict[];
  /** items without an outcome, and those the budget deferred */
  missing: number;
  deferred: number;
  /** its job ran to its end and did not report (CTK-035): its runner wrote no records (run whole: `whole`), or left
   * `items` without an outcome; how each such job ended and the first error line of its output */
  unreported?: { items: number; whole: boolean; jobs: { id: string; how: string; line?: string }[] };
}

/** how a job's end reads in a line: `exited 1`, `killed by SIGSEGV`, `timed out` */
const howEnded = (j: DemandRecords['jobs'][number]): string => (j.timedOut ? 'timed out' : j.signal ? `killed by ${j.signal}` : `exited ${j.exit ?? '?'}`);

/** a demand's "did not report" in a few words: `did not report (169 items): exited 1: TypeError: …`, or for a suite run
 * whole `did not report: exited 1: src/x.ts(4,1): error TS2741: …` */
export function unreportedText(u: NonNullable<DemandVerdict['unreported']>): string {
  const j = u.jobs[0];
  const why = j ? `${j.how}${j.line ? `: ${j.line}` : ''}` : 'no job said how it ended';
  return `did not report${u.whole ? '' : ` (${u.items} item${u.items === 1 ? '' : 's'})`}: ${why}${u.jobs.length > 1 ? ` (and ${u.jobs.length - 1} more job${u.jobs.length > 2 ? 's' : ''})` : ''}`;
}

const OUTCOMES = new Set(['pass', 'fail', 'timeout', 'error', 'not-run', 'skip']);

function asItem(o: Record<string, unknown>): ItemRecord | null {
  if (typeof o['item'] !== 'string' || typeof o['key'] !== 'string' || !OUTCOMES.has(String(o['outcome']))) return null;
  return {
    item: o['item'],
    key: o['key'],
    outcome: o['outcome'] as ItemRecord['outcome'],
    ms: Number(o['ms'] ?? 0),
    ...(typeof o['passed'] === 'number' ? { passed: o['passed'] } : {}),
    ...(typeof o['failed'] === 'number' ? { failed: o['failed'] } : {}),
    ...(typeof o['skipped'] === 'number' ? { skipped: o['skipped'] } : {}),
    ...(typeof o['error'] === 'string' ? { error: o['error'] } : {}),
  };
}

/** a job's log: under its host's root (`roots`, by host name, from the configuration's hosts), its directory there */
const logOf = (j: DemandRecords['jobs'][number], roots: Record<string, string>): string => {
  const root = j.host ? roots[j.host] : undefined;
  return `${j.host ?? '?'}:${root ? `${root.replace(/\/+$/, '')}/` : ''}${j.dir ?? `gated/jobs/${j.id}`}/log`;
};

export interface JudgeOptions {
  /** judge by `suites` (this checkout's configuration), not by the suites the request was submitted with */
  asConfigured?: boolean;
}

export function judgeDemand(d: DemandRecords, suites: Suite[], roots: Record<string, string> = {}, o: JudgeOptions = {}): DemandVerdict {
  const hosts = [...new Set(d.jobs.map(j => j.host).filter((h): h is string => !!h))];
  const where = hosts.join('+') || '?';
  const deferred = d.deferred ?? 0;
  const missing = Math.max(0, d.items - d.lines.length - deferred);
  const by: DemandVerdict['by'] = d.submitted && !o.asConfigured ? 'submitted' : 'configured';
  const suite = d.suite ? (by === 'submitted' ? d.submitted : suites.find(s => s.name === d.suite)) : undefined;
  const items = d.lines.map(asItem).filter((x): x is ItemRecord => !!x);
  const verdicts: Verdict[] = [];
  const name = d.suite ?? `${d.family}${d.variant ? ` ${d.variant}` : ''}`;
  const v = (key: string, ok: boolean, message: string) => verdicts.push({ suite: name, host: where, key, ok, message });
  if (!suite) {
    const bad = items.filter(i => i.outcome !== 'pass' && i.outcome !== 'skip');
    v(name, !bad.length && !missing, `${name} @${d.arch} on ${where}: ${items.length - bad.length} of ${d.items} items passed${bad.length ? `; ${bad.slice(0, 3).map(i => `${i.item} ${i.outcome}${i.error ? `: ${i.error.split('\n')[0]}` : ''}`).join(', ')}` : ''}${missing ? `; ${missing} not run` : ''}`);
    return { d, by, ok: verdicts.every(x => x.ok), hosts, records: [], verdicts, missing, deferred };
  }
  // the jobs that ran to their end (not those stopped for more urgent work, lost, or unable to run)
  const final = d.jobs.filter(j => j.exit !== undefined && !j.stopped && !j.infra && !j.setup);
  const exit = final.find(j => j.exit !== 0)?.exit ?? (final.length ? 0 : null);
  const whole = items.length === 1 && items[0]!.key === 'suite';
  const coarse = whole ? (d.lines[0]!['records'] as RunnerRecord[] | undefined) : undefined;
  // run whole, its runner wrote no records (it died before its first: a type-check, a crash at import): the job wrote its
  // one line without them. That is "no records", not one record `suite` with a failure (CTK-035)
  const silent = whole && !coarse && items[0]!.outcome !== 'pass' && suite.report !== 'exit';
  const raw: RunnerRecord[] | null = silent ? null : (coarse ?? (items.length ? sumItems(items) : null));
  const ends = d.jobs.filter(j => j.infra || j.setup).map(j => (j.setup ?? j.infra)!);
  // the jobs that ran to their end and did not report: what each died of. Run whole, the job that wrote the silent
  // line; listed, the jobs the server counts items they left without an outcome for (a server from before CTK-035
  // counts none: the demand then reads as before)
  const died = silent ? final.filter(j => j.exit !== 0).slice(0, 1).concat(final.every(j => j.exit === 0) ? final.slice(0, 1) : []) : d.jobs.filter(j => j.unreported);
  const dead = died.map(j => ({ id: j.id, how: howEnded(j), ...(j.firstError ? { line: j.firstError } : {}) }));
  const unreported = dead.length ? { items: silent ? 1 : died.reduce((n, j) => n + (j.unreported ?? 0), 0), whole: silent, jobs: dead } : undefined;
  const r: JobResult = {
    suite: suite.name,
    exit: exit ?? (raw ? 0 : null),
    signal: final.find(j => j.signal)?.signal ?? null,
    timedOut: final.some(j => j.timedOut),
    ms: final.reduce((n, j) => n + (j.ms ?? 0), 0),
    log: d.jobs.map(j => logOf(j, roots)).join(', '),
    records: raw,
    ...(raw ? {} : { error: ends[0] ?? dead[0]?.line ?? (silent ? (items[0]!.error?.split('\n')[0] ?? 'the runner wrote none') : 'no item has an outcome') }),
    // an enforced job's reads outside its declared inputs: judge() names them
    ...(d.jobs.some(j => j.outside?.length) ? { outside: [...new Set(d.jobs.flatMap(j => j.outside ?? []))].sort() } : {}),
  };
  const j = judge(suite, where, d.arch as 'x64' | 'arm64', r);
  verdicts.push(...(deferred ? j.verdicts.map(x => (x.ok || !/passed, expected at least|no record/.test(x.message) ? x : { ...x, ok: true, message: `${x.message} (${deferred} items deferred by the budget)` })) : j.verdicts));
  if (coarse && items[0]!.outcome !== 'pass' && !verdicts.some(x => !x.ok)) v(suite.name, false, `${suite.name} on ${where}: its job judged it a failure: ${items[0]!.error ?? ''}`);
  if (missing) v(suite.name, false, `${suite.name} @${d.arch} on ${where}: ${missing} of ${d.items} items not run${ends.length ? ` (${ends[0]})` : dead.length ? ` (${dead.map(x => x.id).join(', ')} did not report them)` : ''}`);
  return { d, suite, by, ok: verdicts.every(x => x.ok), hosts, records: j.records, verdicts, missing, deferred, ...(unreported ? { unreported } : {}) };
}

/** every demand judged; the request passes when every demand that is not diagnostic does */
export function judgeRequest(recs: DemandRecords[], suites: Suite[], roots: Record<string, string> = {}, o: JudgeOptions = {}): { ok: boolean; demands: DemandVerdict[]; by: 'submitted' | 'configured' | 'mixed' } {
  const demands = recs.map(d => judgeDemand(d, suites, roots, o));
  const bys = new Set(demands.filter(x => x.d.suite).map(x => x.by));
  return { ok: demands.every(x => x.ok || x.d.strength === 'diagnostic'), demands, by: bys.size > 1 ? 'mixed' : bys.has('configured') ? 'configured' : 'submitted' };
}

// The service cannot substitute today's checkout for a missing submitted rule.
export function submittedVerdict(records: DemandRecords[]): 'pass' | 'fail' | undefined {
  if (records.some(d => d.suite && !d.submitted)) return undefined;
  return judgeRequest(records, []).ok ? 'pass' : 'fail';
}

/** one line per demand, as the gate prints a suite; failing verdicts' messages after it */
export function renderVerdict(demands: DemandVerdict[]): string[] {
  const out: string[] = [];
  for (const x of demands) {
    const counts = x.records.map(r => `${r.runnerKey} ${r.passed}${r.failed ? ` (${r.failed} ${x.d.suite && x.verdicts.every(v => v.ok) ? 'known failures' : 'failed'})` : ''}${r.skipped ? ` (${r.skipped} skipped)` : ''}`).join(', ');
    const what = `${x.d.suite ?? x.d.family} @${x.d.arch}`;
    // a job that did not report: what it died of, in place of counts it does not have (CTK-035)
    const said = x.unreported ? `${counts && !x.unreported.whole ? `${counts}; ` : ''}${unreportedText(x.unreported)}` : counts || `${x.d.lines.length} of ${x.d.items} items`;
    out.push(`${x.ok ? 'pass' : 'FAIL'}  ${what.padEnd(36)} ${x.hosts.join('+').padEnd(9)} ${said}${x.deferred ? `; ${x.deferred} deferred` : ''}${x.d.strength !== 'required' ? ` [${x.d.strength}]` : ''}`);
    for (const v of x.verdicts.filter(v => !v.ok)) out.push(`      ${v.message.split('\n').slice(0, 6).join('\n      ')}`);
  }
  return out;
}
