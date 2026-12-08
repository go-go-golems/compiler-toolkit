// model.js — the dashboard page's pure part (no DOM): the store the API's state and events build, the lanes' layout,
// a queued job's reasons as chips, and the formats. page.js draws what this computes; test/dash.test.ts checks it.
// Plain JavaScript: the browser runs it as it is, and node imports it in the test.

export const WINDOWS = { '15m': 15 * 60_000, '1h': 3_600_000, '6h': 6 * 3_600_000, '24h': 24 * 3_600_000 };

/** a store from a state (GET /api/state, or the event stream's `state`) */
export function fromState(state, recvAt = 0) {
  return {
    state,
    recvAt,
    jobs: new Map(state.jobs.map(j => [j.id, j])),
    requests: new Map(state.requests.map(r => [r.id, r])),
    hosts: new Map(state.hosts.map(h => [h.name, h])),
  };
}

/** one event of the stream applied to a store: a new store for `state`, else the same one, changed */
export function applyEvent(store, kind, data, recvAt = 0) {
  if (kind === 'state') return fromState(data, recvAt);
  if (!store) return store;
  if (kind === 'job') store.jobs.set(data.id, data);
  else if (kind === 'request') store.requests.set(data.id, data);
  else if (kind === 'host') store.hosts.set(data.name, data);
  else if (kind === 'tick') {
    store.state = { ...store.state, now: data.now, rate: data.rate, at: data.now, bar: data.bar, notes: data.notes ?? store.state.notes, server: { ...store.state.server, stats: data.stats ?? store.state.server.stats } };
    store.recvAt = recvAt;
  }
  return store;
}

/** the source's time now, from the last state's `now` and its rate */
export function clockOf(store, wallNow) {
  if (!store) return 0;
  return store.state.now + Math.max(0, wallNow - store.recvAt) * (store.state.rate ?? 1);
}

/** what the page shows: the jobs and requests of the window ending at t, the queue, the bar */
export function view(store, t, windowMs) {
  const from = t - windowMs;
  const jobs = [...store.jobs.values()].filter(j => j.queuedAt <= t && (j.endedAt === undefined || j.endedAt >= from));
  const requests = [...store.requests.values()]
    .filter(r => r.submittedAt <= t && (r.finishedAt === null || r.finishedAt >= from))
    .sort((a, b) => (a.state === 'active' ? 0 : 1) - (b.state === 'active' ? 0 : 1) || b.submittedAt - a.submittedAt);
  const queue = jobs.filter(j => j.state === 'queued').sort((a, b) => (a.rank ?? 99) - (b.rank ?? 99) || a.queuedAt - b.queuedAt);
  const running = jobs.filter(j => j.state === 'running' || j.state === 'stopping');
  const active = requests.filter(r => r.state === 'active');
  return {
    from,
    t,
    jobs,
    requests,
    queue,
    running,
    hosts: [...store.hosts.values()],
    bar: {
      running: running.length,
      queued: queue.length,
      requests: active.length,
      itemsPerMinute: store.state.bar?.itemsPerMinute ?? 0,
      failing: active.reduce((n, r) => n + (r.ledger?.failed ?? 0), 0),
    },
  };
}

/** each started job of a host on its cores (rows): the cores it held when the server says, else the first cores free
 * at its start (the backfilling sketch's rule), else the least busy */
export function placeLanes(jobs, host, t) {
  const mine = jobs.filter(j => j.host === host.name && j.startedAt !== undefined).sort((a, b) => a.startedAt - b.startedAt);
  const n = Math.max(1, host.cores);
  const busy = new Array(n).fill(-Infinity);
  const out = [];
  for (const j of mine) if (j.cores && j.cores.length) out.push({ job: j, rows: j.cores.filter(c => c >= 0 && c < n) });
  // the server's places first: their times keep their cores busy for the others
  const spans = rowsSpans(out, t);
  for (const j of mine) {
    if (j.cores && j.cores.length) continue;
    const start = j.startedAt;
    const end = j.endedAt ?? t;
    const free = [];
    for (let c = 0; c < n && free.length < j.width; c++) if (busy[c] <= start && !overlaps(spans[c], start, end)) free.push(c);
    if (free.length < Math.min(j.width, n)) {
      const order = [...Array(n).keys()].filter(c => !free.includes(c)).sort((a, b) => busy[a] - busy[b]);
      while (free.length < Math.min(j.width, n) && order.length) free.push(order.shift());
    }
    free.sort((a, b) => a - b);
    for (const c of free) busy[c] = Math.max(busy[c], end);
    out.push({ job: j, rows: free });
  }
  return out;
}

function rowsSpans(placed, t) {
  const spans = [];
  for (const p of placed) for (const r of p.rows) (spans[r] ??= []).push([p.job.startedAt, p.job.endedAt ?? t]);
  return spans;
}

function overlaps(list, a, b) {
  return !!list && list.some(([s, e]) => s < b && a < e);
}

/** a queued job's reasons to wait, as chips: { text, acc } (acc: red, a fault rather than a wait) */
export function reasons(j) {
  const out = [];
  const why = j.blocked ?? '';
  switch (j.blockKind) {
    case 'cores': {
      const m = /(\d+) cores?/.exec(why);
      out.push({ text: `cores ${m ? m[1] : j.width}`, acc: false });
      break;
    }
    case 'resource':
      for (const r of new Set(why.match(/\b(?:data|board|timing)[:\w-]*/g) ?? ['resource'])) out.push({ text: r, acc: false });
      break;
    case 'host':
      out.push({ text: 'no host', acc: true });
      break;
    case 'quiet':
      out.push({ text: 'timing: quiet', acc: false });
      break;
    case 'budget':
      out.push({ text: 'budget', acc: false });
      break;
    case 'slot':
      out.push({ text: 'slot', acc: false });
      break;
    default:
      if (why) out.push({ text: 'after', acc: false });
  }
  if (j.rank !== undefined) out.push({ text: `rank ${j.rank}`, acc: false });
  if (j.attempt > 1) out.push({ text: `attempt ${j.attempt}`, acc: false });
  if (j.memoryHeavy) out.push({ text: 'memory', acc: false });
  if (j.timed) out.push({ text: 'timed', acc: false });
  return out;
}

/** a job's label: `spec/native @arm64`, with the variant when it has one */
export function jobName(j) {
  return `${j.suite ?? j.family}${j.variant && !j.suite ? ` ${j.variant}` : ''} @${j.arch}`;
}

export function duration(ms) {
  if (ms < 0 || !Number.isFinite(ms)) return '';
  const s = Math.round(ms / 1000);
  if (s < 90) return `${s} s`;
  if (s < 5400) return `${Math.round(s / 60)} min`;
  return `${Math.floor(s / 3600)} h ${String(Math.round((s % 3600) / 60)).padStart(2, '0')}`;
}

/** a time on the page: the wall clock (a replay: since the scenario's start) */
export function clock(t, mode, withSeconds = false) {
  if (mode === 'replay') {
    const s = Math.max(0, Math.round(t / 1000));
    const hh = Math.floor(s / 3600);
    const mm = String(Math.floor((s % 3600) / 60)).padStart(2, '0');
    const ss = String(s % 60).padStart(2, '0');
    return `+${hh}:${mm}${withSeconds ? `:${ss}` : ''}`;
  }
  const d = new Date(t);
  const p = n => String(n).padStart(2, '0');
  return `${p(d.getHours())}:${p(d.getMinutes())}${withSeconds ? `:${p(d.getSeconds())}` : ''}`;
}

/** ticks of a time axis: about `want` of them, at round minutes or hours */
export function ticks(from, to, want = 6) {
  const steps = [60_000, 120_000, 300_000, 600_000, 900_000, 1_800_000, 3_600_000, 7_200_000, 10_800_000, 21_600_000];
  const step = steps.find(s => (to - from) / s <= want) ?? steps[steps.length - 1];
  const out = [];
  for (let x = Math.ceil(from / step) * step; x <= to; x += step) out.push(x);
  return out;
}

/** a request's done share, for its meter */
export function progress(r) {
  const total = r.ledger?.total ?? r.items.total;
  const open = (r.ledger?.pending ?? r.items.pending) + (r.ledger?.deferred ?? 0);
  return { done: total - open, total, share: total ? (total - open) / total : 1 };
}

/** the verdict word of a request: PASS, FAIL, INCOMPLETE, or its state */
export function verdictWord(r) {
  if (r.state === 'active') return 'active';
  if (r.state !== 'done') return r.state;
  return (r.judged ?? r.verdict ?? '?').toUpperCase();
}
