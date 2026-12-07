// Records, verdicts and the node:test reporter's counting.

import assert from 'node:assert/strict';
import test from 'node:test';
import { parseRunnerRecords } from '../records.ts';
import { checksMode, recordOf } from '../reporter.ts';
import type { JobResult, Suite } from '../types.ts';
import { judge, mergeRecords, minimum } from '../verdict.ts';

const suite = (over: Partial<Suite> = {}): Suite => ({
  name: 'spec/native',
  what: 'x',
  cwd: '.',
  argv: [],
  report: 'records',
  arch: ['x64', 'arm64'],
  jobs: 1,
  minutes: 1,
  timeout: 1,
  workspaces: ['apps/wasm'],
  expect: { v1: { min: 10 }, v2: { min: 20 } },
  tiers: ['full'],
  ...over,
});
const job = (over: Partial<JobResult> = {}): JobResult => ({
  suite: 'spec/native',
  exit: 0,
  signal: null,
  timedOut: false,
  ms: 1000,
  log: '/l.log',
  records: [
    { key: 'v1', passed: 10, failed: 0, skipped: 3 },
    { key: 'v2', passed: 21, failed: 0, skipped: 0 },
  ],
  ...over,
});
const bad = (s: Suite, j: JobResult, arch: 'x64' | 'arm64' = 'x64') => judge(s, 'uu', arch, j).verdicts.filter(v => !v.ok).map(v => v.message);

test('records: one document, one per line, and what is not records', () => {
  const doc = { schema: 'ctk-records/1', runner: 't', records: [{ key: 'a', passed: 1, failed: 0, skipped: 0 }] };
  assert.deepEqual(parseRunnerRecords(JSON.stringify(doc), 'f'), [{ key: 'a', passed: 1, failed: 0, skipped: 0 }]);
  const two = `${JSON.stringify(doc)}\n${JSON.stringify({ ...doc, records: [{ key: 'b', passed: 2, failed: 1, skipped: 0, detail: { x: 1 } }] })}\n`;
  assert.deepEqual(
    parseRunnerRecords(two, 'f').map(r => r.key),
    ['a', 'b'],
  );
  assert.throws(() => parseRunnerRecords('', 'f'), /f: empty/);
  assert.throws(() => parseRunnerRecords('{"schema":"other","records":[]}', 'f'), /not a ctk-records\/1 document/);
  assert.throws(() => parseRunnerRecords('{"schema":"ctk-records/1","records":[{"key":"a","passed":"many"}]}', 'f'), /record a: passed is not a count/);
  assert.throws(() => parseRunnerRecords('{"schema":"ctk-records/1","records":[{"passed":1}]}', 'f'), /record 0 has no key/);
  assert.throws(() => parseRunnerRecords(`${JSON.stringify(doc)}\nnot json\n`, 'f'), /line 2 is not JSON/);
});

test('verdicts: expected counts reached, skips reported, a higher count passes with a hint', () => {
  const r = judge(suite(), 'uu', 'x64', job());
  assert.deepEqual(r.verdicts.filter(v => !v.ok), []);
  assert.deepEqual(
    r.records.map(x => [x.key, x.runnerKey, x.passed, x.skipped]),
    [
      ['spec/native/v1', 'v1', 10, 3],
      ['spec/native/v2', 'v2', 21, 0],
    ],
  );
  assert.match(r.verdicts.find(v => v.key === 'spec/native/v1')!.message, /10 passed, 3 skipped/);
  assert.match(r.verdicts.find(v => v.key === 'spec/native/v2')!.message, /expected 20: raise it/);
});

test('verdicts: a missing record, a count below expectation and a failure each fail', () => {
  assert.deepEqual(bad(suite(), job({ records: [{ key: 'v1', passed: 10, failed: 0, skipped: 0 }] })), ['spec/native/v2 on uu: no record (expected at least 20 passed)']);
  assert.deepEqual(bad(suite(), job({ records: [{ key: 'v1', passed: 9, failed: 0, skipped: 0 }, { key: 'v2', passed: 20, failed: 0, skipped: 0 }] })), [
    'spec/native/v1 on uu: 9 passed, expected at least 10',
  ]);
  assert.deepEqual(bad(suite(), job({ records: [{ key: 'v1', passed: 10, failed: 2, skipped: 0 }, { key: 'v2', passed: 20, failed: 0, skipped: 0 }] })), [
    'spec/native/v1 on uu: 2 failed (10 passed)',
  ]);
  // a record nobody expects fails on a failure too
  assert.equal(bad(suite(), job({ records: [...job().records!, { key: 'v3', passed: 1, failed: 1, skipped: 0 }] })).length, 1);
  // a corpus: failures allowed, the count is the gate
  const corpus = suite({ failuresAllowed: 'known', expect: { v1: { min: 10 } } });
  assert.deepEqual(bad(corpus, job({ records: [{ key: 'v1', passed: 10, failed: 4, skipped: 0 }] })), []);
  assert.equal(bad(corpus, job({ records: [{ key: 'v1', passed: 9, failed: 5, skipped: 0 }] })).length, 1);
});

test('verdicts: a dead runner never passes, whatever its exit status', () => {
  const dead = bad(suite(), job({ exit: 1, records: null, error: 'the runner wrote no records to r.json', tail: ['Error: boom'] }));
  assert.match(dead[0]!, /spec\/native on uu: exited 1; log \/l.log\n {4}Error: boom/);
  assert.match(dead[1]!, /no records \(the runner wrote no records/);
  assert.match(dead[2]!, /spec\/native\/v1 on uu: no record/);
  assert.equal(dead.length, 4);
  // exit 0 without records fails too
  assert.ok(bad(suite(), job({ records: null, error: 'the runner wrote no records to r.json' })).some(m => /no records/.test(m)));
  // records, but a non-zero exit: the exit fails it
  assert.deepEqual(bad(suite(), job({ exit: 1 })), ['spec/native on uu: exited 1; log /l.log']);
  assert.match(bad(suite(), job({ exit: null, signal: 'SIGKILL', timedOut: true, records: null, ms: 61000 }))[0]!, /timed out after 61 s \(its process group was killed\)/);
  assert.match(bad(suite(), job({ exit: null, records: null, error: 'missing data: /x' }))[0]!, /missing data: \/x/);
});

test('verdicts: minimums by architecture; a type-check reports through its exit status', () => {
  const s = suite({ expect: { v1: { min: { x64: 10, arm64: 12 } } } });
  assert.equal(minimum(s.expect['v1']!, 'arm64'), 12);
  assert.deepEqual(bad(s, job(), 'x64'), []);
  assert.deepEqual(bad(s, job(), 'arm64'), ['spec/native/v1 on uu: 10 passed, expected at least 12; 3 skipped'.replace('; 3 skipped', ', 3 skipped')]);
  const tc = suite({ name: 'typecheck/x', report: 'exit', expect: { ok: { min: 1 } } });
  assert.deepEqual(bad(tc, job({ records: null })), []);
  assert.deepEqual(bad(tc, job({ exit: 2, records: null })), ['typecheck/x on uu: exited 2; log /l.log', 'typecheck/x/ok on uu: 0 passed, expected at least 1; 1 failed']);
});

test('records of one key are summed (two node --test runs in one checks mode)', () => {
  assert.deepEqual(
    mergeRecords([
      { key: 'a', passed: 1, failed: 0, skipped: 1 },
      { key: 'a', passed: 2, failed: 1, skipped: 0 },
    ]),
    [{ key: 'a', passed: 3, failed: 1, skipped: 1 }],
  );
});

test('reporter: counts as node counts (suites are not tests; skip, todo and cancel apart); the checks mode', async () => {
  async function* events() {
    const f = '/w/test/a.test.ts';
    yield { type: 'test:pass', data: { file: f, details: { type: 'test' } } };
    yield { type: 'test:pass', data: { file: f, skip: true, details: { type: 'test' } } };
    yield { type: 'test:pass', data: { file: f, todo: true, details: { type: 'test' } } };
    yield { type: 'test:pass', data: { file: f, details: { type: 'suite' } } };
    yield { type: 'test:fail', data: { file: '/w/test/b.test.ts', details: { type: 'test', error: { failureType: 'testCodeFailure' } } } };
    yield { type: 'test:fail', data: { file: '/w/test/b.test.ts', details: { type: 'test', error: { failureType: 'cancelledByParent' } } } };
  }
  const r = await recordOf(events(), '/w', { TK_CHECKS: '1' });
  assert.deepEqual([r.key, r.passed, r.failed, r.skipped], ['checks-on', 1, 2, 2]);
  assert.deepEqual(r.detail.files, { 'test/a.test.ts': { passed: 1, failed: 0, skipped: 2 }, 'test/b.test.ts': { passed: 0, failed: 2, skipped: 0 } });
  // node's own summary wins when there is one
  async function* withSummary() {
    yield* events();
    yield { type: 'test:summary', data: { counts: { passed: 7, failed: 0, cancelled: 0, skipped: 1, todo: 0 } } };
  }
  const s = await recordOf(withSummary(), '/w', {});
  assert.deepEqual([s.key, s.passed, s.failed, s.skipped], ['checks-off', 7, 0, 1]);
  for (const [v, mode] of [['0', 'checks-off'], ['false', 'checks-off'], ['', 'checks-off'], ['1', 'checks-on'], ['yes', 'checks-on']] as const)
    assert.equal(checksMode({ TK_CHECKS: v }), mode);
});
