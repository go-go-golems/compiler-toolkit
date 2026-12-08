// Enforced runs (enforce.ts): a job in a copy of its declared inputs fails, naming the file, when it reads another file
// of the tree, even when it copes with the miss; declarations and the fingerprint (inputs.ts). The runs are real: a
// small git repository holding this gate, run through the agent on a made-up host.

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test, { after } from 'node:test';
import { fileURLToPath } from 'node:url';
import { haveStrace, missedPaths, outsideReads, readTraces } from '../enforce.ts';
import { runGate } from '../gate.ts';
import { fingerprint, globRe, HARNESS_FILES, matcher, resolve } from '../inputs.ts';
import { SUITES } from '../suites.ts';
import type { Host, Suite } from '../types.ts';
import { coresAllowed } from './helpers.ts';

const GATE = dirname(dirname(fileURLToPath(import.meta.url)));
const tmp = mkdtempSync(join(tmpdir(), 'ctk-gate-enforce-'));
after(() => { if (!process.env.KEEP) rmSync(tmp, { recursive: true, force: true }); });

test('globs: `*` within a segment, `**` across them, `!` takes away, a plain directory takes what is under it', () => {
  assert.ok(globRe('apps/c/src').test('apps/c/src/x/y.ts') && !globRe('apps/c/src').test('apps/c/srcx'));
  assert.ok(globRe('apps/*/package.json').test('apps/c/package.json') && !globRe('apps/*/package.json').test('apps/c/x/package.json'));
  assert.ok(globRe('apps/c/**/*.md').test('apps/c/README.md') && globRe('apps/c/**/*.md').test('apps/c/docs/a.md'));
  const m = matcher(['apps/c/**', '!apps/c/test/**', '!apps/c/**/*.md', 'apps/c/test/keep.ts']);
  assert.deepEqual(['apps/c/src/a.ts', 'apps/c/test/b.ts', 'apps/c/test/keep.ts', 'apps/c/README.md'].map(m), [true, false, true, false]);
});

test('declarations: every suite resolves; its own workspace and the root files are inputs; nothing reads ttmp/', () => {
  const ws = [
    { dir: 'packages/toolkit', name: '@go-go-golems/compiler-toolkit', deps: [] },
    { dir: 'apps/c', name: 'c', deps: ['@go-go-golems/compiler-toolkit'] },
  ];
  for (const s of SUITES) {
    const r = resolve(s, ws);
    assert.ok(r.globs.includes('package-lock.json') && r.tools.includes('node'), s.name);
    assert.ok(!r.globs.some(g => g.startsWith('ttmp')), s.name);
    if (s.inputs?.unenforced) assert.ok(s.inputs.unenforced.length > 20, `${s.name}: why it cannot be enforced`);
  }
  const zlib = resolve(SUITES.find(s => s.name === 'realworld/zlib/native')!, ws);
  const files = ['apps/c/src/a.ts', 'apps/c/realworld/zlib/manifest.json', 'apps/c/realworld/lua/manifest.json', 'apps/c/test/a.test.ts', 'packages/toolkit/src/x.ts', 'packages/toolkit/test/x.test.ts', 'ttmp/x/a.md'];
  const index = new Map(files.map(f => [f, `id-${f}`]));
  const reads = files.filter(f => fingerprint({ ...zlib, globs: zlib.globs }, new Map([[f, 'a']]), {}, null) !== fingerprint(zlib, new Map([[f, 'b']]), {}, null));
  assert.deepEqual(reads, ['apps/c/src/a.ts', 'apps/c/realworld/zlib/manifest.json', 'packages/toolkit/src/x.ts']);
  // a known toolchain and pinned data make a fingerprint comparable; without either it ends in `?`
  const pins = Object.fromEntries(zlib.data.map(d => [d, 'sha']));
  const tc = { node: 'v24', cc: 'cc 13', clang: 'clang 18' };
  assert.match(fingerprint(zlib, index, pins, tc), /^[0-9a-f]{16}$/);
  assert.match(fingerprint(zlib, index, {}, tc), /\?$/);
  assert.match(fingerprint(zlib, index, pins, null), /\?$/);
  // a version only the suite does not declare leaves its fingerprint alone; one it declares changes it
  assert.equal(fingerprint(zlib, index, pins, { ...tc, gcc: 'gcc 12' }), fingerprint(zlib, index, pins, { ...tc, gcc: 'gcc 13' }));
  assert.notEqual(fingerprint(zlib, index, pins, tc), fingerprint(zlib, index, pins, { ...tc, clang: 'clang 19' }));
  // how it runs is part of it: its definition (not its expectations) and the harness (tools/gate's code but the suite
  // table and the events)
  const def = SUITES.find(s => s.name === 'realworld/zlib/native')!;
  const fp = (s: typeof def, idx = index) => fingerprint(resolve(s, ws), idx, pins, tc);
  assert.notEqual(fp(def), fp({ ...def, argv: [...def.argv, '--opt'] }));
  assert.equal(fp(def), fp({ ...def, expect: {}, minutes: 99, tiers: [] }));
  assert.notEqual(fp(def), fp(def, new Map([...index, ['tools/gate/job.ts', 'a']])));
  assert.equal(fp(def), fp(def, new Map([...index, ['tools/gate/suites.ts', 'a'], ['tools/gate/events.ts', 'b'], ['tools/gate/refs.ts', 'c'], ['tools/gate/test/x.test.ts', 'd']])));
});

test('the harness in the fingerprint is what a job runs: the import closure of agent.ts and job.ts, the reporter, hosts.ts', () => {
  const dir = join(dirname(fileURLToPath(import.meta.url)), '..');
  const seen = new Set<string>();
  const todo = ['agent.ts', 'job.ts'];
  for (let f = todo.pop(); f !== undefined; f = todo.pop()) {
    if (seen.has(f)) continue;
    seen.add(f);
    for (const m of readFileSync(join(dir, f), 'utf8').matchAll(/(?:from|import\()\s*'\.\/([\w.-]+\.ts)'/g)) todo.push(m[1]!);
  }
  seen.delete('suites.ts'); // each suite's definition stands for it
  const want = [...seen, 'reporter.ts', 'hosts.ts'].map(f => `tools/gate/${f}`).sort();
  assert.deepEqual([...HARNESS_FILES].sort(), want);
});

test("strace's failed calls: absolute, relative to a directory descriptor or to the job's directory; only the tree's files count", () => {
  const trace = [
    'openat(AT_FDCWD, "/s/apps/c/test/data.txt", O_RDONLY|O_CLOEXEC) = -1 ENOENT (No such file or directory)',
    'newfstatat(3</s/apps/c>, "README.md", 0x7ffc, 0) = -1 ENOENT (No such file or directory)',
    'statx(AT_FDCWD, "w/x\\"y.ts", AT_STATX_SYNC_AS_STAT, STATX_ALL, 0x7ffc) = -1 ENOENT (No such file or directory)',
    'openat(AT_FDCWD</s/apps>, "c/test/x.ts", O_RDONLY|O_CLOEXEC) = -1 ENOENT (No such file or directory)',
    'access("/usr/lib/libfoo.so", R_OK) = -1 ENOENT (No such file or directory)',
    'openat(AT_FDCWD, "/s/apps/c/src/a.ts", O_RDONLY) = -1 EACCES (Permission denied)',
  ].join('\n');
  const missed = missedPaths(trace, '/s/apps/c');
  assert.deepEqual(missed, ['/s/apps/c/test/data.txt', '/s/apps/c/README.md', '/s/apps/c/w/x"y.ts', '/s/apps/c/test/x.ts', '/usr/lib/libfoo.so']);
  const all = ['apps/c/test/data.txt', 'apps/c/README.md', 'apps/c/src/a.ts', 'packages/mid/src/m.ts'];
  const links = new Map([['node_modules/@x/mid', 'packages/mid']]);
  assert.deepEqual(outsideReads([...missed, '/s/node_modules/@x/mid/src/m.ts', '/s/node_modules/typescript/x', '/s/apps'], '/s', all, new Set(['apps/c/src/a.ts']), links), [
    'apps/c/README.md',
    'apps/c/test/data.txt',
    'packages/mid/src/m.ts',
  ]);
});

/** a git repository with this gate in tools/gate and two data files outside it */
function repo(): string {
  const dir = join(tmp, 'repo');
  for (const e of readdirSync(GATE)) if (e !== 'out' && e !== 'node_modules') cpSync(join(GATE, e), join(dir, 'tools/gate', e), { recursive: true });
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'fake', private: true, workspaces: ['tools/gate'] }));
  mkdirSync(join(dir, 'w'));
  writeFileSync(join(dir, 'w', 'declared.txt'), 'declared\n');
  writeFileSync(join(dir, 'w', 'other.txt'), 'other\n');
  const git = (...a: string[]) => execFileSync('git', ['-C', dir, '-c', 'user.email=gate@test', '-c', 'user.name=gate', ...a], { stdio: 'ignore' });
  git('init', '-q');
  git('add', '-A');
  git('commit', '-q', '-m', 'fake');
  return dir;
}

const node = (name: string, js: string, over: Partial<Suite> = {}): Suite => ({
  name,
  what: name,
  cwd: '.',
  argv: [process.execPath, '-e', js],
  report: 'exit',
  arch: ['x64'],
  jobs: 1,
  minutes: 0.1,
  timeout: 1,
  workspaces: ['tools/gate'],
  inputs: { paths: ['w/declared.txt'] },
  expect: { ok: { min: 1 } },
  tiers: ['full'],
  ...over,
});

test('an enforced run: a declared read passes; a read outside the inputs fails by name, even one the job copes with', { skip: !haveStrace() && 'no strace here' }, async () => {
  const dir = repo();
  const host: Host = { name: 'fake', arch: 'x64', root: join(tmp, 'host'), env: {}, cores: coresAllowed().slice(0, 2), slots: 1, copy: true };
  const suites = [
    node('declared', "require('fs').readFileSync('w/declared.txt')"),
    node('outside', "require('fs').readFileSync('w/other.txt')"),
    node('copes', "require('fs').existsSync('w/other.txt')"),
    node('unenforced', "require('fs').readFileSync('w/other.txt')", { inputs: { paths: ['w/declared.txt'], unenforced: 'a test of a suite that says why it runs in the whole tree' } }),
  ];
  const run = await runGate({ repo: dir, tier: 'full', suites, hosts: { fake: host }, hostNames: ['fake'], out: join(tmp, 'out'), deps: 'none', noCache: true, enforce: true });
  const bad = (s: string) => run.verdicts.filter(v => v.suite === s && !v.ok).map(v => v.message);
  assert.deepEqual(bad('declared'), []);
  assert.deepEqual(bad('unenforced'), []);
  assert.ok(bad('outside').some(m => /read outside its inputs: w\/other\.txt/.test(m)), bad('outside').join('\n'));
  assert.deepEqual(bad('copes').length, 1);
  assert.match(bad('copes')[0]!, /^copes on fake: read outside its inputs: w\/other\.txt \(declare them/);
  const job = (s: string) => run.jobs.find(j => j.suite === s)!;
  assert.deepEqual([job('declared').enforced?.traced, job('outside').outside, job('unenforced').enforced], [true, ['w/other.txt'], undefined]);
  // every job carries its fingerprint, with the host's toolchain
  assert.ok(run.jobs.every(j => /^[0-9a-f]{16}$/.test(j.inputs ?? '')), JSON.stringify(run.jobs.map(j => j.inputs)));
  assert.equal(run.verdict, 'fail');
});

test("a build's traces: hundreds of thousands of failed calls, each path once (no spread onto the stack)", () => {
  const dir = mkdtempSync(join(tmpdir(), 'gate-traces-'));
  try {
    const line = (i: number) => `openat(AT_FDCWD, "/s/inc${i % 50}/stdio.h", O_RDONLY) = -1 ENOENT (No such file or directory)`;
    writeFileSync(join(dir, 't.1'), Array.from({ length: 300_000 }, (_, i) => line(i)).join('\n'));
    writeFileSync(join(dir, 't.2'), line(7));
    const got = readTraces(dir, 't', '/s');
    assert.equal(got.length, 50);
    assert.ok(got.includes('/s/inc7/stdio.h'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
