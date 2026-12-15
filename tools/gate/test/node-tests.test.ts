// node-tests.test.ts — the workspace test runner (node-tests.ts, CTK-JS-010): reading a test script, listing the items
// (`<mode>/<file>`), running exactly GATED_ITEMS through the reporter, the counts per mode, a failing file named by its
// file and mode in the verdict, and this repository's scripts against its test suites.

import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { commands, filesOf, listTestItems, parseTestScript, splitItem, testScript } from '../node-tests.ts';
import { parseItems, sumItems } from '../records.ts';
import type { Suite } from '../types.ts';
import { judge } from '../verdict.ts';
import { CONFIG, REPO } from './repo.ts';

const RUNNER = fileURLToPath(new URL('../node-tests.ts', import.meta.url));
const tmp = mkdtempSync(join(tmpdir(), 'gate-node-tests-'));
after(() => rmSync(tmp, { recursive: true, force: true }));

const TWO_MODES = 'npm run check && node --conditions=ctk-source --stack-size=4000 --test ${CTK_TEST_JOBS:+--test-concurrency=$CTK_TEST_JOBS} test/*.test.ts && TK_CHECKS=1 node --conditions=ctk-source --stack-size=4000 --test ${CTK_TEST_JOBS:+--test-concurrency=$CTK_TEST_JOBS} test/*.test.ts';

test('a test script: its type-check, and one run per checks mode with its flags, environment and files', () => {
  assert.deepEqual(parseTestScript(TWO_MODES), {
    check: true,
    runs: [
      { mode: 'checks-off', env: {}, node: ['--conditions=ctk-source', '--stack-size=4000'], globs: ['test/*.test.ts'] },
      { mode: 'checks-on', env: { TK_CHECKS: '1' }, node: ['--conditions=ctk-source', '--stack-size=4000'], globs: ['test/*.test.ts'] },
    ],
  });
  // apps/query's: other files with checks on; apps/tensor's: checks on only; apps/gb's: two patterns
  assert.deepEqual(parseTestScript('npm run check && node --test test/*.test.ts && TK_CHECKS=1 node --test test/checks.test.ts').runs.map(r => [r.mode, r.globs]), [
    ['checks-off', ['test/*.test.ts']],
    ['checks-on', ['test/checks.test.ts']],
  ]);
  assert.deepEqual(parseTestScript('npm run check && TK_CHECKS=1 node --test test/*.test.ts').runs.map(r => r.mode), ['checks-on']);
  assert.deepEqual(parseTestScript('node --test tests/compiler/*.test.ts tests/image/*.test.ts').runs[0]!.globs, ['tests/compiler/*.test.ts', 'tests/image/*.test.ts']);
  assert.equal(parseTestScript('node --test test/*.test.ts').check, false);
});

test('a test script the runner cannot read is an error naming the part', () => {
  const bad: [string, RegExp][] = [
    ['node --test test/*.test.ts | tee log', /cannot read `node --test test\/\*\.test\.ts \| tee log`: a shell construct/],
    ['npm run check && vitest', /cannot read `vitest`: not `npm run check` nor a run of node/],
    ['node test/a.ts', /an argument before --test/],
    ['node --stack-size=4000', /no --test/],
    ['node --test --test-reporter=dot test/*.test.ts', /a reporter of its own/],
    ['node --test', /no test files/],
    ['node --test a.test.ts && node --test b.test.ts', /a second run with checks-off/],
    ['node --test test/$X.test.ts', /a variable in a file pattern/],
    ['npm run check', /no run of the tests/],
  ];
  for (const [script, re] of bad) assert.throws(() => parseTestScript(script), re, script);
});

/** a workspace of two test files: a.test.ts passes, b.test.ts fails with checks on */
function workspace(): string {
  const dir = join(tmp, 'ws');
  mkdirSync(join(dir, 'test'), { recursive: true });
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'ws', scripts: { check: 'true', test: 'npm run check && node --test test/*.test.ts && TK_CHECKS=1 node --test test/*.test.ts' } }));
  writeFileSync(join(dir, 'test/a.test.ts'), "import { test } from 'node:test';\ntest('a1', () => {});\ntest('a2', () => {});\ntest('a3', { skip: true }, () => {});\n");
  writeFileSync(
    join(dir, 'test/b.test.ts'),
    "import assert from 'node:assert/strict';\nimport { test } from 'node:test';\ntest('b1', () => {});\ntest('b2 checks', () => assert.equal(process.env.TK_CHECKS ?? '', '', 'checks are on'));\n",
  );
  return dir;
}

test('the items: each file in each mode, `<mode>/<file>`, the script\'s runs in order', () => {
  const dir = workspace();
  const items = ['checks-off/test/a.test.ts', 'checks-off/test/b.test.ts', 'checks-on/test/a.test.ts', 'checks-on/test/b.test.ts'];
  assert.deepEqual(listTestItems(dir), items);
  assert.equal(execFileSync(process.execPath, [RUNNER, '--list-items'], { cwd: dir, encoding: 'utf8' }), `${items.join('\n')}\n`);
  assert.deepEqual(splitItem('checks-on/test/sub/x.test.ts'), { mode: 'checks-on', file: 'test/sub/x.test.ts' });
  assert.throws(() => splitItem('test/a.test.ts'), /not an item of node-tests\.ts/);
  // a pattern that matches nothing is an error, as it is to node --test
  assert.throws(() => filesOf({ mode: 'checks-off', env: {}, node: [], globs: ['spec/*.test.ts'] }, dir), /spec\/\*\.test\.ts matches no file/);
  // the items of one batch: one node --test per mode, with that mode's files
  const c = commands(testScript(dir), ['checks-on/test/b.test.ts', 'checks-off/test/a.test.ts'], 1);
  assert.deepEqual(c.map(x => [x.mode, x.env, x.argv.filter(a => !a.startsWith('--test-reporter'))]), [
    ['checks-on', { TK_CHECKS: '1' }, ['--test', '--test-concurrency=1', 'test/b.test.ts']],
    ['checks-off', {}, ['--test', '--test-concurrency=1', 'test/a.test.ts']],
  ]);
});

test('listing waits for buffered output before exiting', () => {
  // Model a full pipe deterministically. This lets the OS choose its pipe size and
  // avoids a race with how quickly the parent process reads the manifest.
  const dir = workspace();
  const hold = join(tmp, 'hold.mjs');
  writeFileSync(hold, "process.stdout.cork(); process.once('beforeExit', () => process.stdout.uncork());");
  const stdout = execFileSync(process.execPath, ['--import', hold, RUNNER, '--list-items'], { cwd: dir, encoding: 'utf8' });
  assert.deepEqual(stdout.split('\n').filter(Boolean), listTestItems(dir));
});

test('a run: exactly GATED_ITEMS, a record per file keyed by its mode, counts summed per mode; a failing file named with its mode in the verdict', () => {
  const dir = workspace();
  const results = join(tmp, 'results.jsonl');
  const itemsFile = join(tmp, 'items');
  writeFileSync(results, '');
  writeFileSync(itemsFile, 'checks-on/test/b.test.ts\nchecks-off/test/a.test.ts\n');
  // TK_CHECKS in the job's environment does not leak into the checks-off run
  const r = spawnSync(process.execPath, [RUNNER, '--jobs', '1'], { cwd: dir, env: { ...process.env, GATED_ITEMS: itemsFile, GATED_RESULTS: results, TK_CHECKS: '1' }, encoding: 'utf8' });
  // under the gate the records carry the failure: every item reported, so it exits 0
  assert.equal(r.status, 0, r.stderr);
  const items = parseItems(readFileSync(results, 'utf8'), results);
  assert.deepEqual(items.map(i => [i.item, i.key, i.outcome, i.passed, i.failed, i.skipped]).sort(), [
    ['checks-off/test/a.test.ts', 'checks-off', 'pass', 2, 0, 1],
    ['checks-on/test/b.test.ts', 'checks-on', 'fail', 1, 1, 0],
  ]);
  assert.match(items.find(i => i.outcome === 'fail')!.error!, /^b2 checks: checks are on/);
  // the verdict of a suite expecting both modes: checks-on fails, naming the file and its mode
  const suite = { name: 'test/ws', report: 'records', expect: { 'checks-off': { min: 2 }, 'checks-on': { min: 1 } } } as unknown as Suite;
  const v = judge(suite, 'here', 'x64', { suite: 'test/ws', exit: 0, signal: null, timedOut: false, ms: 1, log: 'log', records: sumItems(items) });
  const bad = v.verdicts.filter(x => !x.ok);
  assert.deepEqual(bad.map(x => x.key), ['test/ws/checks-on']);
  assert.match(bad[0]!.message, /test\/ws\/checks-on on here: 1 failed \(1 passed\): checks-on\/test\/b\.test\.ts: fail: b2 checks: checks are on/);
  // by hand (no GATED_RESULTS) it runs every item and exits with node's status: b fails with checks on
  const hand = spawnSync(process.execPath, [RUNNER], { cwd: dir, env: { ...process.env, GATED_ITEMS: '', GATED_RESULTS: '' }, encoding: 'utf8' });
  assert.equal(hand.status, 1);
  assert.match(hand.stdout, /node-tests: checks-off: node --test --test-concurrency=1 test\/a\.test\.ts test\/b\.test\.ts/);
  assert.match(hand.stdout, /node-tests: checks-on: /);
});

test('a file that reports nothing makes the runner fail, naming it', () => {
  const dir = join(tmp, 'dies');
  mkdirSync(join(dir, 'test'), { recursive: true });
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'dies', scripts: { test: 'node --test test/*.test.ts' } }));
  writeFileSync(join(dir, 'test/a.test.ts'), "import { test } from 'node:test';\ntest('a', () => {});\n");
  const results = join(tmp, 'dies.jsonl');
  writeFileSync(results, '');
  const items = join(tmp, 'dies-items');
  // an item the script's files do not have: node --test reports nothing for it
  writeFileSync(items, 'checks-off/test/a.test.ts\nchecks-off/test/gone.test.ts\n');
  const r = spawnSync(process.execPath, [RUNNER], { cwd: dir, env: { ...process.env, GATED_ITEMS: items, GATED_RESULTS: results }, encoding: 'utf8' });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /node-tests: no record for checks-off\/test\/gone\.test\.ts/);
});

// ------------------------------------------------------------------ this repository

const suites = CONFIG.suites.filter(s => s.name.startsWith('test/'));

test("this repository: every workspace's test suite is the runner over its test script, whose modes are the suite's expect keys", () => {
  assert.ok(suites.length >= 16, `${suites.length} test suites`);
  for (const s of suites) {
    assert.equal(s.report, 'records', s.name);
    assert.ok(s.list?.includes('--list-items') && s.list.some(a => a.endsWith('node-tests.ts')), s.name);
    const script = testScript(join(REPO, s.cwd));
    assert.ok(script.check, `${s.name}: its script type-checks first (typecheck/${s.cwd} runs it)`);
    assert.deepEqual(script.runs.map(r => r.mode).sort(), Object.keys(s.expect).sort(), `${s.name}: modes`);
  }
});

test("a run's files are the ones the shell gives npm test: patterns in several directories, sorted, each file once", () => {
  // this repository's own test directories are not tools/gate's declared inputs (an enforced job reads only those):
  // the comparison is on a workspace of its own
  const dir = join(tmp, 'shell');
  for (const d of ['tests/compiler', 'tests/image', 'test']) mkdirSync(join(dir, d), { recursive: true });
  for (const f of ['tests/compiler/b.test.ts', 'tests/compiler/a.test.ts', 'tests/image/z.test.ts', 'tests/image/notes.md', 'test/checks.test.ts', 'test/x.test.ts']) writeFileSync(join(dir, f), '');
  for (const globs of [['tests/compiler/*.test.ts', 'tests/image/*.test.ts'], ['test/*.test.ts'], ['test/checks.test.ts'], ['test/*.test.ts', 'test/checks.test.ts']]) {
    const shell = execFileSync('sh', ['-c', `for f in ${globs.join(' ')}; do echo "$f"; done`], { cwd: dir, encoding: 'utf8' }).split('\n').filter(Boolean);
    assert.deepEqual(filesOf({ mode: 'checks-off', env: {}, node: [], globs }, dir), [...new Set(shell)].sort(), globs.join(' '));
  }
});
