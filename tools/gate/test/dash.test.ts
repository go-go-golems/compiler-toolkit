// dash.test.ts — the dashboard (src/dash.ts, dash/model.js): an in-process Remote whose executor is a fake (a link
// that answers `start` with item lines and an end when the test says so), served on a free loopback port. /api/state
// has a running job on its cores and a queued one with its reason; a job's end and the next job's start arrive as
// events; the page's model places the running job in a lane and gives the queued one its chips; the API is read-only
// and answers loopback names only. And a replay: a scenario's finished run sliced at a moment of its middle.

import assert from 'node:assert/strict';
import { request as httpRequest } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { after } from 'node:test';
import type { Suite } from '../types.ts';
import { dashState, serveDashboard } from '../src/dash.ts';
import type { DashJob, DashState, RequestDetail } from '../src/dash.ts';
import { Remote } from '../src/remote.ts';
import { judgeRequest } from '../src/verdict.ts';
import type { Demand } from '../src/types.ts';
import { replay } from '../sim/replay.ts';
import { SCENARIOS } from '../sim/scenarios/index.ts';
import * as M from '../dash/model.js';

const tmp = mkdtempSync(join(tmpdir(), 'gated-dash-'));
after(() => rmSync(tmp, { recursive: true, force: true }));

function get(port: number, path: string, o: { method?: string; host?: string } = {}): Promise<{ status: number; body: string; type: string }> {
  return new Promise((ok, fail) => {
    const req = httpRequest({ host: '127.0.0.1', port, path, method: o.method ?? 'GET', headers: { host: o.host ?? `127.0.0.1:${port}` } }, res => {
      let body = '';
      res.on('data', (b: Buffer) => (body += b.toString()));
      res.on('end', () => ok({ status: res.statusCode ?? 0, body, type: String(res.headers['content-type']) }));
    });
    req.on('error', fail);
    req.end();
  });
}

/** an event stream's events as they come */
function events(port: number, path: string): { got: { kind: string; data: unknown }[]; close(): void } {
  const got: { kind: string; data: unknown }[] = [];
  const req = httpRequest({ host: '127.0.0.1', port, path, headers: { host: `127.0.0.1:${port}` } }, res => {
    let buf = '';
    res.on('data', (b: Buffer) => {
      buf += b.toString();
      let i: number;
      while ((i = buf.indexOf('\n\n')) >= 0) {
        const chunk = buf.slice(0, i);
        buf = buf.slice(i + 2);
        const kind = /^event: (\w+)$/m.exec(chunk)?.[1];
        const data = /^data: (.*)$/m.exec(chunk)?.[1];
        if (kind && data) got.push({ kind, data: JSON.parse(data) });
      }
    });
  });
  req.on('error', () => {});
  req.end();
  return { got, close: () => req.destroy() };
}

const until = async (what: string, ok: () => boolean, ms = 5_000): Promise<void> => {
  for (const t0 = Date.now(); !ok(); await new Promise(r => setTimeout(r, 20))) if (Date.now() - t0 > ms) throw new Error(`timed out waiting for ${what}`);
};

const SUITE = { name: 'known', failuresAllowed: 'one it refuses', report: 'records', arch: ['x64'], expect: { k: { min: 1 } } } as unknown as Suite;
const demand = (family: string, items: string[], over: Partial<Demand> = {}): Demand => ({ family, variant: '', arch: 'x64', items, inputs: family, strength: 'required', cores: 2, fixedMs: 1_000, perItemMs: 1_000, timeoutMs: 60_000, run: { tool: 'tools/gate', suite: SUITE }, suite: 'known', ...over });

test('dash: the state, events, the model and a read-only API over an in-process Remote with a fake executor', async () => {
  const remote = new Remote({ hosts: [{ spec: { name: 'here', arch: 'x64', cores: 2 }, cpus: ['0,2', '1,3'] }], state: join(tmp, 'state'), enforce: false, lostAfterMs: 60_000 });
  // the fake executor: it remembers what it was asked to start; the test ends jobs
  const started: { id: string; items: string[] }[] = [];
  remote.attach('here', { send: o => void ((o as { op: string }).op === 'start' && started.push((o as { job: { id: string; items: string[] } }).job)), close: () => {} });
  remote.event('here', { ev: 'hello', jobs: [], nproc: 4 });
  const dash = await serveDashboard(remote, { name: 'gated · test', mode: 'live' }, { port: 0 });
  try {
    const { id } = await remote.submit({ requester: 'ada', task: 't', event: 'checkpoint', tree: 'T', demands: [demand('first', ['a1', 'a2']), demand('second', ['b1'])], config: { hash: 'c0ffee', files: [{ name: '01-hosts.ts', local: false, sha256: 'aa' }, { name: '45-x.local.ts', local: true, sha256: 'bb' }] } });
    await until('the first start', () => started.length === 1);
    remote.event('here', { ev: 'item', id: started[0]!.id, line: JSON.stringify({ schema: 'ctk-records/2', item: 'a1', key: 'k', outcome: 'pass', ms: 1 }) });

    const s = JSON.parse((await get(dash.port, '/api/state?window=15m')).body) as DashState;
    assert.equal(s.schema, 'ctk-gate-dash/1');
    assert.equal(s.live, true);
    assert.equal(s.window, 15 * 60_000);
    assert.deepEqual(s.hosts.map(h => [h.name, h.cores, h.executor, h.cpus]), [['here', 2, 'connected', ['0,2', '1,3']]]);
    const running = s.jobs.find(j => j.state === 'running')!;
    const queued = s.jobs.find(j => j.state === 'queued')!;
    assert.deepEqual([running.family, running.host, running.cores, running.done, running.items], ['first', 'here', [0, 1], 1, 2]);
    assert.deepEqual([queued.family, queued.blockKind], ['second', 'cores']);
    assert.deepEqual(s.bar, { running: 1, queued: 1, requests: 1, itemsPerMinute: s.bar.itemsPerMinute, failing: 0 });
    assert.deepEqual(s.requests.map(r => [r.id, r.state, r.ledger.total, r.ledger.pending, r.config?.local]), [[id, 'active', 3, 3, ['45-x.local.ts']]]);

    // the page's model: the running job in the host's lanes, the queued one with its reason
    const store = M.fromState(s, 0);
    const v = M.view(store, s.now, s.window);
    assert.deepEqual(M.placeLanes(v.jobs, s.hosts[0], s.now).map((p: { job: DashJob; rows: number[] }) => [p.job.family, p.rows]), [['first', [0, 1]]]);
    assert.deepEqual(v.queue.map((j: DashJob) => [j.family, M.reasons(j).map((c: { text: string }) => c.text)[0]]), [['second', 'cores 2']]);
    assert.deepEqual([M.jobStatus(running).key, M.jobStatus(queued).key, running.event], ['running', 'waiting', 'checkpoint']);
    assert.deepEqual(s.requesters, ['ada']);

    // the first job ends (one item fails: its suite allows it), the second starts: both arrive as events
    const es = events(dash.port, '/api/events?window=15m');
    await until('the first state', () => es.got.some(e => e.kind === 'state'));
    remote.event('here', { ev: 'item', id: started[0]!.id, line: JSON.stringify({ schema: 'ctk-records/2', item: 'a2', key: 'k', outcome: 'fail', ms: 1 }) });
    remote.event('here', { ev: 'end', id: started[0]!.id, end: { exit: 0, signal: null, timedOut: false, ms: 10 } });
    await until('the second start', () => started.length === 2);
    const jobEv = (family: string, state: string) => es.got.some(e => e.kind === 'job' && (e.data as DashJob).family === family && (e.data as DashJob).state === state);
    await until('job events', () => jobEv('first', 'done') && jobEv('second', 'running'));
    let st = M.fromState(es.got.find(e => e.kind === 'state')!.data, 0);
    for (const e of es.got) st = M.applyEvent(st, e.kind, e.data, 0);
    // its one failed item is a known failure (its suite allows them): it passed, with known failures
    assert.deepEqual([st.jobs.get(running.id).known, M.jobStatus(st.jobs.get(running.id)).key], [1, 'known']);
    assert.deepEqual(st.requests.get(id).ledger, { total: 3, passed: 1, known: 1, failed: 0, pending: 1, deferred: 0 });
    es.close();

    // one request in depth
    const dr = await get(dash.port, `/api/requests/${id}`);
    assert.equal(dr.status, 200, dr.body);
    const d = JSON.parse(dr.body) as RequestDetail;
    assert.deepEqual(d.demands.map(x => [x.family, x.counts.known, x.verdict]), [['first', 1, 'pass'], ['second', 0, null]], JSON.stringify(d.demands.map(x => x.messages)));
    assert.match(d.explain.join('\n'), /second @x64, 1 items: running on here/);
    assert.deepEqual(d.failed.map(l => l.item), ['a2']);
    assert.deepEqual(d.pending.map(l => l.item), ['b1']);
    assert.equal(d.config?.files.find(f => f.local)?.name, '45-x.local.ts');
    assert.equal((await get(dash.port, '/api/requests/r999')).status, 404);

    // read-only, loopback names only, and the page's files
    assert.equal((await get(dash.port, '/api/state', { method: 'POST' })).status, 405);
    assert.equal((await get(dash.port, '/api/state', { host: 'evil.example' })).status, 421);
    assert.equal((await get(dash.port, '/api/state', { host: `localhost:${dash.port}` })).status, 200);
    const page = await get(dash.port, '/');
    assert.match(page.type, /text\/html/);
    assert.match(page.body, /<script type="module" src="page.js">/);
    const js = (await get(dash.port, '/page.js')).body;
    assert.ok(js.includes('textContent') && !/\.(innerHTML|outerHTML)\s*=|insertAdjacentHTML\(|document\.write/.test(js), 'the page puts data on it as text only');
    assert.equal((await get(dash.port, '/api/nothing')).status, 404);
  } finally {
    await dash.close();
    await remote.close();
  }
});

test('dash: a replay is the finished scenario sliced at a moving time; a slice holds what was true then', () => {
  const s = SCENARIOS.find(x => x.name === 'waiting-on-an-answer')!;
  const r = s.run();
  const end = replay(r.sim, { atEnd: true }).end;
  const mid = end / 3;
  const st = dashState(replay(r.sim, { fromMs: mid, speed: 0 }), { name: 'replay', mode: 'replay' }, { windowMs: 3_600_000 });
  assert.equal(st.live, false);
  assert.equal(Math.round(st.at), Math.round(mid));
  for (const j of st.jobs) {
    if (j.state === 'running') assert.ok(j.startedAt! <= mid && !j.endedAt, `${j.id} runs at the slice`);
    if (j.state === 'queued') assert.ok(j.queuedAt <= mid && j.startedAt === undefined, `${j.id} waits at the slice`);
    if (j.state === 'done') assert.ok(j.endedAt! <= mid, `${j.id} ended before the slice`);
  }
  assert.ok(st.jobs.some(j => j.state === 'running'), 'something runs in the middle');
  for (const q of st.requests) {
    const l = q.ledger;
    assert.equal(l.passed + l.known + l.failed + l.pending + l.deferred, l.total, `${q.id}'s items add up`);
    if (q.state === 'active') assert.equal(q.finishedAt, null);
  }
  // the end: nothing runs, every request has ended
  const fin = dashState(replay(r.sim, { atEnd: true }), { name: 'replay', mode: 'replay' }, { windowMs: 86_400_000 });
  assert.equal(fin.bar.running, 0);
  assert.ok(fin.requests.every(q => q.state !== 'active'));
});

/** a Remote on state directory `dir` whose fake executor ends every job at once: each item passes unless `fails`
 * names it */
function quickRemote(dir: string, fails: Set<string>): Remote {
  const remote = new Remote({ hosts: [{ spec: { name: 'here', arch: 'x64', cores: 4 }, cpus: ['0', '1', '2', '3'] }], state: join(tmp, dir), enforce: false, lostAfterMs: 60_000 });
  remote.attach('here', {
    send: o => {
      const m = o as { op: string; job?: { id: string; items: string[] } };
      if (m.op !== 'start' || !m.job) return;
      const job = m.job;
      setImmediate(() => {
        for (const item of job.items) remote.event('here', { ev: 'item', id: job.id, line: JSON.stringify({ schema: 'ctk-records/2', item, key: 'k', outcome: fails.has(item) ? 'fail' : 'pass', ms: 1 }) });
        remote.event('here', { ev: 'end', id: job.id, end: { exit: 0, signal: null, timedOut: false, ms: 1 } });
      });
    },
    close: () => {},
  });
  remote.event('here', { ev: 'hello', jobs: [], nproc: 4 });
  return remote;
}

test('dash: a request whose only failure is a diagnostic demand is PASS, as `gate wait` judges it', async () => {
  const strict = { name: 'strict', report: 'records', arch: ['x64'], expect: { k: { min: 1 } } } as unknown as Suite;
  const remote = quickRemote('diag', new Set(['d1']));
  try {
    const { id } = await remote.submit({ requester: 'ada', task: 't', event: 'checkpoint', tree: 'T', demands: [demand('main', ['m1']), demand('diag', ['d1'], { strength: 'diagnostic', suite: 'strict', run: { tool: 'tools/gate', suite: strict } })] });
    const v = await remote.report(id);
    assert.equal(v.verdict, 'pass', 'the scheduler does not count a diagnostic failure');
    assert.equal(judgeRequest(remote.records(id), [SUITE, strict]).ok, true, 'neither does `gate wait`');
    const r = dashState(remote, { name: 't', mode: 'live' }).requests.find(x => x.id === id)!;
    assert.equal(r.judged, 'pass', 'nor the dashboard');
  } finally {
    await remote.close();
  }
});

test('dash: after a restart, the history goes back to the restored requests, not to the new process', async () => {
  const first = quickRemote('restart', new Set());
  const { id } = await first.submit({ requester: 'ada', task: 't', event: 'test', tree: 'T', demands: [demand('one', ['o1'])] });
  const v = await first.report(id);
  await first.close();
  await new Promise(r => setTimeout(r, 30));
  const second = quickRemote('restart', new Set());
  try {
    assert.ok(second.startedAt > v.finishedAt!, 'the new process started after the request ended');
    const s = dashState(second, { name: 't', mode: 'live' }, { at: v.submittedAt, windowMs: 60_000 });
    assert.ok(s.since <= v.submittedAt, `the history starts at ${s.since}, after the restored request (${v.submittedAt})`);
    assert.equal(s.at, v.submittedAt, 'a time before the restart is not moved to it');
    assert.deepEqual(s.requests.map(r => r.id), [id]);
  } finally {
    await second.close();
  }
});

test('dash: a superseded request\'s items that never ran are not in its failed list (CTK-035 item 4)', async () => {
  const remote = new Remote({ hosts: [{ spec: { name: 'here', arch: 'x64', cores: 4 }, cpus: ['0', '1', '2', '3'] }], state: join(tmp, 'superseded'), enforce: false, lostAfterMs: 60_000 });
  // an executor that starts nothing it is sent: the jobs stay running until the request is superseded
  remote.attach('here', { send: () => {}, close: () => {} });
  remote.event('here', { ev: 'hello', jobs: [], nproc: 4 });
  try {
    const { requestDetail } = await import('../src/dash.ts');
    const a = await remote.submit({ requester: 'ada', task: 't', event: 'checkpoint', tree: 'T', demands: [demand('main', ['m1', 'm2', 'm3'])] });
    await remote.submit({ requester: 'ada', task: 't', event: 'checkpoint', tree: 'U', demands: [demand('main', ['m1', 'm2', 'm3'], { inputs: 'other' })] });
    assert.equal(remote.sched.view(a.id).state, 'superseded');
    const detail = requestDetail(remote, a.id)!;
    assert.deepEqual(detail.failed, []);
    assert.deepEqual(detail.pending.map(l => l.item), ['m1', 'm2', 'm3']);
  } finally {
    await remote.close();
  }
});
