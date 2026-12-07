// Fault injection: every way a check can go wrong fails the gate, with a message that says what happened. The runs
// are real (a copy of a small repository holding this gate, its agent and fake runners, test/fixtures/fake-runner.ts),
// only the suites and the hosts are made up.

import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import test, { after } from 'node:test';
import { fileURLToPath } from 'node:url';
import { runGate } from '../gate.ts';
import { markdown, summary } from '../report.ts';
import type { AgentEvent, Host, Plan, Run, Suite } from '../types.ts';
import { coresAllowed } from './helpers.ts';

const GATE = dirname(dirname(fileURLToPath(import.meta.url)));
const tmp = mkdtempSync(join(tmpdir(), 'ctk-gate-faults-'));
after(() => rmSync(tmp, { recursive: true, force: true }));

/** a git repository with the gate in tools/gate and two node:test files in w/ */
function fakeRepo(): string {
  const dir = join(tmp, 'repo');
  if (existsSync(dir)) return dir;
  // entry by entry, without out/ and node_modules/: the temporary directory may lie inside out/ (a run in place), and
  // cpSync refuses to copy a directory into itself before any filter applies
  for (const e of readdirSync(GATE)) if (e !== 'out' && e !== 'node_modules') cpSync(join(GATE, e), join(dir, 'tools/gate', e), { recursive: true });
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'fake', private: true, workspaces: ['tools/gate'] }));
  mkdirSync(join(dir, 'w'));
  writeFileSync(join(dir, 'w', 'pass.test.mjs'), "import test from 'node:test';\ntest('passes', () => {});\ntest('skips', { skip: true }, () => {});\n");
  writeFileSync(join(dir, 'w', 'fail.test.mjs'), "import test from 'node:test';\ntest('fails', () => { throw new Error('a failing test'); });\n");
  const git = (...a: string[]) => execFileSync('git', ['-C', dir, '-c', 'user.email=gate@test', '-c', 'user.name=gate', ...a], { stdio: 'ignore' });
  git('init', '-q');
  git('add', '-A');
  git('commit', '-q', '-m', 'fake');
  return dir;
}

const host = (over: Partial<Host> = {}): Host => ({
  name: 'fake',
  arch: 'x64',
  root: join(tmp, 'host'),
  env: { CTK_THIRD_PARTY: join(tmp, 'third-party') },
  cores: coresAllowed().slice(0, 4),
  slots: 1,
  copy: true,
  ...over,
});

const fake = (name: string, mode: string, over: Partial<Suite> = {}): Suite => ({
  name,
  what: name,
  cwd: '.',
  argv: ['node', 'tools/gate/test/fixtures/fake-runner.ts', mode, '{records}', join(tmp, `${name}.pid`)],
  report: 'records',
  arch: ['x64'],
  jobs: 1,
  minutes: 0.1,
  timeout: 1,
  workspaces: ['tools/gate'],
  expect: { a: { min: 5 } },
  tiers: ['full'],
  ...over,
});

const gate = (suites: Suite[], h: Host = host(), over: Partial<Parameters<typeof runGate>[0]> = {}): Promise<Run> =>
  runGate({ repo: fakeRepo(), tier: 'full', suites, hosts: { [h.name]: h }, hostNames: [h.name], out: join(tmp, 'out'), deps: 'none', noCache: true, ...over });

const failures = (run: Run, suite: string) => run.verdicts.filter(v => v.suite === suite && !v.ok).map(v => v.message);

const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

test('a passing run passes, and the same tree passes from the cache', async () => {
  const suites = [fake('ok', 'ok', { expect: { a: { min: 5 }, b: { min: 5 } } }), fake('tests', '', { argv: ['node', '--test', 'w/pass.test.mjs'], report: 'node-test', expect: { 'checks-off': { min: 1 } } })];
  const run = await gate(suites, host(), { noCache: false });
  assert.equal(run.verdict, 'pass', summary(run));
  assert.deepEqual(
    run.records.map(r => [r.key, r.passed, r.failed, r.skipped]),
    [
      ['ok/a', 5, 0, 0],
      ['ok/b', 5, 0, 1],
      ['tests/checks-off', 1, 0, 1],
    ],
  );
  assert.match(summary(run), /gate full: PASS/);
  const md = markdown(run);
  assert.match(md, /^\*\*Gate \(full\): PASS\*\*/);
  assert.match(md, /\| pass \| fake \| tests \| checks-off 1 \(1 skipped\) \|/);
  const again = await gate(suites, host(), { noCache: false });
  assert.equal(again.verdict, 'pass');
  assert.deepEqual(
    again.jobs.map(j => !!j.cached),
    [true, true],
  );
  assert.match(summary(again), /\(2 cached\)/);
});

test('every fault fails the run, each with a message that says what happened', async () => {
  const run = await gate([
    fake('dead', 'die'),
    fake('silent', 'silent'),
    fake('garbage', 'garbage'),
    fake('failing', 'fail', { expect: { a: { min: 5 }, b: { min: 4 } } }),
    fake('below', 'below'),
    fake('hang', 'hang', { timeout: 0.05 }),
    fake('nodata', 'nodata'),
    fake('corpus', 'ok', { data: ['no-such-corpus/tests'] }),
    fake('spec', 'ok', { specData: true }),
    fake('tests', '', { argv: ['node', '--test', 'w/pass.test.mjs', 'w/fail.test.mjs'], report: 'node-test', expect: { 'checks-off': { min: 1 } } }),
  ]);
  assert.equal(run.verdict, 'fail');
  assert.doesNotMatch(summary(run), /PASS/);
  assert.match(markdown(run), /\*\*Failures:\*\*/);
  const has = (suite: string, ...res: RegExp[]) => {
    const f = failures(run, suite).join('\n');
    for (const re of res) assert.match(f, re, `${suite}: ${f}`);
  };
  // a runner that dies: its exit, its missing records, its error, every expected key named
  has('dead', /dead on fake: exited 1, and no records \(the runner wrote no records/, /expected dead\/a/, /Error: the runner died before reporting/);
  // exit 0 and nothing written is no pass
  has('silent', /silent on fake: exited 0, and no records/);
  has('garbage', /record a: passed is not a count/);
  has('failing', /failing on fake: exited 1/, /failing\/b on fake: 1 failed \(4 passed\)/);
  has('below', /below\/a on fake: 4 passed, expected at least 5/);
  // a timeout kills the runner's whole process group, grandchildren included
  has('hang', /hang on fake: timed out after 3 s \(its process group was killed\), and no records/);
  const pid = Number(readFileSync(join(tmp, 'hang.pid'), 'utf8'));
  assert.ok(pid > 0 && !alive(pid), `the grandchild ${pid} is still alive`);
  // missing data: the runner's own message in the log's tail, or the gate's check before it starts
  has('nodata', /exited 1, and no records/, /no spec test data in \/nowhere\/v1/);
  has('corpus', /corpus on fake: not run: missing data: .*third-party\/no-such-corpus\/tests/);
  assert.equal(run.jobs.find(j => j.suite === 'corpus')!.ms, 0);
  has('spec', /spec on fake: not run: the spec data could not be fetched or checked \(exit 1\): .*ERR_MODULE_NOT_FOUND|Cannot find module/);
  // a failing test, counted by the node:test reporter
  has('tests', /tests on fake: exited 1/, /tests\/checks-off on fake: 1 failed \(1 passed, 1 skipped\)/);
  assert.equal(failures(run, 'tests').length, 2);
});

test('missing node_modules fails every job before it starts', async () => {
  const run = await gate([fake('ok', 'ok')], host({ copy: false }), { deps: 'check' });
  assert.equal(run.verdict, 'fail');
  assert.match(failures(run, 'ok').join('\n'), /node_modules is missing in .*repo: run `npm ci` there/);
  assert.match(run.hosts[0]!.prepare.map(p => p.detail).join(), /node_modules is missing/);
});

test('an agent killed outright: the host is reported lost, and what it left is reaped and said', async () => {
  const run = await gate([fake('lost', 'orphan', { timeout: 10 })]);
  assert.equal(run.verdict, 'fail');
  const err = run.hosts[0]!.error!;
  assert.match(err, /^fake lost: the agent was killed \(SIGKILL\) before the run ended/, err);
  // the runner and its grandchild ran on in their own process group, in the run's copy: both killed, the copy removed
  assert.match(err, /it left 2 stray process\(es\) killed, its copy removed now/, err);
  const pid = Number(readFileSync(join(tmp, 'lost.pid'), 'utf8'));
  for (let i = 0; i < 30 && alive(pid); i++) await new Promise(r => setTimeout(r, 100));
  assert.ok(pid > 0 && !alive(pid), `the orphaned grandchild ${pid} is still alive`);
  assert.ok(!existsSync(join(tmp, 'host', `gate-${run.id}`, 'tree')), 'the copy is still there');
  assert.ok(!existsSync(join(tmp, 'host', 'gate-agents', `${run.id}.json`)), 'the dead agent is still registered');
  assert.match(failures(run, 'lost').join('\n'), /lost on fake: not run: fake lost/);
});

test('a plan the agent cannot use is refused at once, saying why (it once waited for slots forever)', async () => {
  const repo = fakeRepo();
  const plan = { schema: 'ctk-gate-plan/1', run: 'bad', host: { name: 'fake', arch: 'x64', jobs: 4, slots: ['0-3'], env: {}, root: join(tmp, 'host') }, tree: repo, copy: false, dir: join(tmp, 'bad'), deps: 'none', suites: [], treeHash: null, noCache: true, commit: 'x', keep: false };
  const agent = spawn(process.execPath, [join(repo, 'tools/gate/agent.ts')], { cwd: repo, stdio: ['pipe', 'pipe', 'ignore'] });
  let stdout = '';
  agent.stdout.on('data', (d: Buffer) => (stdout += d.toString()));
  agent.stdin.write(`${JSON.stringify(plan)}\n`);
  const code = await new Promise(res => agent.on('close', res));
  assert.notEqual(code, 0);
  assert.match(stdout, /"event":"fatal".*the plan's host.cores is not a list of CPU lists/);
});

test('an unreachable host fails its jobs, saying so', async () => {
  const run = await gate([fake('ok', 'ok')], host({ name: 'far', ssh: 'nobody@gate-test.invalid', root: '~/gate-test' }));
  assert.equal(run.verdict, 'fail');
  assert.match(run.hosts[0]!.error!, /far unreachable, or the copy failed .*Could not resolve hostname gate-test.invalid/);
  assert.match(failures(run, 'ok').join('\n'), /^ok on far: not run: far unreachable/);
  assert.match(summary(run), /HOST {3}far: far unreachable/);
});

test('when the driver goes away the agent stops its jobs, process groups and all', async () => {
  const repo = fakeRepo();
  const dir = join(tmp, 'gone');
  const plan: Plan = {
    schema: 'ctk-gate-plan/1',
    run: 'gone',
    host: { name: 'fake', arch: 'x64', cores: coresAllowed().slice(0, 1), slots: 1, env: {}, root: join(tmp, 'host') },
    tree: repo,
    copy: false,
    dir,
    deps: 'none',
    suites: [fake('gone', 'hang', { timeout: 10 })],
    treeHash: null,
    noCache: true,
    commit: 'x',
    keep: false,
  };
  const agent = spawn(process.execPath, [join(repo, 'tools/gate/agent.ts')], { cwd: repo, stdio: ['pipe', 'pipe', 'ignore'] });
  const lines = createInterface({ input: agent.stdout });
  const started = new Promise<void>(res => lines.on('line', l => (JSON.parse(l) as AgentEvent).event === 'start' && res()));
  agent.stdin.write(`${JSON.stringify(plan)}\n`);
  await started;
  for (let i = 0; i < 50 && !existsSync(join(tmp, 'gone.pid')); i++) await new Promise(r => setTimeout(r, 100));
  const pid = Number(readFileSync(join(tmp, 'gone.pid'), 'utf8'));
  assert.ok(alive(pid));
  const t0 = Date.now();
  agent.stdin.end();
  await new Promise(res => agent.on('close', res));
  assert.ok(Date.now() - t0 < 8000);
  for (let i = 0; i < 30 && alive(pid); i++) await new Promise(r => setTimeout(r, 100));
  assert.ok(!alive(pid), `the job's grandchild ${pid} survived the driver`);
  // and it cleaned up after itself: its work and temporary directories, its entry for the reaper
  // (a run in place keeps its temporary files outside the tree: under the host's root)
  assert.ok(!existsSync(join(dir, 'work')) && !existsSync(join(tmp, 'host', 'tmp', 'gone')));
  assert.ok(!existsSync(join(tmp, 'host', 'gate-agents', 'gone.json')));
});
