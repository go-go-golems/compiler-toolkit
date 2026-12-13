// render.ts — a request's report as text an agent can read at a glance: a verdict line, what ran and what did not
// have to, and the failures grouped by cause with a few items each. Bounded: a thousand failing items are one line.
// One vocabulary with the verdict (CTK-033 C3): a demand whose suite allows failures (`failuresAllowed`) and passes
// its minimums is one line of known failures, never `fail`; while its request runs, its failures are marked allowed.

import type { Failure, Forecast, ForecastResult, RequestFilter, RequestSource, RequestView } from './types.ts';

const seconds = (ms: number): string => (ms < 10_000 ? `${(ms / 1000).toFixed(1)} s` : ms < 90_000 ? `${Math.round(ms / 1000)} s` : `${(ms / 60_000).toFixed(1)} min`);

/** a demand whose suite allows failures, by `family|variant|arch`: the line that stands for its failures once it is
 * judged to pass (`N known failures (allowed; …)`), or null while it may still pass or fail (its failures are marked
 * `(allowed)`). A demand judged to fail is not here: its failures print as failures */
export type Allowed = Map<string, string | null>;

export function render(v: RequestView, o: { causes?: number; itemsPerCause?: number; allowed?: Allowed } = {}): string[] {
  const causes = o.causes ?? 6;
  const per = o.itemsPerCause ?? 4;
  const out: string[] = [];
  const took = v.finishedAt === null ? '' : ` after ${seconds(v.finishedAt - v.submittedAt)}`;
  // superseded or cancelled: neither a pass nor a fail (CTK-035); a superseded one names the request whose verdict it is
  const head = v.state === 'done' ? `${v.verdict!.toUpperCase()}${took}` : v.interim ? 'NO VERDICT YET' : v.state === 'superseded' ? `SUPERSEDED${v.supersededBy ? ` by ${v.supersededBy}` : ''}${took}` : `${v.state.toUpperCase()}${took}`;
  out.push(`${head}  ${v.event} ${v.task} on ${v.tree} (${v.id})`);
  const parts = [`${v.items.run} items run`];
  if (v.items.cached) parts.push(`${v.items.cached} already proven`);
  if (v.items.shared) parts.push(`${v.items.shared} from jobs other requests had asked for`);
  if (v.items.pending) parts.push(`${v.items.pending} still owed`);
  if (v.items.deferred) parts.push(`${v.items.deferred} left for next time (budget)`);
  const never = notRun(v);
  if (never) parts.push(`${never} not run (${v.state})`);
  out.push(`  ${parts.join(', ')}${v.savedMs > 1000 ? `; about ${seconds(v.savedMs)} of job time not spent` : ''}`);
  const part = narrowed(v.selection);
  if (part) out.push(`  ${part}: part of ${v.event}'s plan`);
  // one line per cause: the same check, outcome and reason
  const groups = new Map<string, Failure[]>();
  const known = new Set<string>();
  for (const f of v.failures) {
    const demand = `${f.family}|${f.variant}|${f.arch}`;
    const allowed = o.allowed?.get(demand);
    if (allowed) {
      known.add(`${f.family}${f.variant ? ` ${f.variant}` : ''} @${f.arch}: ${allowed}`);
      continue;
    }
    const k = `${f.family}${f.variant ? ` ${f.variant}` : ''} @${f.arch}: ${f.outcome}${allowed === null ? ' (allowed)' : ''}${f.note ? ` (${f.note})` : ''}`;
    groups.set(k, [...(groups.get(k) ?? []), f]);
  }
  const sorted = [...groups].sort((a, b) => rank(a[1][0]!) - rank(b[1][0]!) || a[1].length - b[1].length);
  for (const [k, fs] of sorted.slice(0, causes)) out.push(`  ${k}: ${fs.slice(0, per).map(f => f.item).join(', ')}${fs.length > per ? `, and ${fs.length - per} more` : ''}`);
  if (sorted.length > causes) out.push(`  … and ${sorted.length - causes} more causes`);
  for (const k of known) out.push(`  ${k}`);
  // polling status is what agents did instead (CTK-033 C7): name the command that returns when the verdict is in
  if (v.state === 'active') out.push(`  (npm run gate -- wait ${v.id}: returns with the verdict; progress every minute)`);
  return out;
}

/** how a request's selection narrowed its event's plan (CTK-035, CTK-044): `narrowed to x64`, `narrowed to --suites
 * a,b`, both joined; null when it ran the event's whole plan (`--also` only adds) */
export function narrowed(sel: RequestView['selection']): string | null {
  const parts = [...(sel?.changed ? ['--changed'] : []), ...(sel?.suites?.length ? [`--suites ${sel.suites.join(',')}`] : []), ...(sel?.arch ? [sel.arch] : [])];
  return parts.length ? `narrowed to ${parts.join(' on ')}` : null;
}

/** an estimated time, rounded and said as one (CTK-035): `under a minute`, `about 4 min` (to the minute up to ten), `about
 * 25 min` (to five minutes up to an hour), `about 1 h 15 min` (to a quarter hour) */
export function about(ms: number): string {
  const min = ms / 60_000;
  if (min < 1) return 'under a minute';
  if (min < 10) return `about ${Math.max(1, Math.round(min))} min`;
  if (min < 57.5) return `about ${Math.round(min / 5) * 5} min`;
  const q = Math.round(min / 15) * 15;
  return `about ${Math.floor(q / 60)} h${q % 60 ? ` ${q % 60} min` : ''}`;
}

/** what a forecast's times come from: `measured times`, `configured times: no run of these suites measured yet`, or both */
export function basisOf(f: Forecast): string {
  if (!f.configured.length) return 'measured times';
  if (!f.measured) return 'configured times: no run of these suites measured yet';
  const n = f.measured + f.configured.length;
  return `measured, and configured for ${f.configured.length} of ${n} demands not measured yet`;
}

/** a forecast in words: `about 4 min (measured times)` (`after` follows the time: ` more`), with a note when jobs have
 * run past their estimates; or `no estimate: …` */
export function etaText(f: ForecastResult, after = ''): string {
  if ('blocked' in f) return `no estimate: ${f.blocked}`;
  return `${about(f.remainingMs)}${after} (${basisOf(f)}${f.overrun ? '; some of its jobs have run past their estimates' : ''})`;
}

/** the items of a request that ended without them (superseded, cancelled): no outcome, not deferred, not owed */
export function notRun(v: RequestView): number {
  return v.state === 'active' ? 0 : Math.max(0, v.items.total - v.items.cached - v.items.shared - v.items.run - v.items.deferred - v.items.pending);
}

/** real failures first, then what could not be run */
function rank(f: Failure): number {
  return ['fail', 'flaky', 'timeout', 'error', 'not-run'].indexOf(f.outcome);
}

/** a request's origin in one line: `HEAD 1a2b3c4 (+changes) on ctk-032/a, worktree /…/eh-a` (CTK-033 B5) */
export function sourceLine(s: RequestSource): string {
  return `HEAD ${s.head}${s.dirty ? ' (+changes)' : ''} on ${s.branch ?? 'a detached HEAD'}, worktree ${s.worktree}`;
}

/** the requests a listing shows: the active ones, then the last ten that ended (`every`: all of them); of those that
 * match the filter. A tree: every request on it, whoever sent it (CTK-035) */
export function listRequests(views: RequestView[], f: RequestFilter = {}): RequestView[] {
  if (f.tree !== undefined) return views.filter(v => v.tree === f.tree);
  const any = f.requester !== undefined || f.worktree !== undefined;
  const mine = any ? views.filter(v => v.requester === f.requester || (f.worktree !== undefined && v.source?.worktree === f.worktree)) : views;
  const ended = mine.filter(v => v.state !== 'active');
  return [...mine.filter(v => v.state === 'active'), ...(f.every ? ended : ended.slice(-10))];
}
