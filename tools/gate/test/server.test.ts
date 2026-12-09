// server.test.ts — the scheduler behind a socket: a client may leave and another pick the request up.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { connect } from '../src/client.ts';
import { Local } from '../src/local.ts';
import { Server } from '../src/server.ts';
import { demand, items } from './sched-helpers.ts';

const WORKER = fileURLToPath(new URL('./fixtures/worker.mjs', import.meta.url));

test('a request outlives the client that submitted it; another client waits for it and gets the verdict', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'gated-test-'));
  const server = new Server(new Local({ command: () => ({ argv: [process.execPath, WORKER, '10'] }), host: { name: 'here', arch: 'x64', cores: 2 } }), join(dir, 'sock'));
  await server.listen();
  try {
    const first = await connect(join(dir, 'sock'));
    const id = await first.submit({ requester: 'ada', task: 't', event: 'test', tree: 'T', demands: [demand('suite', items(30), { fixedMs: 50, perItemMs: 10, cores: 1 })] });
    const blocked = await first.submit({ requester: 'bo', task: 'u', event: 'pr', tree: 'U', demands: [demand('wide', items(2), { fixedMs: 50, perItemMs: 10, cores: 2, inputs: 'u' })] });
    assert.match((await first.explain(blocked)).join('\n'), /wide @x64, 2 items: queued .* waiting for 2 cores on here/);
    first.close(); // the agent's session ends

    const second = await connect(join(dir, 'sock'));
    assert.equal((await second.status(id)).state, 'active');
    const [a, b] = await Promise.all([second.wait(id), second.wait(blocked)]);
    assert.deepEqual([a.verdict, a.items.run, b.verdict], ['pass', 30, 'pass']);
    assert.deepEqual((await second.hosts()).map(h => (h as { name: string }).name), ['here']);
    await assert.rejects(second.status('r999'), /no request r999/);
    second.close();
  } finally {
    await server.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a client that disconnects while the server answers does not take the server down (the EPIPE crash of 2026-12-09)', async () => {
  // In a child process, so that the crash, an unhandled 'error' that readline re-emits from the socket, ends that
  // process and not the test runner: a server; a raw client that sends a thousand requests and closes its socket
  // without reading the answers; then an ordinary client that must still get an answer from the same server.
  const dir = mkdtempSync(join(tmpdir(), 'gated-epipe-'));
  const src = (f: string) => JSON.stringify(fileURLToPath(new URL(f, import.meta.url)));
  const script = `import { connect as raw } from 'node:net';
import { connect } from ${src('../src/client.ts')};
import { Local } from ${src('../src/local.ts')};
import { Server } from ${src('../src/server.ts')};
const sock = ${JSON.stringify(join(dir, 'sock'))};
const server = new Server(new Local({ command: () => ({ argv: [process.execPath, '-e', ''] }), host: { name: 'here', arch: 'x64', cores: 1 } }), sock);
await server.listen();
for (let round = 0; round < 5; round++) {
  const s = raw(sock);
  await new Promise(ok => s.once('connect', ok));
  s.write('{"op":"hosts","re":1}\\n'.repeat(1000));
  s.destroy();
  await new Promise(ok => setTimeout(ok, 50));
}
const c = await connect(sock);
const hosts = await c.hosts();
c.close();
await server.close();
console.log(JSON.stringify(hosts.map(h => h.name)));`;
  try {
    const r = spawnSync(process.execPath, ['--input-type=module', '-e', script], { encoding: 'utf8', timeout: 60_000 });
    assert.equal(r.status, 0, `the server's process ended with ${r.status}: ${r.stderr.split('\n').slice(0, 12).join('\n')}`);
    assert.deepEqual(JSON.parse(r.stdout.trim().split('\n').pop()!), ['here']);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a server names the gate code it runs, and every request it takes records that code, whatever the client sent (CTK-033 B4)', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'gated-test-'));
  const X = 'c0de'.repeat(16);
  const server = new Server(new Local({ command: () => ({ argv: [process.execPath, WORKER, '10'] }), host: { name: 'here', arch: 'x64', cores: 2 } }), join(dir, 'sock'), { code: X });
  await server.listen();
  try {
    const c = await connect(join(dir, 'sock'));
    assert.equal(await c.serverCode(), X);
    const id = await c.submit({ requester: 'ada', task: 't', event: 'test', tree: 'T', serverCode: 'forged', demands: [demand('suite', items(2), { fixedMs: 10, perItemMs: 5, cores: 1 })] });
    assert.equal((await c.status(id)).serverCode, X);
    assert.equal((await c.wait(id)).serverCode, X);
    c.close();
  } finally {
    await server.close();
  }
  // a server that does not know its code (constructed without one) says null, and records nothing
  const plain = new Server(new Local({ command: () => ({ argv: [process.execPath, WORKER, '10'] }), host: { name: 'here', arch: 'x64', cores: 2 } }), join(dir, 'sock2'));
  await plain.listen();
  try {
    const c = await connect(join(dir, 'sock2'));
    assert.equal(await c.serverCode(), null);
    const id = await c.submit({ requester: 'ada', task: 't', event: 'test', tree: 'T', serverCode: 'forged', demands: [demand('suite', items(2), { fixedMs: 10, perItemMs: 5, cores: 1 })] });
    assert.equal((await c.status(id)).serverCode, undefined);
    c.close();
  } finally {
    await plain.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('requests lists one requester\'s (or worktree\'s) requests when asked, everyone\'s otherwise (CTK-033 C8)', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'gated-test-'));
  const server = new Server(new Local({ command: () => ({ argv: [process.execPath, WORKER, '10'] }), host: { name: 'here', arch: 'x64', cores: 2 } }), join(dir, 'sock'));
  await server.listen();
  try {
    const c = await connect(join(dir, 'sock'));
    const spec = (requester: string, worktree?: string) => ({ requester, task: 't', event: 'test' as const, tree: 'T', ...(worktree ? { source: { head: 'abc1234', dirty: false, branch: 'b', worktree } } : {}), demands: [demand('suite', items(2), { fixedMs: 10, perItemMs: 5, cores: 1 })] });
    const ada = await c.submit(spec('ada', '/w/ada'));
    const bo = await c.submit(spec('bo', '/w/bo'));
    const alias = await c.submit(spec('ada-2', '/w/ada'));
    await Promise.all([ada, bo, alias].map(id => c.wait(id)));
    const ids = async (f?: { requester?: string; worktree?: string }) => (await c.requests(f)).map(v => v.id).sort();
    assert.deepEqual(await ids({ requester: 'ada', worktree: '/w/ada' }), [ada, alias].sort());
    assert.deepEqual(await ids({ requester: 'bo' }), [bo]);
    assert.deepEqual(await ids(), [ada, bo, alias].sort());
    c.close();
  } finally {
    await server.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('cancel: another requester\'s request from another worktree is refused unless --force; one\'s own is cancelled as before; every cancel is logged with who asked (CTK-033 §8.3)', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'gated-test-'));
  const lines: string[] = [];
  const server = new Server(new Local({ command: () => ({ argv: [process.execPath, WORKER, '10'] }), host: { name: 'here', arch: 'x64', cores: 1 } }), join(dir, 'sock'), { log: l => lines.push(l) });
  await server.listen();
  try {
    const c = await connect(join(dir, 'sock'));
    const spec = (requester: string, worktree: string, task: string) => ({ requester, task, event: 'test' as const, tree: 'T', source: { head: 'abc1234', dirty: false, branch: 'b', worktree }, demands: [demand('suite', items(50), { fixedMs: 10_000, perItemMs: 1_000, cores: 1, inputs: task })] });
    const adas = await c.submit(spec('ada', '/w/ada', 'one'));
    const bo = { requester: 'bo', worktree: '/w/bo' };
    await assert.rejects(c.cancel(adas, { by: bo }), { message: `${adas} is ada's, from worktree /w/ada, not yours (bo, worktree /w/bo): npm run gate -- cancel ${adas} --force cancels it anyway` });
    assert.equal((await c.status(adas)).state, 'active');
    assert.ok(lines.includes(`cancel ${adas} by bo (worktree /w/bo): refused, the request is ada's, from worktree /w/ada`), lines.join('\n'));
    await c.cancel(adas, { by: bo, force: true });
    assert.equal((await c.status(adas)).state, 'cancelled');
    assert.ok(lines.includes(`cancel ${adas} by bo (worktree /w/bo) with --force: the request was ada's, from worktree /w/ada`), lines.join('\n'));
    // one's own: by requester name, or from the same worktree under another name
    const own = await c.submit(spec('ada', '/w/ada', 'two'));
    await c.cancel(own, { by: { requester: 'ada', worktree: '/elsewhere' } });
    const alias = await c.submit(spec('ada-2', '/w/ada', 'three'));
    await c.cancel(alias, { by: { requester: 'ada', worktree: '/w/ada' } });
    assert.deepEqual([(await c.status(own)).state, (await c.status(alias)).state], ['cancelled', 'cancelled']);
    assert.ok(lines.includes(`cancel ${alias} by ada (worktree /w/ada): the request was ada-2's, from worktree /w/ada`), lines.join('\n'));
    c.close();
  } finally {
    await server.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('job: a job id stands for the request that has its outcomes, the asker\'s own first, else the one it was made for (CTK-035 item 3)', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'gated-test-'));
  const server = new Server(new Local({ command: () => ({ argv: [process.execPath, WORKER, '20'] }), host: { name: 'here', arch: 'x64', cores: 1 } }), join(dir, 'sock'));
  await server.listen();
  try {
    const c = await connect(join(dir, 'sock'));
    const spec = (requester: string, worktree: string) => ({ requester, task: requester, event: 'test' as const, tree: 'T', source: { head: 'abc1234', dirty: false, branch: 'b', worktree }, demands: [demand('suite', items(5), { fixedMs: 10, perItemMs: 20, cores: 1 })] });
    const ada = await c.submit(spec('ada', '/w/ada'));
    // bo asks for the same work while ada's job runs: it waits for that job, which gives both their outcomes
    const bo = await c.submit(spec('bo', '/w/bo'));
    await Promise.all([c.wait(ada), c.wait(bo)]);
    const job = (await c.ledger(ada))[0]!.job!;
    assert.equal((await c.ledger(bo))[0]!.job, job, 'bo shared ada\'s job');
    assert.deepEqual(await c.job(job, { requester: 'bo', worktree: '/w/bo' }), { request: bo, requests: [ada, bo] });
    assert.deepEqual(await c.job(job, { requester: 'cy', worktree: '/w/cy' }), { request: ada, requests: [ada, bo] });
    await assert.rejects(c.job('j999'), /no job j999 \(the server keeps a job two days/);
    // a job still running has no outcomes yet: its request is named
    const later = await c.submit({ ...spec('ada', '/w/ada'), task: 'later', demands: [demand('slow', items(50), { fixedMs: 10, perItemMs: 20, cores: 1, inputs: 'later' })] });
    const running = (await c.ledger(later))[0]!;
    const queued = [...((server.local.sched.jobs as Map<string, { id: string; createdFor: string }>).values())].find(j => j.createdFor === later)!.id;
    assert.equal(running.job, undefined);
    await assert.rejects(c.job(queued), new RegExp(`${queued} has no outcomes yet \\((queued|running)\\): its request is ${later}`));
    await c.cancel(later);
    c.close();
  } finally {
    await server.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a submission\'s answer carries its items and when it is expected to end; estimate answers for an active request (CTK-035 item 5)', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'gated-test-'));
  const server = new Server(new Local({ command: () => ({ argv: [process.execPath, WORKER, '20'] }), host: { name: 'here', arch: 'x64', cores: 1 } }), join(dir, 'sock'));
  await server.listen();
  try {
    const c = await connect(join(dir, 'sock'));
    const s = await c.submitNoted({ requester: 'ada', task: 't', event: 'test', tree: 'T', demands: [demand('suite', items(30), { fixedMs: 60_000, perItemMs: 6_000, cores: 1 })] });
    assert.equal(s.items, 30);
    const eta = s.eta as { remainingMs: number; configured: string[] };
    assert.ok(eta.remainingMs > 200_000 && eta.remainingMs <= 240_000, JSON.stringify(eta));
    assert.deepEqual(eta.configured, ['suite @x64']);
    const now = (await c.estimate(s.id)) as { remainingMs: number };
    assert.ok(now.remainingMs <= eta.remainingMs, JSON.stringify(now));
    await c.cancel(s.id);
    assert.equal(await c.estimate(s.id), null, 'an ended request has no estimate');
    c.close();
  } finally {
    await server.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('requests by tree: every request on it, anyone\'s, ended or not, more than ten; `every`: all of a requester\'s ended ones; the selection is kept (CTK-035 item 6)', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'gated-test-'));
  const server = new Server(new Local({ command: () => ({ argv: ['sleep', '30'] }), host: { name: 'here', arch: 'x64', cores: 1 } }), join(dir, 'sock'));
  await server.listen();
  try {
    const c = await connect(join(dir, 'sock'));
    const ids: string[] = [];
    for (let k = 0; k < 12; k++) {
      const id = await c.submit({ requester: k % 2 ? 'ada' : 'bo', task: `t${k}`, event: 'test', tree: 'T', demands: [demand('f', items(2), { inputs: `i${k}` })], ...(k === 0 ? { selection: { suites: ['f'] } } : {}) });
      await c.cancel(id);
      ids.push(id);
    }
    const other = await c.submit({ requester: 'ada', task: 'u', event: 'test', tree: 'U', demands: [demand('g', items(2))] });
    const onT = await c.requests({ tree: 'T' });
    assert.deepEqual(onT.map(v => v.id), ids);
    assert.deepEqual(onT[0]!.selection, { suites: ['f'] });
    assert.ok(!onT.some(v => v.id === other));
    // a requester's: the active ones and the last ten ended, or every ended one
    assert.equal((await c.requests({ requester: 'ada' })).length, 1 + 6);
    assert.equal((await c.requests({ requester: 'bo', every: true })).length, 6);
    await c.cancel(other);
    c.close();
  } finally {
    await server.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
