// The tree hash (untracked files in, ignored ones out, the real index untouched) and the cache key.

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { cacheKey } from '../agent.ts';
import { treeFiles, treeInfo } from '../cache.ts';
import { SUITES } from '../suites.ts';

const git = (dir: string, ...args: string[]) =>
  execFileSync('git', ['-C', dir, '-c', 'user.email=gate@test', '-c', 'user.name=gate', ...args], { encoding: 'utf8' });

test('tree hash: the worktree as git add -A sees it, without touching the index', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ctk-gate-tree-'));
  try {
    git(dir, 'init', '-q');
    writeFileSync(join(dir, '.gitignore'), 'out/\n');
    writeFileSync(join(dir, 'a.txt'), 'a\n');
    git(dir, 'add', '-A');
    git(dir, 'commit', '-q', '-m', 'one');
    const clean = treeInfo(dir);
    assert.equal(clean.dirty, false);
    assert.equal(clean.hash, git(dir, 'rev-parse', 'HEAD^{tree}').trim());
    // ignored files change nothing
    mkdirSync(join(dir, 'out'));
    writeFileSync(join(dir, 'out', 'build.o'), 'x');
    assert.equal(treeInfo(dir).hash, clean.hash);
    // an untracked file does, and the real index stays as it was
    writeFileSync(join(dir, 'b.txt'), 'b\n');
    const withB = treeInfo(dir);
    assert.notEqual(withB.hash, clean.hash);
    assert.equal(withB.dirty, true);
    assert.equal(git(dir, 'status', '--porcelain').trim(), '?? b.txt');
    // the same content, the same hash
    assert.equal(treeInfo(dir).hash, withB.hash);
    // a deleted tracked file leaves the copy's list
    rmSync(join(dir, 'a.txt'));
    assert.deepEqual(treeFiles(dir).sort(), ['.gitignore', 'b.txt']);
    assert.notEqual(treeInfo(dir).hash, withB.hash);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('cache key: the tree, the suite definition and the toolchain each change it', () => {
  const s = SUITES.find(x => x.name === 'spec/native')!;
  const tc = { node: 'v24.18.0', arch: 'x64', platform: 'linux', tools: { clang: 'clang 18' } };
  const k = cacheKey('t1', s, tc);
  assert.equal(cacheKey('t1', s, tc), k);
  assert.notEqual(cacheKey('t2', s, tc), k);
  assert.notEqual(cacheKey('t1', { ...s, expect: { v1: { min: 1 } } }, tc), k);
  assert.notEqual(cacheKey('t1', s, { ...tc, node: 'v26.8.1' }), k);
  assert.notEqual(cacheKey('t1', s, { ...tc, tools: { clang: 'clang 19' } }), k);
});
