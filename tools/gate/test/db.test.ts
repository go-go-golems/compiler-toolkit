// db.test.ts — the job database (src/db.ts, CTK-037): its schema, the live record a Remote keeps through a fake
// executor, the import of the state that run left, and the sampler's parts (src/usage.ts). The sampler on a real job
// is in remote.test.ts ('remote: the executor samples a job's CPU …').

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test, { after } from 'node:test';
import type { Suite } from '../types.ts';
import { DB_VERSION, importState, openDb, query, reasonOf, Recorder, snapshot } from '../src/db.ts';
import { longestFirst, Remote } from '../src/remote.ts';
import type { Demand, RequestSpec } from '../src/types.ts';
import { cpuList, HostCpu, JobUsage, parseCpuStat, parseStat, readCpuTimes, readProcs, treeUsage } from '../src/usage.ts';
import { dbCommand, REPORTS, report, since, table } from '../src/db-cli.ts';
import { until } from './sched-helpers.ts';

const tmp = mkdtempSync(join(tmpdir(), 'gated-db-'));
after(() => rmSync(tmp, { recursive: true, force: true }));

const SUITE = { name: 'known', report: 'records', arch: ['x64'], expect: { k: { min: 1 } } } as unknown as Suite;
const demand = (family: string, items: string[], over: Partial<Demand> = {}): Demand => ({ family, variant: '', arch: 'x64', items, inputs: family, strength: 'required', cores: 2, fixedMs: 1_000, perItemMs: 1_000, timeoutMs: 60_000, run: { tool: 'tools/gate', suite: SUITE }, suite: 'known', ...over });
const spec = (requester: string, demands: Demand[], event: RequestSpec['event'] = 'checkpoint'): RequestSpec => ({ requester, task: 't', event, tree: 'T', demands, source: { head: 'abc1234', dirty: false, branch: 'b', worktree: `/w/${requester}` } });
const rows = (db: string, sql: string): unknown[][] => query(db, sql).rows;
const one = (db: string, sql: string): unknown => rows(db, sql)[0]?.[0];
const line = (item: string, outcome = 'pass', ms = 5) => JSON.stringify({ schema: 'ctk-records/2', item, key: 'k', outcome, ms, passed: outcome === 'pass' ? 1 : 0, failed: outcome === 'pass' ? 0 : 1, skipped: 0 });

test('db: a new file has the schema, its views, and refuses nothing it can read', () => {
  const f = join(tmp, 'new.db');
  const db = openDb(f);
  const names = (db.prepare("SELECT name FROM sqlite_master WHERE type IN ('table', 'view') ORDER BY name").all() as { name: string }[]).map(r => r.name);
  assert.equal(Number((db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version), DB_VERSION);
  db.close();
  for (const t of ['requests', 'judgments', 'demands', 'jobs', 'job_requests', 'job_blocks', 'job_samples', 'items', 'host_samples', 'events', 'servers', 'imports', 'job_times', 'block_spans']) assert.ok(names.includes(t), t);
  // opening it again changes nothing; a read-only connection cannot write
  openDb(f).close();
  assert.throws(() => query(f, "INSERT INTO servers VALUES ('x', 1, 'y')"), /readonly|read-only/i);
  assert.deepEqual(query(f, 'SELECT count(*) AS n FROM jobs'), { columns: ['n'], rows: [[0]], truncated: false });
});

test('db: a file of a newer schema is not written: the recorder says so and records nothing', () => {
  const f = join(tmp, 'newer.db');
  const raw = new DatabaseSync(f);
  raw.exec(`PRAGMA user_version = ${DB_VERSION + 1}`);
  raw.close();
  const log: string[] = [];
  const r = new Recorder(f, { log: l => log.push(l) });
  assert.equal(r.active, false);
  assert.match(log.join('\n'), /newer than this gate's/);
});

test('db: a waiting reason without its changing numbers', () => {
  assert.equal(reasonOf('waiting for 2 cores on uu, free in about 79 s'), reasonOf('waiting for 2 cores on uu, free in about 61 s'));
  assert.notEqual(reasonOf('memory-heavy: it waits while j1420 times on uu'), reasonOf('memory-heavy: it waits while j1421 times on uu'));
  assert.equal(reasonOf('expected in 1.5 min, 40 %'), 'expected in #min, #%');
});

test('db: a Remote records requests, demands, jobs, who they served, waits, items, usage, ends, load and its log; an import of its state agrees', async () => {
  const dir = join(tmp, 'live');
  const dbFile = join(tmp, 'live.db');
  const log: string[] = [];
  // two cores: a job of two cores runs, the next waits for them
  const remote = new Remote({ hosts: [{ spec: { name: 'here', arch: 'x64', cores: 2 }, cpus: ['0,2', '1,3'] }], state: dir, enforce: false, lostAfterMs: 60_000, db: dbFile, log: l => log.push(l) });
  const started: { id: string; items: string[] }[] = [];
  remote.attach('here', { send: o => void ((o as { op: string }).op === 'start' && started.push((o as { job: { id: string; items: string[] } }).job)), close: () => {} });
  remote.event('here', { ev: 'hello', jobs: [], nproc: 4 });
  try {
    assert.equal(remote.db?.active, true, log.join('\n'));
    const a = await remote.submit(spec('ada', [demand('first', ['a1', 'a2']), demand('second', ['b1'])]));
    await until('the first start', () => started.length === 1);
    // bob asks for the same work as ada's second demand while it waits: one job serves both
    const b = await remote.submit(spec('bob', [demand('second', ['b1'])], 'test'));
    // carol's request is cancelled before anything of it runs
    const c = await remote.submit(spec('carol', [demand('third', ['c1'], { inputs: 'other' })]));
    remote.cancel(c.id);
    remote.save();
    remote.event('here', { ev: 'load', load: [1.5, 1.2, 1.0], nproc: 4, at: Date.now(), busy: 1.25, busyGate: 0.75, gateCpus: 4, slots: 2 });
    remote.event('here', { ev: 'item', id: started[0]!.id, line: line('a1') });
    remote.event('here', { ev: 'item', id: started[0]!.id, line: line('a1') });
    assert.deepEqual(remote.status(a.id).progress, { running: 1, queued: 1, observed: 1, findings: [], allowed: [] });
    assert.equal(remote.status(a.id).items.pending, 3);
    assert.equal(remote.status(b.id).progress?.observed, 0);
    assert.equal(remote.status(c.id).progress, undefined);
    const t = Date.now();
    remote.event('here', { ev: 'usage', id: started[0]!.id, samples: [[t - 2_000, 900, 51_200, 3]] });
    remote.event('here', { ev: 'item', id: started[0]!.id, line: line('a2', 'fail') });
    assert.deepEqual(remote.status(a.id).progress?.findings, [], 'a failed line alone is not a settled failure');
    // the end repeats the sample already sent: it is kept once
    const usage = { cpuMs: 1_800, peakRssKb: 61_440, peakProcs: 4, samples: [[t - 2_000, 900, 51_200, 3], [t - 1_000, 1_800, 61_440, 4]] };
    remote.event('here', { ev: 'end', id: started[0]!.id, end: { exit: 1, signal: null, timedOut: false, ms: 2_500, usage } });
    await until('the second start', () => started.length === 2);
    const p = remote.status(a.id).progress!;
    assert.equal(p.observed, 0);
    assert.deepEqual(p.findings.map(f => [f.demand, f.suite, f.arch]), [[0, 'known', 'x64']]);
    remote.event('here', { ev: 'item', id: started[1]!.id, line: line('b1') });
    assert.equal(remote.status(a.id).progress?.observed, 1);
    assert.equal(remote.status(b.id).progress?.observed, 1);
    remote.event('here', { ev: 'end', id: started[1]!.id, end: { exit: 0, signal: null, timedOut: false, ms: 100 } });
    await Promise.all([remote.report(a.id), remote.report(b.id)]);
    remote.save();

    assert.deepEqual(rows(dbFile, 'SELECT request, verdict FROM judgments ORDER BY request'), [[a.id, 'fail'], [b.id, 'pass']]);
    assert.equal(remote.status(a.id).progress, undefined);
    const server = remote.serverId;
    assert.deepEqual(rows(dbFile, `SELECT id, requester, event, state, branch, worktree, items_total FROM requests ORDER BY CAST(substr(id, 2) AS INT)`), [
      [a.id, 'ada', 'checkpoint', 'done', 'b', '/w/ada', 3],
      [b.id, 'bob', 'test', 'done', 'b', '/w/bob', 1],
      [c.id, 'carol', 'checkpoint', 'cancelled', 'b', '/w/carol', 1],
    ]);
    assert.deepEqual(rows(dbFile, `SELECT request, idx, family, items, cores FROM demands ORDER BY request, idx`).length, 4);
    const first = `(SELECT id FROM jobs WHERE family = 'first')`;
    const second = `(SELECT id FROM jobs WHERE family = 'second')`;
    assert.deepEqual(rows(dbFile, `SELECT family, state, host, items, cores, end_kind, exit, own_ms, cpu_ms, peak_rss_kb, peak_procs, samples, held FROM jobs WHERE family IN ('first', 'second') ORDER BY family`), [
      ['first', 'done', 'here', 2, 2, 'done', 1, 2_500, 1_800, 61_440, 4, 2, '[0,1]'],
      ['second', 'done', 'here', 1, 2, 'done', 0, 100, null, null, null, null, '[0,1]'],
    ]);
    assert.equal(one(dbFile, `SELECT state FROM jobs WHERE family = 'third'`), 'cancelled');
    // the second job served both requests; it waited for cores, recorded when it began to
    assert.deepEqual(rows(dbFile, `SELECT request FROM job_requests WHERE job = ${second} ORDER BY request`).map(r => r[0]).sort(), [a.id, b.id].sort());
    assert.deepEqual(rows(dbFile, `SELECT kind FROM job_blocks WHERE job = ${second}`), [['cores']]);
    assert.equal(one(dbFile, `SELECT count(*) FROM block_spans WHERE job = ${second} AND to_at >= from_at`), 1);
    assert.deepEqual(rows(dbFile, `SELECT item, outcome, ms FROM items WHERE job = ${first} ORDER BY item`), [['a1', 'pass', 5], ['a2', 'fail', 5]]);
    assert.equal(one(dbFile, `SELECT count(*) FROM job_samples WHERE job = ${first}`), 2);
    // the measures: given 2 cores, it used 1.8 s of CPU in its run
    const [given, used, use] = rows(dbFile, `SELECT given, used_cores, use FROM job_times WHERE family = 'first'`)[0] as number[];
    assert.equal(given, 2);
    assert.ok(used! > 0 && Math.abs(use! - used! / 2) < 1e-9);
    assert.deepEqual(rows(dbFile, `SELECT host, load1, nproc, allotted, running, busy, busy_gate, gate_cpus, slots FROM host_samples`), [['here', 1.5, 4, 2, 1, 1.25, 0.75, 4, 2]]);
    assert.ok((one(dbFile, `SELECT count(*) FROM events WHERE kind = 'submit'`) as number) >= 3);
    assert.equal(one(dbFile, `SELECT source FROM servers WHERE server = '${server}'`), 'live');

    // a snapshot is a copy that reads the same
    const copy = join(tmp, 'live-copy.db');
    snapshot(dbFile, copy);
    assert.equal(one(copy, 'SELECT count(*) FROM items'), 3);
  } finally {
    await remote.close();
  }

  // the same state imported into a fresh file: the same requests, jobs and items; its waits only as the last reason
  const fresh = join(tmp, 'imported.db');
  const imported = importState(fresh, dir);
  assert.ok(imported.rows > 0);
  const q = 'SELECT id, state, host, items, started_at, ended_at, end_kind, own_ms, cpu_ms FROM jobs ORDER BY id';
  assert.deepEqual(rows(fresh, q), rows(dbFile, q));
  for (const sql of ['SELECT id, requester, state, verdict, finished_at FROM requests ORDER BY id', 'SELECT job, item, outcome FROM items ORDER BY job, item', 'SELECT job, at, cpu_ms FROM job_samples ORDER BY job, at']) assert.deepEqual(rows(fresh, sql), rows(dbFile, sql), sql);
  // the jobs that waited (the second, and carol's until it was cancelled): their last reason, from when not known
  assert.deepEqual(rows(fresh, `SELECT j.family, b.kind, b.at FROM job_blocks b JOIN jobs j ON j.id = b.job ORDER BY j.family`), [['second', 'cores', null], ['third', 'cores', null]]);
  // a second import adds nothing
  assert.equal(importState(fresh, dir).rows, 0);
});

test('db: a database that cannot be opened records nothing, and the gate goes on', async () => {
  const bad = join(tmp, 'a-directory.db');
  mkdirSync(bad);
  const log: string[] = [];
  const remote = new Remote({ hosts: [{ spec: { name: 'here', arch: 'x64', cores: 2 }, cpus: ['0', '1'] }], state: join(tmp, 'bad'), enforce: false, lostAfterMs: 60_000, db: bad, log: l => log.push(l) });
  const started: { id: string }[] = [];
  remote.attach('here', { send: o => void ((o as { op: string }).op === 'start' && started.push((o as { job: { id: string } }).job)), close: () => {} });
  remote.event('here', { ev: 'hello', jobs: [], nproc: 2 });
  try {
    assert.equal(remote.db?.active, false);
    assert.match(log.join('\n'), /^db: /m);
    const r = await remote.submit(spec('ada', [demand('only', ['x'])]));
    await until('the start', () => started.length === 1);
    remote.event('here', { ev: 'item', id: started[0]!.id, line: line('x') });
    remote.event('here', { ev: 'end', id: started[0]!.id, end: { exit: 0, signal: null, timedOut: false, ms: 10 } });
    assert.equal((await remote.report(r.id)).verdict, 'pass');
  } finally {
    await remote.close();
  }
});

test('usage: a stat line whose command holds spaces and parentheses', () => {
  // fields: pid (comm) state ppid pgrp session tty tpgid flags minflt cminflt majflt cmajflt utime stime cutime cstime … rss (24)
  const stat = '4242 (node (worker) x) S 4241 4242 4242 0 -1 4194560 100 0 0 0 150 50 30 20 20 0 11 0 12345 1000000 2560 18446744073709551615';
  assert.deepEqual(parseStat(stat), { pid: 4242, ppid: 4241, ticks: 250, rss: 2560 });
  assert.equal(parseStat('garbage'), null);
});

test('usage: a tree is summed from its root down, and not beyond it', () => {
  const procs = [
    { pid: 1, ppid: 0, ticks: 1_000, rss: 100 },
    { pid: 10, ppid: 1, ticks: 100, rss: 256 }, // the agent
    { pid: 11, ppid: 10, ticks: 300, rss: 512 }, // its runner
    { pid: 12, ppid: 11, ticks: 50, rss: 1_024 }, // a compiler the runner started
    { pid: 20, ppid: 1, ticks: 999, rss: 999 }, // another job's agent
  ];
  assert.deepEqual(treeUsage(procs, 10, { hz: 100, page: 4096 }), { cpuMs: 4_500, rssKb: 7_168, procs: 3 });
  assert.equal(treeUsage(procs, 99, { hz: 100, page: 4096 }), null);
  // cumulative CPU stays monotonic when a process drops out before its parent reaps it
  const u = new JobUsage();
  u.add(1, { cpuMs: 500, rssKb: 10, procs: 2 });
  u.add(2, { cpuMs: 300, rssKb: 30, procs: 1 });
  assert.deepEqual(u.toJSON(), { cpuMs: 500, peakRssKb: 30, peakProcs: 2, samples: [[1, 500, 10, 2], [2, 500, 30, 1]] });
  assert.deepEqual(u.unsent().length, 2);
  assert.deepEqual(u.unsent(), []);
});

test('usage: /proc has this process, with the CPU it used', { skip: process.platform !== 'linux' ? 'needs /proc' : false }, () => {
  for (const t = Date.now(); Date.now() - t < 50; );
  const me = readProcs().find(p => p.pid === process.pid);
  assert.ok(me && me.ticks > 0 && me.rss > 0 && me.ppid === process.ppid);
});

test('db command: a query as a table or JSON, every report on a small database, writes refused, --since', async () => {
  const f = join(tmp, 'cli.db');
  const db = openDb(f);
  db.exec(`INSERT INTO requests (server, id, requester, event, submitted_at, finished_at, state, items_total, items_cached, items_run) VALUES ('s', 'r1', 'ada', 'test', 0, 600000, 'done', 3, 1, 2);
    INSERT INTO jobs (server, id, created_for, family, host, cores, width, items, est_ms, needs, queued_at, started_at, ended_at, own_ms, cpu_ms, last_block_kind, last_block_why, end_kind)
      VALUES ('s', 'j2', 'r1', 'spec/native', 'uu', 2, 2, 3, 60000, '["timing"]', 0, 120000, 600000, 470000, 480000, 'cores', 'waiting for 2 cores on uu, free in about 9 s', 'done');
    INSERT INTO job_requests VALUES ('s', 'j2', 'r1', 0);
    INSERT INTO job_blocks VALUES ('s', 'j2', 1000, 'cores', 'waiting for 2 cores');
    INSERT INTO host_samples (server, host, at, load1, load5, load15, nproc, allotted, running, busy, busy_gate, gate_cpus, slots) VALUES ('s', 'uu', 130000, 2.5, 2, 1, 32, 2, 1, 3.5, 3, 24, 12);`);
  db.close();
  const ask = async (sql: string) => query(f, sql);
  // one 8-minute run on 2 cores that used 8 CPU-minutes: half the cores it was given
  assert.deepEqual((await ask('SELECT wait_ms, run_ms, prep_ms, given, used_cores, use FROM job_times')).rows, [[120000, 480000, 10000, 2, 1, 0.5]]);
  const text = await report(ask, null);
  for (const r of REPORTS) assert.ok(text.includes(r.title), r.title);
  assert.match(text, /spec\/native\s+uu\s+1\s+8\s+2/);
  // 2 of 12 slots given, 3 of 24 gate threads busy
  assert.match(text, /01-01 00:00\s+uu\s+17\s+13\s+2\s+12\s+3\s+24\s+0.5\s+2.5\s+1/);
  // a window after the only job: no hours, rather than every hour since 1970 with the old job in them
  assert.match(await report(ask, 3_600_000), /== Given and used cores by hour: [^\n]*\n\(none\)/);
  const md = await report(ask, null, true);
  assert.match(md, /^## Requests by event$/m);
  assert.match(md, /^\| event \| requests \|/m);
  assert.equal(table({ columns: ['a', 'bb'], rows: [[1, null], ['xyz', 2.345]], truncated: false }), 'a    bb\n---  ----\n1\nxyz  2.35');
  const out: string[] = [];
  const write = process.stdout.write;
  process.stdout.write = ((c: string) => (out.push(c), true)) as typeof process.stdout.write;
  try {
    assert.equal(await dbCommand(['SELECT', 'id, family', 'FROM jobs', '--file', f], {}), 0);
    assert.equal(await dbCommand(['SELECT count(*) AS n FROM items', '--json', '--file', f], {}), 0);
  } finally {
    process.stdout.write = write;
  }
  assert.equal(out[0], 'id  family\n--  -----------\nj2  spec/native\n');
  assert.deepEqual(JSON.parse(out[1]!), { columns: ['n'], rows: [[0]], truncated: false });
  await assert.rejects(dbCommand(['DELETE FROM jobs', '--file', f], {}), /readonly|read-only/i);
  assert.equal(since('2h', 10_000_000), 10_000_000 - 7_200_000);
  assert.equal(since('2026-12-08T00:00:00Z'), Date.parse('2026-12-08T00:00:00Z'));
  assert.throws(() => since('soon'), /not a duration/);
});

test('usage: the host\'s busy CPUs between two readings of /proc/stat, all and the gate\'s', () => {
  // cpuN user nice system idle iowait irq softirq steal guest guest_nice
  const a = parseCpuStat('cpu  0 0 0 0 0 0 0 0 0 0\ncpu0 100 0 0 100 0 0 0 0 0 0\ncpu1 0 0 0 200 0 0 0 0 0 0\ncpu2 50 0 50 100 0 0 0 0 0 0\nintr 1 2 3\n');
  assert.deepEqual(a.get(2), { busy: 100, total: 200 });
  const b = parseCpuStat('cpu0 200 0 0 100 0 0 0 0 0 0\ncpu1 0 0 0 250 50 0 0 0 0 0\ncpu2 100 0 75 125 0 0 0 0 0 0\n');
  const h = new HostCpu(cpuList('0,2'));
  assert.equal(h.sample(a), null);
  // cpu0 busy all 100 jiffies, cpu1 idle (iowait is not busy), cpu2 75 of 100
  assert.deepEqual(h.sample(b), { busy: 1.75, busyGate: 1.75, gateCpus: 2, cpus: 3 });
  assert.deepEqual(cpuList('0-3,16-17'), [0, 1, 2, 3, 16, 17]);
  assert.deepEqual(cpuList('5,21'), [5, 21]);
  if (process.platform === 'linux') assert.ok(readCpuTimes().size > 0);
});

test('db: a recorder that is not recording keeps nothing: a database that did not open, or recording stopped', () => {
  const queued = (r: Recorder) => (r as unknown as { queue: unknown[] }).queue.length;
  const off = new Recorder(tmp); // a directory: it does not open
  assert.equal(off.active, false);
  off.item('j1', { item: 'a', outcome: 'pass' }, 0);
  off.usage('j1', [{ at: 0, cpuMs: 1, rssKb: 1, procs: 1 }] as never);
  off.load('uu', 0, [1, 1, 1], 32, 2, 1);
  assert.equal(queued(off), 0);
  const on = new Recorder(join(tmp, 'stopped.db'));
  assert.equal(on.active, true);
  on.item('j1', { item: 'a', outcome: 'pass' }, 0);
  assert.equal(queued(on), 1);
  on.close(); // as five failures in a row do: what was queued is written, nothing more is kept
  assert.equal(queued(on), 0);
  on.load('uu', 0, [1, 1, 1], 32, 2, 1);
  assert.equal(queued(on), 0);
});

test('db: an idle server writes what arrives within a second, with no save to carry it', async () => {
  const dbFile = join(tmp, 'idle.db');
  const remote = new Remote({ hosts: [{ spec: { name: 'here', arch: 'x64', cores: 2 }, cpus: ['0', '1'] }], state: join(tmp, 'idle'), enforce: false, lostAfterMs: 60_000, db: dbFile });
  remote.attach('here', { send: () => {}, close: () => {} });
  remote.event('here', { ev: 'hello', jobs: [], nproc: 2 });
  try {
    await new Promise(r => setTimeout(r, 1_200)); // the hello's own save has passed
    const before = one(dbFile, 'SELECT count(*) FROM host_samples') as number;
    // nothing is submitted, so nothing saves: the load sample must reach the file by itself
    remote.event('here', { ev: 'load', load: [0.1, 0.1, 0.1], nproc: 2, at: Date.now(), busy: 0.2, busyGate: 0.1, gateCpus: 2, slots: 2 });
    await until('the sample written', () => one(dbFile, 'SELECT count(*) FROM host_samples') === before + 1, () => '', 5_000);
  } finally {
    await remote.close();
  }
});

test("item times: an elastic suite of one item per process starts its longest items first, as the database measured them (CTK-JS-010)", () => {
  const f = join(tmp, 'times.db');
  const r = new Recorder(f);
  const db = new DatabaseSync(f);
  const job = (id: string, family: string, arch: string, started: number) =>
    db.prepare('INSERT INTO jobs (server, id, family, variant, arch, started_at) VALUES (?, ?, ?, ?, ?, ?)').run('s', id, family, '', arch, started);
  job('j1', 'test/apps/js', 'x64', 1000);
  job('j2', 'test/apps/js', 'x64', 2000);
  job('j3', 'test/apps/js', 'arm64', 2000);
  job('j0', 'test/apps/js', 'x64', 10); // too old
  const item = (j: string, it: string, ms: number) => db.prepare('INSERT INTO items (server, job, item, outcome, ms) VALUES (?, ?, ?, ?, ?)').run('s', j, it, 'pass', ms);
  item('j1', 'checks-on/test/whole.test.ts', 300_000);
  item('j2', 'checks-on/test/whole.test.ts', 360_000);
  item('j2', 'checks-off/test/a.test.ts', 5_000);
  item('j2', 'checks-on/test/generic.test.ts', 400_000);
  item('j3', 'checks-off/test/a.test.ts', 900_000);
  item('j0', 'checks-off/test/b.test.ts', 999_000);
  const times = r.itemTimes('test/apps/js', '', 'x64', 500);
  assert.deepEqual(Object.fromEntries(times), { 'checks-on/test/whole.test.ts': 360_000, 'checks-off/test/a.test.ts': 5_000, 'checks-on/test/generic.test.ts': 400_000 });
  const listed = ['checks-off/test/a.test.ts', 'checks-off/test/b.test.ts', 'checks-on/test/generic.test.ts', 'checks-on/test/new.test.ts', 'checks-on/test/whole.test.ts'];
  // never measured first, in the lister's order; then the longest first
  assert.deepEqual(longestFirst(listed, times), ['checks-off/test/b.test.ts', 'checks-on/test/new.test.ts', 'checks-on/test/generic.test.ts', 'checks-on/test/whole.test.ts', 'checks-off/test/a.test.ts']);
  assert.deepEqual(longestFirst(listed, new Map()), listed);
  db.close();
  r.close();
  // a recorder that is not recording measured nothing: the listed order stays
  assert.deepEqual([...new Recorder(tmp).itemTimes('test/apps/js', '', 'x64', 0)], []);
});

test('an existing database gains the judgment table without inventing history', () => {
  const f = join(tmp, 'existing.db');
  const db = openDb(f);
  db.exec("DROP TABLE judgments; PRAGMA user_version = 4; INSERT INTO requests(server,id,verdict) VALUES ('old','r1','fail')");
  db.close();
  openDb(f).close();
  assert.deepEqual(rows(f, 'SELECT r.verdict,j.verdict FROM requests r LEFT JOIN judgments j ON j.server=r.server AND j.request=r.id'), [['fail', null]]);
});

test('a shared job reports only pending members, known failures pass by count and diagnostics stay advisory', async () => {
  const file = join(tmp, 'allowed.db');
  const remote = new Remote({
    hosts: [{ spec: { name: 'here', arch: 'x64', cores: 2 }, cpus: ['0', '1'] }],
    state: join(tmp, 'allowed'), enforce: false, db: file,
  });
  const started: string[] = [];
  remote.attach('here', { send: o => {
    const msg = o as { op: string; job: { id: string } };
    if (msg.op === 'start') started.push(msg.job.id);
  }, close: () => {} });
  const report = (item: string, outcome: string) => remote.event('here', { ev: 'item', id: started[started.length - 1], line: line(item, outcome) });
  const end = () => remote.event('here', { ev: 'end', id: started[started.length - 1], end: { exit: 0, signal: null, timedOut: false, ms: 1 } });
  try {
    remote.event('here', { ev: 'hello', jobs: [], nproc: 2 });
    const known = (items: string[]) => demand('corpus', items, { run: { tool: 'tools/gate', suite: { ...SUITE, failuresAllowed: 'a known issue' } } });
    const a = await remote.submit(spec('ada', [known(['bad', 'ok']), demand('diag', ['d'], { strength: 'diagnostic' }), demand('tail', ['last'])]));
    await until('corpus', () => started.length === 1);
    const b = await remote.submit(spec('bob', [known(['ok'])]));
    report('bad', 'fail');
    assert.equal(remote.status(a.id).progress?.observed, 1);
    assert.equal(remote.status(b.id).progress?.observed, 0);
    report('ok', 'pass');
    assert.equal(remote.status(b.id).progress?.observed, 1);
    end();
    await until('diagnostic', () => started.length === 2);
    assert.deepEqual(remote.status(a.id).progress?.findings, []);
    report('d', 'fail');
    end();
    await until('tail', () => started.length === 3);
    assert.deepEqual(remote.status(a.id).progress?.findings, []);
    report('last', 'pass');
    end();
    const v = await remote.report(a.id);
    assert.equal(v.verdict, 'fail');
    remote.save();
    assert.deepEqual(rows(file, `SELECT r.verdict,j.verdict FROM requests r JOIN judgments j ON j.server=r.server AND j.request=r.id WHERE r.id='${a.id}'`), [['fail', 'pass']]);
  } finally {
    await remote.close();
  }
});
