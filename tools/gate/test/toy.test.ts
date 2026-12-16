// toy.test.ts — the gate on a repository that is not this one (CTK-029 design-doc/02 §7): a toy repository with its
// own .gate.d/ (a JavaScript and a TypeScript script, a helper that is not loaded), two workspaces (b depends on a), a
// fake runner, and a copy of the gate at vendor/gate (not tools/gate: where the gate lives is the tree's business).
// Through the copy's own command (`node vendor/gate/bin/gate.ts`):
//
//   - `config` lists the loaded files in order and what each declared;
//   - `plan` takes the suites a change reaches by the toy's event table; a changed .gate.d/ script reaches the suites
//     it declared;
//   - `test --here` runs the plan on this machine, in-process: the same planner, scheduler and executor as gated's
//     server, jobs started as `vendor/gate/agent.ts --job` in the worktree, enforced where strace runs, and the verdict
//     judged with the toy's own expectations;
//   - `link` makes a ticket's script a `.local` symlink in the same sequence; it changes what runs and every
//     fingerprint, `pr` refuses it, and `unlink` removes it; a file outside the worktree is refused.

import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { createServer } from 'node:net';
import type { AddressInfo } from 'node:net';
import { cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test, { after } from 'node:test';
import { fileURLToPath } from 'node:url';
import { haveStrace } from '../enforce.ts';
import { listConfig, loadConfig } from '../load.ts';
import type { RequestSpec } from '../src/types.ts';
import { gateCode } from '../src/code.ts';
import { Local } from '../src/local.ts';
import { Server } from '../src/server.ts';

const GATE = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'ctk-gate-toy-'));
after(() => {
  if (!process.env['KEEP']) rmSync(tmp, { recursive: true, force: true });
});

const RUNNER = `// run.mjs — the toy's runner: \`list\` prints its items; otherwise it runs those GATED_ITEMS names
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
const items = ['one', 'two', 'three'];
if (process.argv[2] === 'list') for (const i of items) console.log(i);
else {
  const f = process.env.GATED_ITEMS;
  const run = f && existsSync(f) ? readFileSync(f, 'utf8').split('\\n').filter(Boolean) : items;
  // what it computes is in its workspace's src/ (an input)
  const answer = readFileSync(new URL('./src/answer.txt', import.meta.url), 'utf8').trim();
  for (const item of run) appendFileSync(process.env.GATED_RESULTS, JSON.stringify({ schema: 'ctk-records/2', item, key: 'k', outcome: answer === '42' ? 'pass' : 'fail', ms: 1 }) + '\\n');
}
`;

const HOSTS = (root: string) => `// 01-hosts.mjs — this machine
export default g => {
  g.host({ name: 'here', arch: ${JSON.stringify(process.arch === 'arm64' ? 'arm64' : 'x64')}, root: ${JSON.stringify(root)}, env: {}, cores: ['0', '1'] });
};
`;

const SUITES = `// 10-suites.ts — one suite per workspace
import type { GateConfig, Suite } from '@go-go-golems/ctk-gate';
import { ARCH } from '#gate/lib.ts';

const suite = (ws: string): Suite => ({
  name: \`test/\${ws}\`,
  what: \`\${ws}'s runner\`,
  cwd: ws,
  argv: ['node', 'run.mjs'],
  list: ['node', 'run.mjs', 'list'],
  report: 'records',
  arch: [ARCH],
  jobs: 1,
  minutes: 0.05,
  timeout: 2,
  workspaces: [ws],
  expect: { k: { min: 3 } },
  tiers: ['full'],
});

export default (g: GateConfig) => {
  g.suite(suite('a'));
  g.suite(suite('b'));
};
`;

const EVENTS = `// 90-events.ts — test: what the change reaches (in a repository of two suites, that may be both); pr: everything,
// required where reached
import type { GateConfig } from '@go-go-golems/ctk-gate';

export default (g: GateConfig) => {
  const base = { sentBy: 'an agent', tier: null, mayTakeEverything: true, campaigns: 'none', timing: false, preemptible: false } as const;
  g.event('test', { ...base, runs: 'what the change reaches', take: [{ suites: ['test/*'], when: 'reached', strength: 'required', why: 'reached' }] });
  g.event('pr', {
    ...base,
    sentBy: 'the coordinator',
    runs: 'everything',
    take: [
      { suites: ['*'], when: 'reached', strength: 'required', why: 'reached' },
      { suites: ['*'], when: 'rest', strength: 'recommended', why: 'the rest' },
    ],
  });
};
`;

const git = (repo: string, ...args: string[]) => execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

/** the toy repository, committed on main, with a branch `work` checked out */
function toy(name: string): string {
  const repo = join(tmp, name);
  const w = (p: string, text: string) => {
    mkdirSync(dirname(join(repo, p)), { recursive: true });
    writeFileSync(join(repo, p), text);
  };
  const lock = { name: 'toy', lockfileVersion: 3, requires: true, packages: { '': { name: 'toy', workspaces: ['a', 'b'] }, a: { name: 'a' }, b: { name: 'b', dependencies: { a: '*' } }, 'node_modules/a': { resolved: 'a', link: true }, 'node_modules/b': { resolved: 'b', link: true } } };
  // .gate.d/'s TypeScript is an ES module as the nearest package.json says (`.mts` in a CommonJS repository); its shared
  // code is imported by name, #gate/lib.ts, from .gate.d/ and from a ticket's folder alike
  w('package.json', `${JSON.stringify({ name: 'toy', private: true, type: 'module', workspaces: ['a', 'b'], imports: { '#gate/*': './.gate.d/*' } })}\n`);
  w('package-lock.json', `${JSON.stringify(lock)}\n`);
  w('.gitignore', 'node_modules/\n.gate.d/*.local.*\n');
  for (const ws of ['a', 'b']) {
    w(`${ws}/package.json`, `${JSON.stringify({ name: ws, ...(ws === 'b' ? { dependencies: { a: '*' } } : {}) })}\n`);
    w(`${ws}/run.mjs`, RUNNER);
    w(`${ws}/src/answer.txt`, '42\n');
  }
  w('.gate.d/01-hosts.mjs', HOSTS(join(tmp, `${name}-host`)));
  w('.gate.d/10-suites.ts', SUITES);
  w('.gate.d/90-events.ts', EVENTS);
  w('.gate.d/lib.ts', `export const ARCH = ${JSON.stringify(process.arch === 'arm64' ? 'arm64' : 'x64')} as const;\n`);
  w('.gate.d/README.md', 'the toy repository\'s gate configuration\n');
  // node_modules as npm would leave it for two linked workspaces
  mkdirSync(join(repo, 'node_modules'), { recursive: true });
  for (const ws of ['a', 'b']) symlinkSync(`../${ws}`, join(repo, 'node_modules', ws));
  writeFileSync(join(repo, 'node_modules/.package-lock.json'), `${JSON.stringify(lock)}\n`);
  for (const e of readdirSync(GATE)) if (!['node_modules', 'out', 'test'].includes(e)) cpSync(join(GATE, e), join(repo, 'vendor/gate', e), { recursive: true });
  git(tmp, 'init', '-q', '-b', 'main', repo);
  git(repo, 'add', '-A');
  git(repo, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'toy');
  git(repo, 'checkout', '-q', '-b', 'work');
  return repo;
}

/** the toy's copy of the gate, in the toy */
const gate = (repo: string, args: string[]) => spawnSync(process.execPath, [join(repo, 'vendor/gate/bin/gate.ts'), ...args], { cwd: repo, encoding: 'utf8', timeout: 120_000, env: { ...process.env, NODE_TEST_CONTEXT: '' } });

test('toy: the loader orders by number, lists what it does not load, and the configuration says which file declared what', async () => {
  const repo = toy('load');
  // a later number and a tie broken by name: 2 before 10, `10-b` after `10-a`
  writeFileSync(join(repo, '.gate.d/2-extra.mjs'), "export default g => { g.suite.replace('test/a', s => ({ ...s, minutes: 0.1 })); };\n");
  const l = listConfig(repo);
  assert.deepEqual(l.files.map(f => f.name), ['01-hosts.mjs', '2-extra.mjs', '10-suites.ts', '90-events.ts']);
  assert.deepEqual(l.ignored, ['README.md (not NN-name.{js,ts,mjs,mts})', 'lib.ts (not NN-name.{js,ts,mjs,mts})']);
  // 2-extra replaces a suite 10-suites has not declared yet: an error that names the file
  await assert.rejects(loadConfig(repo), /2-extra\.mjs: suite test\/a: replace of a suite nobody declared/);
  rmSync(join(repo, '.gate.d/2-extra.mjs'));
  const c = await loadConfig(repo);
  assert.deepEqual(c.suites.map(s => s.name), ['test/a', 'test/b']);
  assert.equal(c.origin.get('suite:test/a')?.file, '10-suites.ts');
  const r = gate(repo, ['config']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /10-suites\.ts: 2 suites\n/);
  assert.match(r.stdout, /not loaded: lib\.ts/);
});

test('toy: plan by the toy\'s table; b depends on a; a changed .gate.d/ script reaches what it declared', () => {
  const repo = toy('plan');
  const planned = (changed: string) => {
    const r = gate(repo, ['plan', 'test', '--base', 'main', '--changed', changed, '--json']);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stderr, /^config: \.gate\.d\/ 01-hosts\.mjs, 10-suites\.ts, 90-events\.ts\n/);
    const demands = (JSON.parse(r.stdout) as RequestSpec[]).flatMap(q => q.demands);
    // the toy's row says why
    for (const d of demands) assert.equal(d.why, 'reached');
    return demands.map(d => d.suite).sort();
  };
  assert.deepEqual(planned('a/src/answer.txt'), ['test/a', 'test/b']);
  assert.deepEqual(planned('b/src/answer.txt'), ['test/b']);
  assert.deepEqual(planned('.gate.d/10-suites.ts'), ['test/a', 'test/b']);
  assert.deepEqual(planned('.gate.d/01-hosts.mjs'), []);
  // a helper the scripts import may change anything: it reaches every suite
  assert.deepEqual(planned('.gate.d/lib.ts'), ['test/a', 'test/b']);
});

test('toy: test --here runs the plan in-process, in the worktree, through vendor/gate; a failing item fails it', { timeout: 240_000 }, () => {
  const repo = toy('here');
  writeFileSync(join(repo, 'a/src/answer.txt'), '42\n\n');
  // --no-supersede: a milestone that keeps its own verdict (CTK-033 C2)
  const r = gate(repo, ['test', '--here', '--base', 'main', '--no-supersede']);
  assert.equal(r.status, 0, `${r.stdout}\n${r.stderr}`);
  assert.match(r.stderr, /^config: \.gate\.d\/ 01-hosts\.mjs, 10-suites\.ts, 90-events\.ts\n/);
  assert.match(r.stderr, new RegExp(`here: here, 2 cores; ${haveStrace() ? 'every job enforced' : 'no strace here'}`));
  assert.match(r.stdout, /^PASS/m);
  // the submission says its items once listed and when it is expected to end (CTK-035 item 5)
  assert.match(r.stderr, /^submitted r1: test work: 6 items, expected (under a minute|about 1 min) \(configured times: no run of these suites measured yet\)$/m);
  assert.ok(!existsSync(join(repo, '.gate.d/.gated-prepare.lock')));
  // its jobs ran the tree's own copy of the gate
  const jobs = join(tmp, 'here-host', 'gated', 'local-jobs');
  const job = readdirSync(jobs)[0]!;
  assert.match(execFileSync('cat', [join(jobs, job, 'job.json')], { encoding: 'utf8' }), /"tool": ?"vendor\/gate"/);
  // b's answer is wrong: test/b fails, by its items
  writeFileSync(join(repo, 'b/src/answer.txt'), '41\n');
  const bad = gate(repo, ['test', '--here', '--base', 'main']);
  assert.equal(bad.status, 1, `${bad.stdout}\n${bad.stderr}`);
  assert.match(bad.stdout, /^FAIL/m);
  assert.match(bad.stdout, /test\/b/);
});

test('toy: test --here --dashboard on a port that is taken fails and exits, its executor and state stopped', { timeout: 120_000 }, async () => {
  const repo = toy('here-dash');
  // the port is taken: the dashboard cannot listen, and the run must not be left running without one
  const taken = createServer();
  await new Promise<void>(ok => taken.listen(0, '127.0.0.1', () => ok()));
  const port = (taken.address() as AddressInfo).port;
  try {
    const r = spawnSync(process.execPath, [join(repo, 'vendor/gate/bin/gate.ts'), 'test', '--here', '--base', 'main', '--dashboard', '--dashboard-port', String(port)], { cwd: repo, encoding: 'utf8', timeout: 30_000, env: { ...process.env, NODE_TEST_CONTEXT: '' } });
    assert.notEqual(r.signal, 'SIGTERM', `it did not exit within 30 s: ${r.stderr}`);
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /EADDRINUSE/);
    // its temporary state is gone with it
    assert.deepEqual(readdirSync(join(tmp, 'here-dash-host', 'gated')).filter(n => n.startsWith('here-')), []);
  } finally {
    taken.close();
  }
});

test('toy: a suite that runs only on request runs when --suites names it exactly (plan, test --here)', { timeout: 240_000 }, () => {
  const repo = toy('opt-in');
  // opt-in, on an engine of its own: only its name selects it, not --engines
  writeFileSync(join(repo, '.gate.d/50-b-on-request.mjs'), "export default g => { g.suite.replace('test/b', s => ({ ...s, optIn: true, engine: 'slow' })); };\n");
  // the client: the planner takes it before the selection filters the plan, and it runs
  const r = gate(repo, ['test', '--here', '--base', 'main', '--suites', 'test/b']);
  assert.equal(r.status, 0, `${r.stdout}\n${r.stderr}`);
  assert.match(r.stderr, /required +test\/b/);
  assert.match(r.stdout, /^PASS .*: 3 items, 3 run/m);
  // `plan` takes the same option
  const planned = (args: string[]) => {
    const p = gate(repo, ['plan', 'test', '--base', 'main', '--changed', 'b/src/answer.txt', '--json', ...args]);
    assert.equal(p.status, 0, p.stderr);
    return (JSON.parse(p.stdout) as RequestSpec[]).flatMap(q => q.demands.map(d => d.suite));
  };
  assert.deepEqual(planned([]), []);
  // the plan says how to ask for it: by name, not with --engines (it has no engine)
  const text = gate(repo, ['plan', 'test', '--base', 'main', '--changed', 'b/src/answer.txt']);
  assert.match(text.stdout, /left out until named \(by exact name in --suites\): test\/b/);
  assert.doesNotMatch(text.stdout, /--engines/);
  assert.deepEqual(planned(['--suites', 'test/*']), []);
  assert.deepEqual(planned(['--engines', 'slow']), []);
  assert.deepEqual(planned(['--suites', 'test/b']), ['test/b']);
});

const FUZZ = `// fuzz.mjs — the toy's campaign runner: each GATED_ITEMS seed, one line per seed in GATED_RESULTS
import { appendFileSync, readFileSync } from 'node:fs';
const seeds = readFileSync(process.env.GATED_ITEMS, 'utf8').split('\\n').filter(Boolean);
for (const item of seeds) appendFileSync(process.env.GATED_RESULTS, JSON.stringify({ schema: 'ctk-records/2', item, key: 'seed', outcome: 'pass', ms: 1 }) + '\\n');
`;

test('toy: a campaign with a runner (g.campaign argv) is submitted at pr and runs its seeds, by the job contract', { timeout: 240_000 }, () => {
  const repo = toy('campaign');
  writeFileSync(join(repo, 'a/fuzz.mjs'), FUZZ);
  git(repo, 'add', '-A');
  git(repo, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'fuzz');
  // a changed .gate.d/ script reaches what it declares: the campaign, at pr
  writeFileSync(
    join(repo, '.gate.d/95-fuzz.ts'),
    `import type { GateConfig } from '@go-go-golems/ctk-gate';
import { ARCH } from './lib.ts';
export default (g: GateConfig) => {
  g.campaign({ name: 'fuzz', what: 'the toy fuzzer', arch: [ARCH], jobs: 1, minutes: 0.05, timeout: 2, items: { prefix: 'seed', count: 100 }, workspaces: ['a'], argv: ['node', 'a/fuzz.mjs'], maxItems: 2 });
  g.event.replace('pr', p => ({ ...p, campaigns: 'once', campaignItems: 5 }));
};
`,
  );
  const p = gate(repo, ['plan', 'pr', '--base', 'main', '--json']);
  assert.equal(p.status, 0, p.stderr);
  const fuzz = (JSON.parse(p.stdout) as RequestSpec[]).find(q => q.event === 'campaign')!.demands[0]!;
  assert.deepEqual([fuzz.family, fuzz.items.length, fuzz.params], ['fuzz', 5, { argv: JSON.stringify(['node', 'a/fuzz.mjs']), runner: 'items' }]);
  // its runner runs enforced on its declared inputs, as a suite does
  assert.deepEqual(fuzz.run?.inputs?.own, ['a'], JSON.stringify(fuzz.run));
  const r = gate(repo, ['pr', '--here', '--base', 'main', '--suites', 'fuzz']);
  assert.equal(r.status, 0, `${r.stdout}\n${r.stderr}`);
  assert.doesNotMatch(r.stderr, /no runner/);
  // five seeds in jobs of at most two, every one with its own line
  assert.match(r.stdout, /^PASS +campaign work\/fuzz .*: 5 items, 5 run/m);
  const jobs = join(tmp, 'campaign-host', 'gated', 'local-jobs');
  const runs = readdirSync(jobs).map(j => JSON.parse(readFileSync(join(jobs, j, 'job.json'), 'utf8')) as { argv?: string[]; coarse: boolean; items: string[]; enforce?: boolean });
  assert.ok(runs.length >= 3 && runs.every(j => !j.coarse && j.argv?.join(' ') === 'node a/fuzz.mjs' && j.items.length <= 2 && !!j.enforce === haveStrace()), JSON.stringify(runs));
});

test('toy: a read outside the declared inputs is named in the text verdict, with the job\'s log where it is', { timeout: 240_000, skip: haveStrace() ? false : 'needs strace' }, () => {
  const repo = toy('outside');
  // a's runner reads b's answer, which a's suite does not declare
  writeFileSync(join(repo, 'a/run.mjs'), RUNNER.replace("new URL('./src/answer.txt', import.meta.url)", "new URL('../b/src/answer.txt', import.meta.url)"));
  const r = gate(repo, ['test', '--here', '--base', 'main', '--suites', 'test/a']);
  assert.equal(r.status, 1, `${r.stdout}\n${r.stderr}`);
  assert.match(r.stdout, /test\/a on here: read outside its inputs: b\/src\/answer\.txt \(declare them in the suite's inputs in \.gate\.d\//);
  // the user guide's example (§5.3): the expected key, and the keys the records have (CTK-033 C6)
  assert.match(r.stdout, /test\/a\/k on here: no record with key "k" \(expected at least 3 passed\); the records have keys: suite$/m);
  const log = /; log here:(\S+\/log)/.exec(r.stdout)?.[1];
  assert.ok(log, r.stdout);
  assert.ok(existsSync(log), `${log} does not exist`);
  assert.match(readFileSync(log, 'utf8'), /#gate read outside its inputs: b\/src\/answer\.txt/);
});

test('toy: link and unlink a ticket\'s script; .local changes what runs and the fingerprints, pr refuses it', () => {
  const repo = toy('link');
  mkdirSync(join(repo, 'ticket/gate'), { recursive: true });
  // a worktree-specific override: test/b runs only when asked for
  writeFileSync(join(repo, 'ticket/gate/50-only-a.ts'), "import type { GateConfig } from '@go-go-golems/ctk-gate';\nexport default (g: GateConfig) => { g.suite.replace('test/b', s => ({ ...s, optIn: true })); };\n");
  const before = JSON.parse(gate(repo, ['plan', 'test', '--base', 'main', '--changed', 'a/src/answer.txt', '--json']).stdout) as RequestSpec[];
  const l = gate(repo, ['link', 'ticket']);
  assert.equal(l.status, 0, l.stderr);
  assert.match(l.stderr, /\.gate\.d\/50-only-a\.local\.ts -> ticket\/gate\/50-only-a\.ts/);
  assert.ok(lstatSync(join(repo, '.gate.d/50-only-a.local.ts')).isSymbolicLink());
  assert.equal(readlinkSync(join(repo, '.gate.d/50-only-a.local.ts')), '../ticket/gate/50-only-a.ts');
  // git ignores the link; the ticket's file is the branch's
  assert.doesNotMatch(git(repo, 'status', '--porcelain'), /\.gate\.d/);
  const r = gate(repo, ['plan', 'test', '--base', 'main', '--changed', 'a/src/answer.txt', '--json']);
  assert.equal(r.status, 0, r.stderr);
  // in its place in the sequence, by its number
  assert.match(r.stderr, /^config: \.gate\.d\/ 01-hosts\.mjs, 10-suites\.ts, 50-only-a\.local\.ts -> ticket\/gate\/50-only-a\.ts, 90-events\.ts \(1 \.local: this worktree's own\)\n/);
  const after = JSON.parse(r.stdout) as RequestSpec[];
  assert.deepEqual(after.flatMap(q => q.demands.map(d => d.suite)), ['test/a']);
  // the same suite, the same tree: another fingerprint (a .local file is part of it)
  const fp = (p: RequestSpec[]) => p[0]!.demands.find(d => d.suite === 'test/a')!.inputs;
  assert.notEqual(fp(after), fp(before));
  // a pull request's gate is the tracked configuration
  const pr = gate(repo, ['plan', 'pr', '--base', 'main']);
  assert.equal(pr.status, 2);
  assert.match(pr.stderr, /pr: the configuration loads \.gate\.d\/50-only-a\.local\.ts, a worktree's own/);
  // a file outside the worktree, or a name taken by another file, is refused
  writeFileSync(join(tmp, '50-outside.ts'), 'export default () => {};\n');
  assert.match(gate(repo, ['link', join(tmp, '50-outside.ts')]).stderr, /outside the worktree/);
  mkdirSync(join(repo, 'other/gate'), { recursive: true });
  writeFileSync(join(repo, 'other/gate/50-only-a.ts'), 'export default () => {};\n');
  const taken = gate(repo, ['link', 'other']);
  assert.equal(taken.status, 2);
  assert.match(taken.stderr, /\.gate\.d\/50-only-a\.local\.ts exists already, linked to \.\.\/ticket\/gate\/50-only-a\.ts \(gate unlink 50-only-a\.local\.ts first\)/);
  // the ticket's directory again, with a second file: the new one is linked, the old one reported (CTK-033 C10)
  writeFileSync(join(repo, 'ticket/gate/60-more.ts'), 'export default () => {};\n');
  const again = gate(repo, ['link', 'ticket']);
  assert.equal(again.status, 0, again.stderr);
  assert.match(again.stderr, /\.gate\.d\/50-only-a\.local\.ts -> ticket\/gate\/50-only-a\.ts \(linked already\)\n\.gate\.d\/60-more\.local\.ts -> ticket\/gate\/60-more\.ts\n/);
  assert.equal(readlinkSync(join(repo, '.gate.d/60-more.local.ts')), '../ticket/gate/60-more.ts');
  const u = gate(repo, ['unlink']);
  assert.equal(u.status, 0, u.stderr);
  assert.match(u.stderr, /removed \.gate\.d\/50-only-a\.local\.ts, \.gate\.d\/60-more\.local\.ts/);
  assert.equal(gate(repo, ['plan', 'pr', '--base', 'main']).status, 0);
});

test('toy: a ticket script\'s new fetch runs in the first job: its suite passes on the first test --here, with no step by hand (CTK-033 B1)', { timeout: 240_000 }, () => {
  const repo = toy('fetch');
  const tp = join(tmp, 'fetch-third-party');
  // the fetch: the repository's command, in the tree's root; it makes $CTK_THIRD_PARTY/toy-data
  writeFileSync(join(repo, 'a/fetch.mjs'), "import { mkdirSync, writeFileSync } from 'node:fs';\nmkdirSync(`${process.env.CTK_THIRD_PARTY}/toy-data`, { recursive: true });\nwriteFileSync(`${process.env.CTK_THIRD_PARTY}/toy-data/answer.txt`, '42\\n');\n");
  // the suite's runner reads the data the fetch made
  writeFileSync(join(repo, 'a/data-run.mjs'), RUNNER.replace("new URL('./src/answer.txt', import.meta.url)", 'process.env.DATA'));
  git(repo, 'add', '-A');
  git(repo, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'the data suite');
  mkdirSync(join(repo, 'ticket/gate'), { recursive: true });
  writeFileSync(
    join(repo, 'ticket/gate/20-data.ts'),
    `import type { GateConfig } from '@go-go-golems/ctk-gate';
export default (g: GateConfig) => {
  g.fetch({ name: 'toy-data', what: 'the toy data', argv: ['node', 'a/fetch.mjs'] });
  g.suite({ name: 'test/a-data', what: 'reads the fetched data', cwd: 'a', argv: ['node', 'data-run.mjs'], list: ['node', 'data-run.mjs', 'list'], env: { DATA: '{thirdParty}/toy-data/answer.txt' }, report: 'records', arch: [${JSON.stringify(process.arch === 'arm64' ? 'arm64' : 'x64')}], jobs: 1, minutes: 0.05, timeout: 2, workspaces: ['a'], fetch: ['toy-data'], expect: { k: { min: 3 } }, tiers: ['full'] });
};
`,
  );
  assert.equal(gate(repo, ['link', 'ticket']).status, 0);
  const run = () => spawnSync(process.execPath, [join(repo, 'vendor/gate/bin/gate.ts'), 'test', '--here', '--base', 'main', '--suites', 'test/a-data'], { cwd: repo, encoding: 'utf8', timeout: 120_000, env: { ...process.env, NODE_TEST_CONTEXT: '', CTK_THIRD_PARTY: tp } });
  assert.ok(!existsSync(join(tp, 'toy-data')));
  const r = run();
  assert.equal(r.status, 0, `${r.stdout}\n${r.stderr}`);
  assert.match(r.stderr, /test\/a-data: fetch toy-data \(the toy data\) runs before its jobs, on each host that runs one: no host has its data yet/);
  assert.match(r.stdout, /^PASS .*: 3 items, 3 run/m);
  assert.ok(existsSync(join(tp, 'toy-data/answer.txt')));
  // the data is there now: no note
  assert.doesNotMatch(run().stderr, /no host has its data yet/);
});

test('toy: a ticket script numbered 45 imports #gate/lib.ts and joins its suite to test; test --here runs it (CTK-033 D0)', { timeout: 240_000 }, () => {
  const repo = toy('join');
  mkdirSync(join(repo, 'ticket/gate'), { recursive: true });
  const script = (imports: string, adds: string) => `import type { GateConfig } from '@go-go-golems/ctk-gate';
${imports}
export default (g: GateConfig) => {
  g.suite({ name: 'extra/a', what: "the ticket's suite", cwd: 'a', argv: ['node', 'run.mjs'], list: ['node', 'run.mjs', 'list'], report: 'records', arch: [ARCH], jobs: 1, minutes: 0.05, timeout: 2, workspaces: ['a'], expect: { k: { min: 3 } }, tiers: ['full'] });
  ${adds}
};
`;
  const JOIN = "g.join('test', { suites: ['extra/a'], when: 'reached', strength: 'required', why: \"the ticket's suite\" });";
  const plan = () => gate(repo, ['plan', 'test', '--base', 'main', '--changed', 'a/src/answer.txt']);
  // the old ways fail, and their errors say what to do: a relative import resolves in the ticket's folder; a replace of
  // an event the later 90-events.ts declares
  writeFileSync(join(repo, 'ticket/gate/45-x.ts'), script("import { ARCH } from './lib.ts';", JOIN));
  assert.equal(gate(repo, ['link', 'ticket']).status, 0);
  assert.match(plan().stderr, /45-x\.local\.ts: Cannot find module .*ticket\/gate\/lib\.ts.* \(a linked file's relative imports resolve from its own directory, ticket\/gate\/, not from \.gate\.d\/: import \.gate\.d\/'s shared code by name, as '#gate\/lib\.ts'\)/);
  writeFileSync(join(repo, 'ticket/gate/45-x.ts'), script("import { ARCH } from '#gate/lib.ts';", "g.event.replace('test', p => ({ ...p, take: [...p.take, { suites: ['extra/a'], when: 'reached', strength: 'required', why: 'w' }] }));"));
  assert.match(plan().stderr, /45-x\.local\.ts: event test: replace of an event no file before this one declared .*g\.join\('test', row\)/);
  // by name and joined: number 45 is fine
  writeFileSync(join(repo, 'ticket/gate/45-x.ts'), script("import { ARCH } from '#gate/lib.ts';", JOIN));
  const p = plan();
  assert.equal(p.status, 0, p.stderr);
  assert.match(p.stdout, /why: the ticket's suite \(g\.join in 45-x\.local\.ts\)\n +required +extra\/a/);
  const c = gate(repo, ['config']);
  assert.match(c.stdout, /45-x\.local\.ts -> ticket\/gate\/45-x\.ts \(this worktree's own\): 1 suite, 1 join\n/);
  assert.match(c.stdout, /1 row joined: test extra\/a by 45-x\.local\.ts/);
  const r = gate(repo, ['test', '--here', '--base', 'main']);
  assert.equal(r.status, 0, `${r.stdout}\n${r.stderr}`);
  assert.match(r.stderr, /required +extra\/a/);
  assert.match(r.stdout, /^pass +extra\/a /m);
  // a repository without the imports entry is told which one to add
  writeFileSync(join(repo, 'package.json'), `${JSON.stringify({ name: 'toy', private: true, type: 'module', workspaces: ['a', 'b'] })}\n`);
  assert.match(plan().stderr, /10-suites\.ts: .*#gate\/lib\.ts.* \(the repository's package\.json declares no such subpath import: "imports": \{ "#gate\/\*": "\.\/\.gate\.d\/\*" \}/);
});

test('toy: --also runs an opt-in suite beside the event\'s plan, which it does not filter (CTK-033 C4)', { timeout: 240_000 }, () => {
  const repo = toy('also');
  writeFileSync(join(repo, '.gate.d/50-b-on-request.mjs'), "export default g => { g.suite.replace('test/b', s => ({ ...s, optIn: true })); };\n");
  writeFileSync(join(repo, 'a/src/answer.txt'), '42\n\n');
  // without it: test/a only; test/b is opt-in
  const plain = gate(repo, ['plan', 'test', '--base', 'main', '--json']);
  assert.deepEqual((JSON.parse(plain.stdout) as RequestSpec[]).flatMap(q => q.demands.map(d => d.suite)), ['test/a']);
  const r = gate(repo, ['test', '--here', '--base', 'main', '--also', 'test/b']);
  assert.equal(r.status, 0, `${r.stdout}\n${r.stderr}`);
  assert.match(r.stderr, /required +test\/a[\s\S]*required +test\/b/);
  assert.match(r.stdout, /^PASS .*: 6 items, 6 run/m);
  assert.equal(gate(repo, ['plan', 'pr', '--base', 'main', '--also', 'test/b']).status, 2);
});

test('toy: a server command with an option it does not take exits 2 before it connects; its own options pass (CTK-033 C5)', () => {
  const repo = toy('server-args');
  // the toy declares no server (and the socket is one nobody listens on): a command that gets past its arguments fails
  // there instead
  const run = (args: string[]) => spawnSync(process.execPath, [join(repo, 'vendor/gate/bin/gate.ts'), ...args], { cwd: repo, encoding: 'utf8', timeout: 60_000, env: { ...process.env, NODE_TEST_CONTEXT: '', CTK_GATED_SOCKET: join(repo, 'nobody.sock') } });
  const bad = run(['wait', 'r766', '--detach']);
  assert.equal(bad.status, 2, bad.stderr);
  assert.match(bad.stderr, /^gate: wait: unknown option --detach \(wait takes --json FILE, --as-configured; to submit without waiting, pass --detach to the event\)$/m);
  assert.doesNotMatch(bad.stderr, /declares no server|nobody\.sock|ENOENT|ECONNREFUSED/);
  const good = run(['wait', 'r766', '--json', join(repo, 'v.json')]);
  assert.doesNotMatch(good.stderr, /unknown option/);
  assert.match(good.stderr, /declares no server|nobody\.sock|ENOENT|ECONNREFUSED/, 'it went on toward the server');
});

test('toy: a pr that changes the gate is refused while the server runs other gate code; a test is warned; the same code says nothing (CTK-033 B4)', { timeout: 240_000 }, async () => {
  const repo = toy('server-code');
  // a server declared (its host reachable by ssh in name only: nothing here gets as far as copying to it)
  writeFileSync(join(repo, '.gate.d/02-server.mjs'), "export default g => { g.host.replace('here', h => ({ ...h, ssh: 'nobody@nowhere.invalid' })); g.server({ host: 'here', hosts: ['here'], sshHosts: [], dir: '/tmp/none', socket: '/tmp/none.sock' }); };\n");
  const sock = join(tmp, 'server-code.sock');
  // the client must not block this process, which is the server
  const run = (args: string[]) =>
    new Promise<{ status: number | null; stderr: string }>(res => {
      const c = spawn(process.execPath, [join(repo, 'vendor/gate/bin/gate.ts'), ...args], { cwd: repo, env: { ...process.env, NODE_TEST_CONTEXT: '', CTK_GATED_SOCKET: sock } });
      let stderr = '';
      c.stderr.on('data', (d: Buffer) => (stderr += d.toString()));
      c.stdout.resume();
      c.on('close', status => res({ status, stderr }));
    });
  const serve = async (code: string) => {
    const s = new Server(new Local({ command: () => ({ argv: ['true'] }), host: { name: 'here', arch: 'x64', cores: 2 } }), sock, { code });
    await s.listen();
    return s;
  };
  const mine = gateCode(join(repo, 'vendor/gate'));
  writeFileSync(join(repo, 'vendor/gate/src/render.ts'), `${readFileSync(join(repo, 'vendor/gate/src/render.ts'), 'utf8')}\n// this branch changes the gate\n`);
  const changed = gateCode(join(repo, 'vendor/gate'));
  let s = await serve(mine);
  try {
    const pr = await run(['pr', '--base', 'main']);
    assert.equal(pr.status, 2, pr.stderr);
    assert.match(pr.stderr, new RegExp(`^gate: pr: this branch changes vendor/gate and the server runs other gate code ${mine.slice(0, 12)}; this tree's is ${changed.slice(0, 12)}: npm run gate -- server down, then server up from this tree$`, 'm'));
    const t = await run(['test', '--base', 'main']);
    assert.match(t.stderr, new RegExp(`the server runs gate code ${mine.slice(0, 12)}; this tree's vendor/gate is ${changed.slice(0, 12)}: its scheduler and executors are not this tree's`));
  } finally {
    await s.close();
  }
  // the server runs this tree's code: no word about it, and the pr gets as far as copying the tree (which fails here)
  s = await serve(changed);
  try {
    const pr = await run(['pr', '--base', 'main']);
    assert.doesNotMatch(pr.stderr, /gate code/);
    assert.doesNotMatch(pr.stderr, /server down, then server up/);
    assert.match(pr.stderr, /here unreachable|the copy to here failed/, pr.stderr);
  } finally {
    await s.close();
  }
});

test('toy: the client sends where a request comes from, and --json carries it (CTK-033 B5)', { timeout: 240_000 }, () => {
  const repo = toy('source');
  writeFileSync(join(repo, 'a/src/answer.txt'), '42\n\n');
  const out = join(tmp, 'source.json');
  const r = gate(repo, ['test', '--here', '--base', 'main', '--json', out]);
  assert.equal(r.status, 0, `${r.stdout}\n${r.stderr}`);
  const head = git(repo, 'rev-parse', '--short', 'HEAD').trim();
  assert.deepEqual((JSON.parse(readFileSync(out, 'utf8')) as { view: { source?: unknown } }[])[0]!.view.source, { head, dirty: true, branch: 'work', worktree: repo });
});

test('toy: status without ids lists this worktree\'s requests; --all lists everyone\'s (CTK-033 C8)', { timeout: 240_000 }, async () => {
  const repo = toy('status-mine');
  writeFileSync(join(repo, '.gate.d/02-server.mjs'), "export default g => { g.host.replace('here', h => ({ ...h, ssh: 'nobody@nowhere.invalid' })); g.server({ host: 'here', hosts: ['here'], sshHosts: [], dir: '/tmp/none', socket: '/tmp/none.sock' }); };\n");
  const sock = join(tmp, 'status-mine.sock');
  const server = new Server(new Local({ command: () => ({ argv: ['true'] }), host: { name: 'here', arch: 'x64', cores: 2 } }), sock);
  await server.listen();
  try {
    const { connect } = await import('../src/client.ts');
    const c = await connect(sock);
    const { demand, items } = await import('./sched-helpers.ts');
    const spec = (requester: string, task: string) => ({ requester, task, event: 'test' as const, tree: 'T', demands: [demand('f', items(1), { fixedMs: 10, perItemMs: 5, cores: 1, inputs: `in-${task}` })] });
    const own = await c.submit(spec('status-mine', 'my-task'));
    const other = await c.submit(spec('someone-else', 'their-task'));
    await Promise.all([c.wait(own), c.wait(other)]);
    c.close();
    const run = (args: string[]) =>
      new Promise<string>(res => {
        const p = spawn(process.execPath, [join(repo, 'vendor/gate/bin/gate.ts'), ...args], { cwd: repo, env: { ...process.env, NODE_TEST_CONTEXT: '', CTK_GATED_SOCKET: sock } });
        let out = '';
        p.stdout.on('data', (d: Buffer) => (out += d.toString()));
        p.stderr.resume();
        p.on('close', () => res(out));
      });
    const mine = await run(['status']);
    assert.match(mine, new RegExp(`my-task on T \\(${own}\\)`));
    assert.doesNotMatch(mine, /their-task/);
    const all = await run(['status', '--all']);
    assert.match(all, /my-task/);
    assert.match(all, /their-task/);
  } finally {
    await server.close();
  }
});

test('toy: log with a job id asks the server which request has its outcomes, and says so first (CTK-035 item 3)', { timeout: 120_000 }, async () => {
  const repo = toy('log-job');
  writeFileSync(join(repo, '.gate.d/02-server.mjs'), "export default g => { g.host.replace('here', h => ({ ...h, ssh: 'nobody@nowhere.invalid' })); g.server({ host: 'here', hosts: ['here'], sshHosts: [], dir: '/tmp/none', socket: '/tmp/none.sock' }); };\n");
  const sock = join(tmp, 'log-job.sock');
  const server = new Server(new Local({ command: () => ({ argv: ['true'] }), host: { name: 'here', arch: 'x64', cores: 2 } }), sock);
  await server.listen();
  try {
    const { connect } = await import('../src/client.ts');
    const c = await connect(sock);
    const { demand, items } = await import('./sched-helpers.ts');
    const id = await c.submit({ requester: 'log-job', task: 't', event: 'test', tree: 'T', demands: [demand('f', items(1), { fixedMs: 10, perItemMs: 5, cores: 1 })] });
    await c.wait(id);
    const job = (await c.ledger(id))[0]!.job!;
    c.close();
    const r = await new Promise<{ out: string; err: string; code: number | null }>(res => {
      const p = spawn(process.execPath, [join(repo, 'vendor/gate/bin/gate.ts'), 'log', job], { cwd: repo, env: { ...process.env, NODE_TEST_CONTEXT: '', CTK_GATED_SOCKET: sock } });
      let out = '';
      let err = '';
      p.stdout.on('data', (d: Buffer) => (out += d.toString()));
      p.stderr.on('data', (d: Buffer) => (err += d.toString()));
      p.on('close', code => res({ out, err, code }));
    });
    assert.equal(r.out.split('\n')[0], `${job} is a job of ${id}: npm run gate -- log ${id} --job ${job}`, `${r.out}\n${r.err}`);
    // this test's server runs jobs on this machine and reads no logs: what follows is that server's answer, not "no request jN"
    assert.doesNotMatch(r.err, /no request j/);
  } finally {
    await server.close();
  }
});

test('toy: status and wait of a superseded request say SUPERSEDED by its successor, never FAIL; wait exits 1 (CTK-035 item 4)', { timeout: 120_000 }, async () => {
  const repo = toy('superseded');
  writeFileSync(join(repo, '.gate.d/02-server.mjs'), "export default g => { g.host.replace('here', h => ({ ...h, ssh: 'nobody@nowhere.invalid' })); g.server({ host: 'here', hosts: ['here'], sshHosts: [], dir: '/tmp/none', socket: '/tmp/none.sock' }); };\n");
  const sock = join(tmp, 'superseded.sock');
  const server = new Server(new Local({ command: () => ({ argv: ['sleep', '30'] }), host: { name: 'here', arch: 'x64', cores: 1 } }), sock);
  await server.listen();
  try {
    const { connect } = await import('../src/client.ts');
    const c = await connect(sock);
    const { demand, items } = await import('./sched-helpers.ts');
    const spec = (inputs: string) => ({ requester: 'superseded', task: 't', event: 'checkpoint' as const, tree: 'T', demands: [demand('f', items(40), { fixedMs: 10, perItemMs: 5, cores: 1, inputs })] });
    const old = await c.submit(spec('a'));
    const next = await c.submit(spec('b'));
    assert.equal((await c.status(old)).state, 'superseded');
    await c.cancel(next);
    c.close();
    const run = (args: string[]) =>
      new Promise<{ out: string; code: number | null }>(res => {
        const p = spawn(process.execPath, [join(repo, 'vendor/gate/bin/gate.ts'), ...args], { cwd: repo, env: { ...process.env, NODE_TEST_CONTEXT: '', CTK_GATED_SOCKET: sock } });
        let out = '';
        p.stdout.on('data', (d: Buffer) => (out += d.toString()));
        p.stderr.resume();
        p.on('close', code => res({ out, code }));
      });
    const status = await run(['status', old]);
    assert.match(status.out, new RegExp(`^SUPERSEDED by ${next} after .* checkpoint t on T \\(${old}\\)\\n  0 items run, 40 not run \\(superseded\\)`), status.out);
    assert.doesNotMatch(status.out, /FAIL/);
    const wait = await run(['wait', old]);
    assert.equal(wait.code, 1, 'a superseded request did not pass');
    assert.match(wait.out, new RegExp(`^SUPERSEDED by ${next}  checkpoint t \\(${old}\\) on tree T after .*: 40 items, 0 run, 0 shared, 0 already proven, 40 not run\\n  its verdict is ${next}'s: npm run gate -- wait ${next}\\n$`), wait.out);
    const ledger = await run(['ledger', old]);
    assert.match(ledger.out, new RegExp(`40 not-run;.*\\n  not-run  f @x64  40 items \\(i1, i2, i3, …\\)  \\(superseded by ${next}\\)`), ledger.out);
  } finally {
    await server.close();
  }
});

test('toy: status --head lists the requests on this tree, anyone\'s, and this worktree\'s on a tree that differs only in ttmp/; not the others (CTK-035 item 6)', { timeout: 120_000 }, async () => {
  const repo = toy('head');
  writeFileSync(join(repo, '.gate.d/02-server.mjs'), "export default g => { g.host.replace('here', h => ({ ...h, ssh: 'nobody@nowhere.invalid' })); g.server({ host: 'here', hosts: ['here'], sshHosts: [], dir: '/tmp/none', socket: '/tmp/none.sock' }); g.inert(['ttmp/']); };\n");
  const { treeInfo } = await import('../cache.ts');
  const tree = () => treeInfo(repo).hash.slice(0, 16);
  // before the diary; with a source change (then undone); now, with the diary written
  const before = tree();
  writeFileSync(join(repo, 'a/src/answer.txt'), '43\n');
  const elsewhere = tree();
  writeFileSync(join(repo, 'a/src/answer.txt'), '42\n');
  mkdirSync(join(repo, 'ttmp'));
  writeFileSync(join(repo, 'ttmp/diary.md'), 'Step 9: the checkpoint passed\n');
  const now = tree();
  assert.equal(new Set([before, elsewhere, now]).size, 3);
  const sock = join(tmp, 'head.sock');
  const WORKER = fileURLToPath(new URL('./fixtures/worker.mjs', import.meta.url));
  const server = new Server(new Local({ command: () => ({ argv: [process.execPath, WORKER, '1'] }), host: { name: 'here', arch: 'x64', cores: 2 } }), sock);
  await server.listen();
  try {
    const { connect } = await import('../src/client.ts');
    const c = await connect(sock);
    const { demand, items } = await import('./sched-helpers.ts');
    // planned with the toy's configuration, as a client stamps it (status --head counts a request only under the same)
    const stamp = { hash: (await loadConfig(repo)).hash, files: [] };
    const send = async (requester: string, task: string, event: 'test' | 'checkpoint', t: string) => {
      const id = await c.submit({ requester, task, event, tree: t, config: stamp, demands: [demand('f', items(3), { fixedMs: 10, perItemMs: 5, cores: 1, inputs: `${task}-${t}` })] });
      await c.wait(id);
      return id;
    };
    const exact = await send('coordinator', 'pr-check', 'test', now);
    const near = await send('head', 'mine', 'checkpoint', before);
    const notNear = await send('head', 'other', 'test', elsewhere);
    const notMine = await send('coordinator', 'theirs', 'checkpoint', before);
    c.close();
    const r = await new Promise<{ out: string; err: string; code: number | null }>(res => {
      const p = spawn(process.execPath, [join(repo, 'vendor/gate/bin/gate.ts'), 'status', '--head'], { cwd: repo, env: { ...process.env, NODE_TEST_CONTEXT: '', CTK_GATED_SOCKET: sock } });
      let out = '';
      let err = '';
      p.stdout.on('data', (d: Buffer) => (out += d.toString()));
      p.stderr.on('data', (d: Buffer) => (err += d.toString()));
      p.on('close', code => res({ out, err, code }));
    });
    assert.equal(r.code, 0, `${r.out}\n${r.err}`);
    const lines = r.out.trimEnd().split('\n');
    assert.match(lines[0]!, new RegExp(`^tree ${now}: HEAD [0-9a-f]{7} with changes, on work$`));
    assert.match(r.out, new RegExp(`^ {2}test {8}PASS {8}${exact} .*\\(sent by coordinator\\)$`, 'm'));
    assert.match(r.out, new RegExp(`^ {2}checkpoint {2}PASS {8}${near} .*\\(its tree differs only in ttmp/\\)$`, 'm'));
    assert.doesNotMatch(r.out, new RegExp(`${notNear}|${notMine}`));
    // the toy declares test and pr (no checkpoint): pr is next, sent by the coordinator
    assert.deepEqual(lines.slice(-2), [`proven on this tree: test (${exact}), checkpoint (${near})`, 'missing: no passing pr on this tree (npm run gate -- pr; sent by the coordinator)']);
  } finally {
    await server.close();
  }
});

test("toy: status --head counts a request only under this checkout's configuration: a .local script under ttmp/ edited after the test is not proven by it (CTK-035 item 6)", { timeout: 120_000 }, async () => {
  const repo = toy('head-config');
  writeFileSync(join(repo, '.gate.d/02-server.mjs'), "export default g => { g.host.replace('here', h => ({ ...h, ssh: 'nobody@nowhere.invalid' })); g.server({ host: 'here', hosts: ['here'], sshHosts: [], dir: '/tmp/none', socket: '/tmp/none.sock' }); g.inert(['ttmp/']); };\n");
  // a ticket's own script, linked into .gate.d/ as a .local file: part of the configuration, under the inert ttmp/
  mkdirSync(join(repo, 'ttmp/T-1/gate'), { recursive: true });
  const data = 'ttmp/T-1/check.txt';
  writeFileSync(join(repo, data), 'before');
  const script = (timeout: number) => `export default g => { g.suite.replace('test/b', s => ({ ...s, inputs: { ...s.inputs, paths: ['${data}'] }, timeout: ${timeout} })); };\n`;
  writeFileSync(join(repo, 'ttmp/T-1/gate/50-slow-b.mjs'), script(10));
  assert.equal(gate(repo, ['link', 'ttmp/T-1']).status, 0);
  const { treeInfo } = await import('../cache.ts');
  const tree = () => treeInfo(repo).hash.slice(0, 16);
  const sock = join(tmp, 'head-config.sock');
  const WORKER = fileURLToPath(new URL('./fixtures/worker.mjs', import.meta.url));
  const server = new Server(new Local({ command: () => ({ argv: [process.execPath, WORKER, '1'] }), host: { name: 'here', arch: 'x64', cores: 2 } }), sock);
  await server.listen();
  const head = () =>
    new Promise<{ out: string; err: string; code: number | null }>(res => {
      const p = spawn(process.execPath, [join(repo, 'vendor/gate/bin/gate.ts'), 'status', '--head'], { cwd: repo, env: { ...process.env, NODE_TEST_CONTEXT: '', CTK_GATED_SOCKET: sock } });
      let out = '';
      let err = '';
      p.stdout.on('data', (d: Buffer) => (out += d.toString()));
      p.stderr.on('data', (d: Buffer) => (err += d.toString()));
      p.on('close', code => res({ out, err, code }));
    });
  try {
    const { connect } = await import('../src/client.ts');
    const c = await connect(sock);
    const { demand, items } = await import('./sched-helpers.ts');
    // a test planned with the script as it is
    const before = (await loadConfig(repo)).hash;
    const id = await c.submit({ requester: 'head-config', task: 't', event: 'test', tree: tree(), config: { hash: before, files: [] }, demands: [demand('f', items(3), { fixedMs: 10, perItemMs: 5, cores: 1 })] });
    await c.wait(id);
    c.close();
    const counted = await head();
    assert.equal(counted.code, 0, `${counted.out}\n${counted.err}`);
    assert.match(counted.out, /^proven on this tree: test \(r\d+\)$/m, counted.out);
    // Changing the test data, with identical linked configuration, invalidates this nearby pass.
    writeFileSync(join(repo, data), 'after');
    assert.equal((await loadConfig(repo)).hash, before);
    const changed = await head();
    assert.equal(changed.code, 0, changed.err);
    assert.doesNotMatch(changed.out, /^proven on this tree: test \(/m, changed.out);
    writeFileSync(join(repo, data), 'before');
    // With the data restored, only the linked configuration text changes.
    writeFileSync(join(repo, 'ttmp/T-1/gate/50-slow-b.mjs'), script(20));
    const after = (await loadConfig(repo)).hash;
    assert.notEqual(after, before);
    const r = await head();
    assert.equal(r.code, 0, `${r.out}\n${r.err}`);
    assert.match(r.out, new RegExp(`^ {2}test {8}PASS {8}${id} .*\\(its tree differs only in ttmp/; its configuration differs: config ${before.slice(0, 12)}, this checkout's ${after.slice(0, 12)}\\)$`, 'm'), r.out);
    assert.deepEqual(r.out.trimEnd().split('\n').slice(-2), ['proven on this tree: nothing', 'missing: no passing test on this tree (npm run gate -- test; sent by an agent)']);
  } finally {
    await server.close();
  }
});

test("toy: status --head proves an event only when every request of its submission passed: a pr's campaign running, then failed; a request without a record (CTK-035 item 6)", { timeout: 120_000 }, async () => {
  const repo = toy('head-submission');
  writeFileSync(join(repo, '.gate.d/02-server.mjs'), "export default g => { g.host.replace('here', h => ({ ...h, ssh: 'nobody@nowhere.invalid' })); g.server({ host: 'here', hosts: ['here'], sshHosts: [], dir: '/tmp/none', socket: '/tmp/none.sock' }); };\n");
  // pr plans the campaigns its change reaches
  writeFileSync(join(repo, '.gate.d/95-campaigns.mjs'), "export default g => { g.event.replace('pr', p => ({ ...p, campaigns: 'once' })); };\n");
  const { treeInfo } = await import('../cache.ts');
  const tree = treeInfo(repo).hash.slice(0, 16);
  // the campaign's runner holds until the test lets it go, then fails every item named bad…
  const release = join(tmp, 'head-submission.release');
  const hold = join(tmp, 'head-submission-hold.mjs');
  writeFileSync(
    hold,
    "import { appendFileSync, existsSync, readFileSync } from 'node:fs';\nwhile (!existsSync(process.argv[2])) await new Promise(r => setTimeout(r, 20));\nfor (const item of readFileSync(process.env.GATED_ITEMS, 'utf8').split('\\n').filter(Boolean)) appendFileSync(process.env.GATED_RESULTS, JSON.stringify({ item, outcome: item.startsWith('bad') ? 'fail' : 'pass' }) + '\\n');\n",
  );
  const sock = join(tmp, 'head-submission.sock');
  const WORKER = fileURLToPath(new URL('./fixtures/worker.mjs', import.meta.url));
  const ex = new Local({ command: job => ({ argv: job.family === 'fuzz' ? [process.execPath, hold, release] : [process.execPath, WORKER, '1'] }), host: { name: 'here', arch: 'x64', cores: 2 } });
  // each item's outcome as a record, as a remote executor keeps them: status --head judges a request by its records, and
  // Local keeps none
  const sent = new Map<string, RequestSpec['demands']>();
  Object.assign(ex, {
    records: (id: string) => {
      const failed = new Set(ex.sched.view(id).failures.map(x => `${x.family}#${x.item}`));
      return (sent.get(id) ?? []).map(d => ({ family: d.family, variant: d.variant, arch: d.arch, strength: d.strength, items: d.items.length, jobs: [], lines: d.items.map(item => ({ schema: 'ctk-records/2', item, key: 'seed', outcome: failed.has(`${d.family}#${item}`) ? 'fail' : 'pass', ms: 1 })) }));
    },
  });
  const server = new Server(ex, sock);
  await server.listen();
  const head = () =>
    new Promise<string>((res, rej) => {
      const p = spawn(process.execPath, [join(repo, 'vendor/gate/bin/gate.ts'), 'status', '--head'], { cwd: repo, env: { ...process.env, NODE_TEST_CONTEXT: '', CTK_GATED_SOCKET: sock } });
      let out = '';
      let err = '';
      p.stdout.on('data', (d: Buffer) => (out += d.toString()));
      p.stderr.on('data', (d: Buffer) => (err += d.toString()));
      p.on('close', code => (code === 0 ? res(out) : rej(new Error(`status --head exited ${code}: ${out}\n${err}`))));
    });
  try {
    const { connect } = await import('../src/client.ts');
    const c = await connect(sock);
    const submit = async (spec: RequestSpec) => {
      const id = await c.submit(spec);
      sent.set(id, spec.demands);
      return id;
    };
    const { demand, items } = await import('./sched-helpers.ts');
    const config = { hash: (await loadConfig(repo)).hash, files: [] };
    const base = { requester: 'head-submission', tree, config };
    const f = (inputs: string) => demand('f', items(3), { fixedMs: 10, perItemMs: 5, cores: 1, inputs });
    // as the client sends them (submitAll): a test; then a pr and the campaign its change reaches
    const t = await submit({ ...base, task: 't', event: 'test', demands: [f('t')], submission: { event: 'test', size: 1 } });
    await c.wait(t);
    const p = await submit({ ...base, task: 't', event: 'pr', demands: [f('p')], submission: { event: 'pr', size: 2 } });
    const k = await submit({ ...base, task: 't/fuzz', event: 'campaign', demands: [demand('fuzz', ['bad1', 'bad2'], { fixedMs: 10, perItemMs: 5, cores: 1, inputs: 'k', preemptible: true })], submission: { event: 'pr', size: 2, first: p } });
    await c.wait(p);
    // it cannot end before the test lets it go
    assert.equal((await c.status(k))?.state, 'active');
    // the pr's own request passed; its campaign runs: the pr is not proven
    const running = await head();
    assert.match(running, new RegExp(`^ {2}pr {10}PASS {8}${p} .*\\(with campaign ${k}: running\\)$`, 'm'), running);
    assert.match(running, new RegExp(`^ {2}campaign {4}RUNNING {5}${k} .*\\(sent with pr ${p}\\)$`, 'm'), running);
    assert.deepEqual(running.trimEnd().split('\n').slice(-2), [`proven on this tree: test (${t})`, `missing: no passing pr on this tree (${k} is running: npm run gate -- wait ${k}; sent by the coordinator)`], running);
    // the campaign fails: the line says what failed
    writeFileSync(release, '');
    await c.wait(k);
    const failed = await head();
    assert.match(failed, new RegExp(`^ {2}pr {10}PASS {8}${p} .*\\(with campaign ${k}: failed\\)$`, 'm'), failed);
    assert.match(failed, new RegExp(`^ {2}campaign {4}FAIL {8}${k} .*: fuzz @x64 \\(sent with pr ${p}\\)$`, 'm'), failed);
    assert.deepEqual(failed.trimEnd().split('\n').slice(-2), [`proven on this tree: test (${t})`, `missing: no passing pr on this tree (campaign ${k} failed: fuzz @x64; npm run gate -- pr; sent by the coordinator)`], failed);
    // a pr from a client that recorded no submission, where the configuration plans campaigns: its campaigns are not known
    const q = await submit({ ...base, task: 't', event: 'pr', demands: [f('q')] });
    await c.wait(q);
    c.close();
    const legacy = await head();
    assert.match(legacy, new RegExp(`^ {2}pr {10}PASS {8}${q} .*\\(its submission is not recorded: its campaigns are not known\\)$`, 'm'), legacy);
    assert.deepEqual(legacy.trimEnd().split('\n').slice(-2), [`proven on this tree: test (${t})`, 'missing: no passing pr on this tree (npm run gate -- pr; sent by the coordinator)'], legacy);
  } finally {
    await server.close();
  }
});
