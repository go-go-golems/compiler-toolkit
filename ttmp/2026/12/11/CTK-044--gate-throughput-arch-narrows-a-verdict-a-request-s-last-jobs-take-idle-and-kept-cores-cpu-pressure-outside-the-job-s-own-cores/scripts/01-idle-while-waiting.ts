// 01-idle-while-waiting.ts — CTK-044's measure: how much of a host's capacity was uncharged while a job of its
// architecture waited for cores, from the gate's job database (a copy: npm run gate -- db pull FILE).
//
//   node 01-idle-while-waiting.ts FILE [--since HOURS] [--until MS] [--json]
//
// For each host sample (every 10 s) in the window:
//   - capacity: the host's cores, less its last "may use N" limit (the server's log: bling follows its load), less the
//     timing holds (4 cores per running bench/timed job on uu: one slot per L3 group since CTK-043);
//   - idle: capacity less what the running jobs were charged (host_samples.charged), at least 0;
//   - waiting: the jobs of the host's architecture queued at that moment whose reason then (job_blocks) was `cores`.
// It sums, in core-hours, the idle capacity over the samples with at least one job waiting, and the part of it that
// would have started the smallest waiting job ("startable": idle >= its need, parsed from "waiting for N cores"), and,
// in job-hours, the waiting. A reservation ("would delay jN") counts as a wait for cores with no need parsed (it counts
// in idle, not in startable). Hardware idle is the gate CPUs' idle hardware threads less the held groups', in cores.

import { DatabaseSync } from 'node:sqlite';

const args = process.argv.slice(2);
const file = args[0];
if (!file) throw new Error('usage: 01-idle-while-waiting.ts FILE [--since HOURS] [--until MS] [--json]');
const opt = (n: string) => {
  const i = args.indexOf(n);
  return i >= 0 ? args[i + 1] : undefined;
};
const db = new DatabaseSync(file, { readOnly: true });
const last = Number((db.prepare('SELECT max(at) AS m FROM host_samples').get() as { m: number }).m);
const until = opt('--until') ? Number(opt('--until')) : last;
const since = until - Number(opt('--since') ?? 24) * 3_600_000;
const HOLD = 4;
const THREADS: Record<string, number> = { uu: 2, bling: 1 };
const ARCH: Record<string, string> = { uu: 'x64', bling: 'arm64' };

interface Sample { host: string; at: number; slots: number; charged: number | null; busy_gate: number | null; gate_cpus: number | null; cpu_some: number | null }
const samples = db.prepare('SELECT host, at, slots, charged, busy_gate, gate_cpus, cpu_some FROM host_samples WHERE at >= ? AND at <= ? ORDER BY host, at').all(since - 10_000, until) as unknown as Sample[];
const limits = db.prepare("SELECT at, text FROM events WHERE text LIKE '% may use % of its %' AND at <= ? ORDER BY at").all(until) as { at: number; text: string }[];
const timed = db.prepare("SELECT host, started_at AS s, coalesce(ended_at, ?) AS e FROM jobs WHERE family = 'bench/timed' AND started_at IS NOT NULL AND coalesce(ended_at, ?) >= ? AND started_at <= ?").all(until, until, since, until) as { host: string; s: number; e: number }[];
// every wait span for cores in the window, with the job's arch
const spans = db.prepare(`SELECT b.job, b.why, b.from_at AS f, coalesce(b.to_at, ?) AS t, j.arch FROM block_spans b JOIN jobs j ON j.server = b.server AND j.id = b.job
  WHERE b.kind = 'cores' AND coalesce(b.to_at, ?) >= ? AND b.from_at <= ?`).all(until, until, since, until) as { job: string; why: string; f: number; t: number; arch: string }[];
const need = (why: string): number | null => {
  const m = /^waiting for ([\d.]+) cores on (\w+)(?: \(charged [\d.]+, given (\d+)[^)]*\))?( \(and (\d+) kept for test work\))?/.exec(why);
  return m ? Number(m[1]) + (m[5] ? Number(m[5]) : 0) : null;
};
const needOwn = (why: string): number | null => {
  const m = /^waiting for ([\d.]+) cores/.exec(why);
  return m ? Number(m[1]) : null;
};

const out: Record<string, unknown> = {};
for (const host of ['uu', 'bling']) {
  const ss = samples.filter(s => s.host === host);
  const lim = limits.filter(l => l.text.startsWith(`${host} may use`)).map(l => ({ at: l.at, n: Number(/may use (\d+) of/.exec(l.text)![1]) }));
  let li = 0;
  let limit: number | null = null;
  let prev = 0;
  const acc = { hours: 0, waitingHours: 0, idleWhileWaiting: 0, startable: 0, startableWithKeep: 0, hwIdleWhileWaiting: 0, jobWaitHours: 0, keptBlocks: 0, samplesWaiting: 0 };
  for (const s of ss) {
    while (li < lim.length && lim[li]!.at <= s.at) limit = lim[li++]!.n;
    const dt = prev ? Math.min(s.at - prev, 20_000) : 10_000;
    prev = s.at;
    if (s.at < since) continue;
    const h = dt / 3_600_000;
    acc.hours += h;
    const running = timed.filter(x => x.host === host && x.s <= s.at && x.e > s.at).length;
    const holds = host === 'uu' ? HOLD * running : 0;
    const cap = Math.max(0, Math.min(s.slots, limit ?? s.slots) - holds);
    const idle = Math.max(0, cap - (s.charged ?? 0));
    const waiting = spans.filter(w => w.arch === ARCH[host] && w.f <= s.at && w.t > s.at);
    if (!waiting.length) continue;
    acc.samplesWaiting++;
    acc.waitingHours += h;
    acc.jobWaitHours += h * waiting.length;
    acc.idleWhileWaiting += idle * h;
    const own = waiting.map(w => needOwn(w.why)).filter((x): x is number => x !== null);
    const full = waiting.map(w => need(w.why)).filter((x): x is number => x !== null);
    if (own.length && idle >= Math.min(...own)) acc.startable += idle * h;
    if (full.length && idle >= Math.min(...full)) acc.startableWithKeep += idle * h;
    if (waiting.some(w => / kept for test work/.test(w.why))) acc.keptBlocks += h;
    if (s.busy_gate !== null && s.gate_cpus !== null) {
      const tpc = THREADS[host]!;
      const hw = Math.max(0, (s.gate_cpus - s.busy_gate - holds * tpc) / tpc);
      acc.hwIdleWhileWaiting += hw * h;
    }
  }
  const r = (x: number) => Math.round(x * 100) / 100;
  out[host] = Object.fromEntries(Object.entries(acc).map(([k, v]) => [k, r(v)]));
}
const fmt = (ms: number) => new Date(ms).toISOString().replace('T', ' ').slice(0, 16);
if (args.includes('--json')) process.stdout.write(`${JSON.stringify({ since, until, hosts: out }, null, 1)}\n`);
else {
  process.stdout.write(`window ${fmt(since)} .. ${fmt(until)} UTC (${((until - since) / 3_600_000).toFixed(1)} h)\n`);
  for (const [host, a] of Object.entries(out) as [string, Record<string, number>][])
    process.stdout.write(
      `${host}: ${a.waitingHours} of ${a.hours} h with a job waiting for cores (${a.jobWaitHours} job-hours of waiting); ` +
        `idle (uncharged) capacity meanwhile ${a.idleWhileWaiting} core-hours, of which ${a.startable} when the smallest waiting job's own need fit ` +
        `(${a.startableWithKeep} with the cores kept for test work); idle hardware ${a.hwIdleWhileWaiting} core-hours; ` +
        `${a.keptBlocks} h in which a wait named the cores kept for test work\n`,
    );
}
