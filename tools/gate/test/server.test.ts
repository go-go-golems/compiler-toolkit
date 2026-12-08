// server.test.ts — the scheduler behind a socket: a client may leave and another pick the request up.

import assert from 'node:assert/strict';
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
