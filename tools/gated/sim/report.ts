// report.ts — what a scenario's run looked like, in a few bounded blocks of text: the requests, the hosts, a
// timeline, the scheduler's own notes, and the numbers scenarios compare.

import type { RequestView } from '../src/types.ts';
import type { Sim } from './sim.ts';

export const clock = (ms: number): string => {
  const s = Math.round(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

const pad = (s: string | number, n: number): string => String(s).padEnd(n);
const lpad = (s: string | number, n: number): string => String(s).padStart(n);

/** every request with a final report, in submission order, and the ones still active or replaced */
export function requests(sim: Sim): RequestView[] {
  return [...sim.sched.requests.keys()].map(id => sim.sched.view(id));
}

export function requestTable(sim: Sim, max = 40): string[] {
  const rows = requests(sim);
  const out = [`${pad('request', 8)}${pad('who', 6)}${pad('event', 11)}${pad('task', 14)}${pad('tree', 12)}${lpad('at', 6)}${lpad('waited', 8)}${lpad('took', 7)}  ${pad('items: evidence/shared/run/deferred', 36)}verdict`];
  for (const v of rows.slice(0, max)) {
    const waited = v.firstStartAt === null ? '-' : clock(v.firstStartAt - v.submittedAt);
    const took = v.finishedAt === null ? '-' : clock(v.finishedAt - v.submittedAt);
    const verdict = v.state === 'done' ? v.verdict : v.state;
    out.push(`${pad(v.id, 8)}${pad(v.requester, 6)}${pad(v.event, 11)}${pad(v.task, 14)}${pad(v.tree, 12)}${lpad(clock(v.submittedAt), 6)}${lpad(waited, 8)}${lpad(took, 7)}  ${pad(`${v.items.cached}/${v.items.shared}/${v.items.run}/${v.items.deferred}`, 36)}${verdict}`);
  }
  if (rows.length > max) out.push(`… and ${rows.length - max} more`);
  return out;
}

export function hostTable(sim: Sim): string[] {
  const out: string[] = [];
  for (const h of sim.sched.hosts.values()) {
    const u = sim.sched.utilization(h.spec.name, sim.now);
    const jobs = sim.runs.filter(r => r.host === h.spec.name).length;
    const used = sim.runs.filter(r => r.host === h.spec.name).reduce((n, r) => n + (r.cores * ((r.end ?? sim.now) - r.start)) / r.slow, 0);
    const over = u.share > 1.005 ? `  (asked for ${Math.round(u.share * 100)}% of its cores at once)` : '';
    out.push(`${pad(h.spec.name, 7)}${pad(h.spec.arch, 6)}${lpad(h.spec.cores, 3)} cores  ${lpad(`${Math.round(Math.min(1, u.share) * 100)}%`, 4)} busy  ${lpad(jobs, 4)} jobs  ${(used / 60_000).toFixed(1)} core-min${over}`);
  }
  return out;
}

/** one bar per request from its submission to its end ('.' waiting, '#' at least one of its jobs running), and each
 * host's busy cores over time */
export function timeline(sim: Sim, width = 64, maxRows = 24): string[] {
  const end = Math.max(sim.now, 1);
  const col = (t: number): number => Math.min(width - 1, Math.floor((t / end) * width));
  const out: string[] = [`${' '.repeat(22)}0${' '.repeat(width - clock(end).length - 1)}${clock(end)}`];
  for (const v of requests(sim).slice(0, maxRows)) {
    const cells = Array.from({ length: width }, () => ' ');
    const from = col(v.submittedAt);
    const to = col(v.finishedAt ?? end);
    for (let c = from; c <= to; c++) cells[c] = '.';
    for (const run of sim.runs) {
      const job = sim.sched.jobs.get(run.job);
      if (!job || (job.createdFor !== v.id && !job.dependents.some(d => d.request === v.id))) continue;
      const s = Math.max(run.start, v.submittedAt);
      const e = Math.min(run.end ?? end, v.finishedAt ?? end);
      if (s < e) for (let c = col(s); c <= col(e); c++) cells[c] = '#';
    }
    const mark = v.state === 'done' ? (v.verdict === 'pass' ? '' : ` ${v.verdict}`) : ` ${v.state}`;
    out.push(`${pad(`${v.id} ${v.requester} ${v.event}`, 22)}${cells.join('')}${mark}`);
  }
  const levels = ' ▁▂▃▄▅▆▇█';
  for (const h of sim.sched.hosts.values()) {
    const busy = Array.from({ length: width }, () => 0);
    for (const run of sim.runs) {
      if (run.host !== h.spec.name) continue;
      const s = run.start;
      const e = run.end ?? end;
      for (let c = col(s); c <= col(e); c++) {
        const lo = Math.max(s, (c / width) * end);
        const hi = Math.min(e, ((c + 1) / width) * end);
        if (hi > lo) busy[c]! += (run.cores * (hi - lo)) / (end / width);
      }
    }
    out.push(`${pad(`${h.spec.name} (${h.spec.cores} cores)`, 22)}${busy.map(b => levels[Math.max(0, Math.min(8, Math.round((b / h.spec.cores) * 8)))]).join('')}`);
  }
  return out;
}

/** the scheduler's notes of some kinds */
export function notes(sim: Sim, kinds: string[], max = 12): string[] {
  const lines = sim.sched.log.filter(l => kinds.includes(l.kind));
  const out = lines.slice(0, max).map(l => `${lpad(clock(l.at), 6)}  ${l.text}`);
  if (lines.length > max) out.push(`        … and ${lines.length - max} more`);
  return out;
}

export interface Numbers {
  /** when the last request ended */
  makespanMs: number;
  /** core-minutes the jobs used, all hosts (a job that shared its cores with others counts for its share) */
  coreMin: number;
  jobs: number;
  itemsRun: number;
  itemsFromEvidence: number;
  itemsShared: number;
  /** by event: how long requests took from submission to verdict */
  latency: Record<string, { n: number; meanMs: number; p90Ms: number; maxMs: number }>;
  /** how long `test` requests waited for their first job to start */
  testWait: { meanMs: number; maxMs: number };
  /** by requester: the mean over its `test` requests of time to the verdict over time running */
  testStretchByRequester: Record<string, number>;
  /** Jain's index over those: 1 when every requester's tests are delayed alike */
  fairness: number;
  utilization: Record<string, number>;
  verdicts: Record<string, number>;
}

export function numbers(sim: Sim): Numbers {
  const done = requests(sim).filter(v => v.state === 'done');
  const latency: Numbers['latency'] = {};
  const by = new Map<string, number[]>();
  const byWho = new Map<string, number[]>();
  const waits: number[] = [];
  const verdicts: Record<string, number> = {};
  for (const v of done) {
    const took = v.finishedAt! - v.submittedAt;
    by.set(v.event, [...(by.get(v.event) ?? []), took]);
    if (v.event === 'test') {
      const waited = (v.firstStartAt ?? v.finishedAt!) - v.submittedAt;
      waits.push(waited);
      byWho.set(v.requester, [...(byWho.get(v.requester) ?? []), took > waited ? took / (took - waited) : 1]);
    }
    verdicts[v.verdict!] = (verdicts[v.verdict!] ?? 0) + 1;
  }
  for (const [event, xs] of by) {
    xs.sort((a, b) => a - b);
    latency[event] = { n: xs.length, meanMs: xs.reduce((a, b) => a + b, 0) / xs.length, p90Ms: xs[Math.min(xs.length - 1, Math.floor(xs.length * 0.9))]!, maxMs: xs.at(-1)! };
  }
  const testStretchByRequester = Object.fromEntries([...byWho].map(([who, xs]) => [who, xs.reduce((a, b) => a + b, 0) / xs.length]));
  const means = Object.values(testStretchByRequester);
  const fairness = means.length ? means.reduce((a, b) => a + b, 0) ** 2 / (means.length * means.reduce((a, b) => a + b * b, 0)) : 1;
  const all = requests(sim);
  return {
    makespanMs: Math.max(0, ...done.map(v => v.finishedAt!)),
    coreMin: sim.runs.reduce((n, r) => n + (r.cores * ((r.end ?? sim.now) - r.start)) / r.slow / 60_000, 0),
    jobs: sim.runs.length,
    itemsRun: all.reduce((n, v) => n + v.items.run, 0),
    itemsFromEvidence: all.reduce((n, v) => n + v.items.cached, 0),
    itemsShared: all.reduce((n, v) => n + v.items.shared, 0),
    latency,
    testWait: { meanMs: waits.length ? waits.reduce((a, b) => a + b, 0) / waits.length : 0, maxMs: Math.max(0, ...waits) },
    testStretchByRequester,
    fairness,
    utilization: Object.fromEntries([...sim.sched.hosts.keys()].map(h => [h, Math.min(1, sim.sched.utilization(h, sim.now).share)])),
    verdicts,
  };
}

/** two runs of one script under two policies, side by side */
export function compare(a: [string, Numbers], b: [string, Numbers]): string[] {
  const row = (label: string, f: (n: Numbers) => string): string => `${pad(label, 34)}${lpad(f(a[1]), 14)}${lpad(f(b[1]), 14)}`;
  const lat = (event: string, k: 'meanMs' | 'p90Ms' | 'maxMs') => (n: Numbers): string => (n.latency[event] ? clock(n.latency[event][k]) : '-');
  return [
    `${pad('', 34)}${lpad(a[0], 14)}${lpad(b[0], 14)}`,
    row('test: mean time to a verdict', lat('test', 'meanMs')),
    row('test: mean wait for a core', n => clock(n.testWait.meanMs)),
    row('test: longest wait', n => clock(n.testWait.maxMs)),
    row('checkpoint: mean', lat('checkpoint', 'meanMs')),
    row('integrate: mean', lat('integrate', 'meanMs')),
    row('pr: mean', lat('pr', 'meanMs')),
    row('last verdict at', n => clock(n.makespanMs)),
    row('core-minutes spent', n => n.coreMin.toFixed(0)),
    row('jobs run', n => String(n.jobs)),
    row('items run', n => String(n.itemsRun)),
    row('items from evidence', n => String(n.itemsFromEvidence)),
    row('items shared between requests', n => String(n.itemsShared)),
    row('evenness of test delay across agents', n => n.fairness.toFixed(2)),
  ];
}
