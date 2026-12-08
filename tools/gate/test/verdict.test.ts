// Records, verdicts and the node:test reporter's counting.

import assert from 'node:assert/strict';
import test from 'node:test';
import { parseItems, sumItems } from '../records.ts';
import { checksMode, fileLines } from '../reporter.ts';
import type { JobResult, Suite } from '../types.ts';
import { judge, minimum } from '../verdict.ts';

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

const line = (o: object) => `${JSON.stringify({ schema: 'ctk-records/2', ms: 1, ...o })}\n`;

test('item records: summed per key, counts from the outcome or the line, a cut last line left out', () => {
  const text =
    line({ item: 'v1/a', key: 'v1', outcome: 'pass', passed: 95, failed: 0, skipped: 3 }) +
    line({ item: 'native/1', key: 'native', outcome: 'pass' }) +
    line({ item: 'native/2', key: 'native', outcome: 'timeout', error: 'timeout\nmore' }) +
    line({ item: 'native/3', key: 'native', outcome: 'skip' }) +
    line({ item: 'native/4', key: 'native', outcome: 'not-run' }) +
    line({ item: 'v1/b', key: 'v1', outcome: 'fail', passed: 5, failed: 2, error: 'x: wrong' }) +
    '{"schema":"ctk-records/2","item":"native/5"'; // the job was stopped while writing it
  const items = parseItems(text, 'f');
  assert.equal(items.length, 6);
  assert.deepEqual(
    sumItems(items).map(r => [r.key, r.passed, r.failed, r.skipped, r.detail]),
    [
      ['v1', 100, 2, 3, { items: 2, failing: ['v1/b: fail: x: wrong'], notRun: [] }],
      ['native', 1, 1, 1, { items: 4, failing: ['native/2: timeout: timeout'], notRun: ['native/4'] }],
    ],
  );
  assert.deepEqual(parseItems('', 'f'), []);
  assert.throws(() => parseItems('not json\n', 'f'), /f:1: not JSON/);
  assert.throws(() => parseItems('{"schema":"ctk-records/1","records":[]}\n', 'f'), /f:1: not a ctk-records\/2 line/);
  assert.throws(() => parseItems(line({ key: 'a', outcome: 'pass' }), 'f'), /f:1: no item/);
  assert.throws(() => parseItems(line({ item: 'i', outcome: 'pass' }), 'f'), /item i has no key/);
  assert.throws(() => parseItems(line({ item: 'i', key: 'a', outcome: 'ok' }), 'f'), /outcome "ok" is not one of/);
  assert.throws(() => parseItems(line({ item: 'i', key: 'a', outcome: 'pass', passed: 'many' }), 'f'), /passed is not a count/);
  assert.throws(() => parseItems(line({ item: 'i', key: 'a', outcome: 'pass' }).repeat(2), 'f'), /f:2: item i is reported twice/);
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
  assert.match(r.verdicts.find(v => v.key === 'spec/native/v2')!.message, /expected 20: raise the suite's expect in \.gate\.d\//);
});

test('verdicts: a missing record, a count below expectation and a failure each fail', () => {
  assert.deepEqual(bad(suite(), job({ records: [{ key: 'v1', passed: 10, failed: 0, skipped: 0 }] })), ['spec/native/v2 on uu: no record with key "v2" (expected at least 20 passed); the records have keys: v1']);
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
  assert.deepEqual(dead, [
    'spec/native on uu: exited 1, and no records (the runner wrote no records to r.json); expected spec/native/v1, spec/native/v2; log /l.log\n    Error: boom',
  ]);
  // exit 0 without records fails too
  assert.match(bad(suite(), job({ records: null, error: 'the runner wrote no records to r.json' }))[0]!, /exited 0, and no records/);
  // records, but a non-zero exit: the exit fails it
  assert.deepEqual(bad(suite(), job({ exit: 1 })), ['spec/native on uu: exited 1; log /l.log']);
  assert.match(bad(suite(), job({ exit: null, signal: 'SIGKILL', timedOut: true, records: null, ms: 61000 }))[0]!, /timed out after 61 s \(its process group was killed\), and no records/);
  assert.match(bad(suite(), job({ exit: null, records: null, error: 'missing data: /x' }))[0]!, /spec\/native on uu: not run: missing data: \/x; expected/);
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
  // no file summaries (files that did not load): a line per file from its events, at the end
  const r = await fileLines(events(), undefined, '/w', { TK_CHECKS: '1' });
  assert.deepEqual(
    r.map(l => [l.item, l.key, l.outcome, l.passed, l.failed, l.skipped]),
    [
      ['checks-on/test/a.test.ts', 'checks-on', 'pass', 1, 0, 2],
      ['checks-on/test/b.test.ts', 'checks-on', 'fail', 0, 2, 0],
    ],
  );
  // node's summary of a file wins, and its line comes as the file ends
  async function* withSummary() {
    yield* events();
    yield { type: 'test:summary', data: { file: '/w/test/a.test.ts', counts: { passed: 7, failed: 0, cancelled: 0, skipped: 1, todo: 0 } } };
    yield { type: 'test:summary', data: { counts: { passed: 7, failed: 2, cancelled: 0, skipped: 1, todo: 0 } } };
  }
  const seen: string[] = [];
  const s = await fileLines(withSummary(), l => seen.push(l.item), '/w', {});
  assert.deepEqual(
    s.map(l => [l.item, l.passed, l.failed, l.skipped]),
    [
      ['checks-off/test/a.test.ts', 7, 0, 1],
      ['checks-off/test/b.test.ts', 0, 2, 0],
    ],
  );
  assert.deepEqual(seen, ['checks-off/test/a.test.ts', 'checks-off/test/b.test.ts']);
  for (const [v, mode] of [['0', 'checks-off'], ['false', 'checks-off'], ['', 'checks-off'], ['1', 'checks-on'], ['yes', 'checks-on']] as const)
    assert.equal(checksMode({ TK_CHECKS: v }), mode);
});

test('verdicts: an expected key with no record names the key and the keys the records have (CTK-033 C6)', () => {
  // D's spec/native-eh: expectations keyed by script name, records by the runner's suite word
  const s = suite({ name: 'spec/native-eh', expect: { tag: { min: 6 } } });
  assert.deepEqual(bad(s, job({ records: [{ key: 'eh', passed: 98, failed: 0, skipped: 0 }] })), ['spec/native-eh/tag on uu: no record with key "tag" (expected at least 6 passed); the records have keys: eh']);
  assert.match(bad(s, job({ records: [] }))[0]!, /no record with key "tag" \(expected at least 6 passed\); the runner wrote no records/);
});

test('a demand run whole whose runner wrote no records did not report: the first error line of its job, never `suite 0 (1 failed)` (CTK-035 item 1)', async () => {
  const { judgeDemand, renderVerdict } = await import('../src/verdict.ts');
  const s = suite({ name: 'test/apps/c', expect: { 'checks-off': { min: 10 }, 'checks-on': { min: 10 } } });
  const tsc = "src/wasm.ts(41,7): error TS2741: Property 'tags' is missing in type '{ types: never[]; }' but required in type 'WasmModule'.";
  const d = {
    family: 'test/apps/c', variant: '', arch: 'x64', suite: 'test/apps/c', submitted: s, strength: 'required', items: 1,
    lines: [{ schema: 'ctk-records/2', item: 'test/apps/c', key: 'suite', outcome: 'fail', ms: 9, error: 'test/apps/c on uu: exited 1, and no records (the runner wrote no item records to /j/inner.jsonl); expected …' }],
    jobs: [{ id: 'j1196', host: 'uu', dir: 'gated/jobs/ab-j1196', exit: 1, signal: null, timedOut: false, ms: 9, firstError: tsc }],
  };
  const v = judgeDemand(d, [], { uu: '~/ctk-uu' });
  assert.deepEqual(v.unreported, { items: 1, whole: true, jobs: [{ id: 'j1196', how: 'exited 1', line: tsc }] });
  assert.deepEqual(v.verdicts.filter(x => !x.ok).map(x => x.message), [`test/apps/c on uu: exited 1, and no records (${tsc}); expected test/apps/c/checks-off, test/apps/c/checks-on; log uu:~/ctk-uu/gated/jobs/ab-j1196/log`]);
  const text = renderVerdict([v]);
  assert.match(text[0]!, new RegExp(`^FAIL  test/apps/c @x64 +uu +did not report: exited 1: src/wasm\\.ts\\(41,7\\): error TS2741`));
  assert.ok(!text.some(l => /suite 0|no record with key/.test(l)), text.join('\n'));
  // a type-check reports through its exit status: its line always carries records, and its failure is a failure
  const tc = suite({ name: 'typecheck/x', report: 'exit', expect: { ok: { min: 1 } } });
  const t = judgeDemand({ ...d, family: 'typecheck/x', suite: 'typecheck/x', submitted: tc, lines: [{ schema: 'ctk-records/2', item: 'typecheck/x', key: 'suite', outcome: 'fail', ms: 9, records: [{ key: 'ok', passed: 0, failed: 1, skipped: 0 }] }] }, []);
  assert.equal(t.unreported, undefined);
  assert.match(renderVerdict([t])[0]!, /ok 0 \(1 failed\)/);
});
