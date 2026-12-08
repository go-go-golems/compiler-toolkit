// One end-to-end run of the quick tier on this repository, in place: the real suites, agent and reporter, for a change
// to one leaf workspace (apps/typed: its own npm test, nothing else depends on it). Its host keeps its locks in a
// directory of the test's own; inside a gate run (CTK_GATE_SLOT) it shares that run's slot.

import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import test, { after } from 'node:test';
import { fileURLToPath } from 'node:url';
import { runGate } from '../gate.ts';
import { HOSTS } from '../hosts.ts';
import { summary } from '../report.ts';
import { coresAllowed } from './helpers.ts';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const tmp = mkdtempSync(join(tmpdir(), 'ctk-gate-e2e-'));
after(() => rmSync(tmp, { recursive: true, force: true }));

test('quick, end to end: a change to apps/typed runs its tests and passes', async () => {
  const laptop = { ...HOSTS['laptop']!, root: join(tmp, 'host'), cores: coresAllowed().slice(0, 4) };
  // only apps/typed's tests (the quick tier would add check/ticket-references, which reads every workspace's code: the
  // gate's own tests declare apps/typed and the toolkit as their inputs, suites.ts)
  const run = await runGate({ repo: REPO, tier: 'quick', changed: ['apps/typed/src/index.ts'], only: ['test/apps/typed'], hosts: { laptop }, out: join(tmp, 'out'), noCache: true });
  assert.equal(run.verdict, 'pass', summary(run));
  assert.deepEqual(
    run.jobs.map(j => j.suite),
    ['test/apps/typed'],
  );
  const r = run.records.find(x => x.key === 'test/apps/typed/checks-off')!;
  assert.ok(r.passed >= 35 && r.failed === 0, JSON.stringify(r));
  // one item per test file
  assert.ok((r.detail!['items'] as number) > 1, JSON.stringify(r.detail));
  assert.match(summary(run), /gate quick: PASS: 1 jobs on laptop/);
});

test('--hosts leaves out the suites of the other architectures without failing; without it they fail', async () => {
  const dry = await runGate({ repo: REPO, tier: 'full', hostNames: ['bling'], dryRun: true, out: join(tmp, 'out') });
  assert.deepEqual(dry.notRun, []);
  assert.ok(dry.leftOut!.length > 10 && dry.leftOut!.every(l => l.arch === 'x64'));
  const noArm = { laptop: HOSTS['laptop']!, uu: HOSTS['uu']! };
  const missing = await runGate({ repo: REPO, tier: 'full', hosts: noArm, dryRun: true, out: join(tmp, 'out') });
  assert.deepEqual(missing.notRun.map(n => n.suite).sort(), ['bench', 'spec/native', 'spec/native-checked', 'spec/rt-native', 'test/apps/wasm']);
  assert.equal(missing.verdict, 'fail');
});
