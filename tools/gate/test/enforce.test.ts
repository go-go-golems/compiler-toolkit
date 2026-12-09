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
import { fingerprint, globRe, HARNESS_FILES, matcher, resolve } from '../inputs.ts';
import { resolveOpts, SUITES } from './repo.ts';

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
    const r = resolve(s, ws, resolveOpts);
    assert.ok(r.globs.includes('package-lock.json') && r.tools.includes('node'), s.name);
    assert.ok(!r.globs.some(g => g.startsWith('ttmp')), s.name);
    if (s.inputs?.unenforced) assert.ok(s.inputs.unenforced.length > 20, `${s.name}: why it cannot be enforced`);
  }
  const zlib = resolve(SUITES.find(s => s.name === 'realworld/zlib/native')!, ws, resolveOpts);
  const T = { tool: 'tools/gate' };
  const files = ['apps/c/src/a.ts', 'apps/c/realworld/zlib/manifest.json', 'apps/c/realworld/lua/manifest.json', 'apps/c/test/a.test.ts', 'packages/toolkit/src/x.ts', 'packages/toolkit/test/x.test.ts', 'ttmp/x/a.md'];
  const index = new Map(files.map(f => [f, `id-${f}`]));
  const reads = files.filter(f => fingerprint({ ...zlib, globs: zlib.globs }, new Map([[f, 'a']]), {}, null, T) !== fingerprint(zlib, new Map([[f, 'b']]), {}, null, T));
  assert.deepEqual(reads, ['apps/c/src/a.ts', 'apps/c/realworld/zlib/manifest.json', 'packages/toolkit/src/x.ts']);
  // a known toolchain and pinned data make a fingerprint comparable; without either it ends in `?`
  const pins = Object.fromEntries(zlib.data.map(d => [d, 'sha']));
  const tc = { node: 'v24', cc: 'cc 13', clang: 'clang 18' };
  assert.match(fingerprint(zlib, index, pins, tc, T), /^[0-9a-f]{16}$/);
  assert.match(fingerprint(zlib, index, {}, tc, T), /\?$/);
  assert.match(fingerprint(zlib, index, pins, null, T), /\?$/);
  // a version only the suite does not declare leaves its fingerprint alone; one it declares changes it
  assert.equal(fingerprint(zlib, index, pins, { ...tc, gcc: 'gcc 12' }, T), fingerprint(zlib, index, pins, { ...tc, gcc: 'gcc 13' }, T));
  assert.notEqual(fingerprint(zlib, index, pins, tc, T), fingerprint(zlib, index, pins, { ...tc, clang: 'clang 19' }, T));
  // how it runs is part of it: its definition (not its expectations), the harness (the gate's job code where the gate
  // is in the tree: not its planner, its server, its tests), and what the caller adds
  const def = SUITES.find(s => s.name === 'realworld/zlib/native')!;
  const fp = (s: typeof def, idx = index, o: { tool: string; extra?: string[] } = T) => fingerprint(resolve(s, ws, resolveOpts), idx, pins, tc, o);
  assert.notEqual(fp(def), fp({ ...def, argv: [...def.argv, '--opt'] }));
  assert.equal(fp(def), fp({ ...def, expect: {}, minutes: 99, tiers: [] }));
  // what only schedules it is not (CTK-JS-010): its timeout, its worker counts, its memory and failure notes keep its
  // key; what it runs, its lister, its environment, how it reports and what it reads change it
  assert.equal(fp(def), fp({ ...def, timeout: def.timeout + 5, jobs: def.jobs + 2, upTo: 16, batch: 3, memoryHeavy: 'big', failuresAllowed: 'why', optIn: true }));
  assert.notEqual(fp(def), fp({ ...def, list: [...(def.list ?? []), '--more'] }));
  assert.notEqual(fp(def), fp({ ...def, env: { X: '1' } }));
  assert.notEqual(fp(def), fp({ ...def, report: 'exit' }));
  assert.notEqual(fp(def), fp({ ...def, cwd: 'apps' }));
  assert.notEqual(fp(def), fp({ ...def, inputs: { ...def.inputs, paths: ['tools/gate/README.md'] } }, new Map([...index, ['tools/gate/README.md', 'r']])));
  assert.notEqual(fp(def), fp(def, new Map([...index, ['tools/gate/job.ts', 'a']])));
  assert.equal(fp(def), fp(def, new Map([...index, ['tools/gate/src/plan.ts', 'a'], ['tools/gate/config.ts', 'b'], ['tools/gate/refs.ts', 'c'], ['tools/gate/test/x.test.ts', 'd']])));
  // the harness is where the gate is: elsewhere in a tree, its files there count, and those under tools/gate do not
  assert.equal(fp(def, new Map([...index, ['vendor/gate/job.ts', 'a']]), T), fp(def));
  assert.notEqual(fp(def, new Map([...index, ['vendor/gate/job.ts', 'a']]), { tool: 'vendor/gate' }), fp(def, new Map([...index, ['vendor/gate/job.ts', 'b']]), { tool: 'vendor/gate' }));
  // the caller's lines (the hosts' environment, a worktree's .local files) are part of it
  assert.notEqual(fp(def, index, { ...T, extra: ['local abc'] }), fp(def));
});

test('the harness in the fingerprint is what a job runs: the import closure of agent.ts and job.ts, and the reporter', () => {
  const dir = join(dirname(fileURLToPath(import.meta.url)), '..');
  const seen = new Set<string>();
  const todo = ['agent.ts', 'job.ts'];
  for (let f = todo.pop(); f !== undefined; f = todo.pop()) {
    if (seen.has(f)) continue;
    seen.add(f);
    for (const m of readFileSync(join(dir, f), 'utf8').matchAll(/(?:from|import\()\s*'\.\/([\w.-]+\.ts)'/g)) todo.push(m[1]!);
  }
  const want = [...seen, 'reporter.ts'].sort();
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
