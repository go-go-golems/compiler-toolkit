// The tree hash: untracked files in, ignored ones out, the real index untouched.

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { changedFiles } from '../select.ts';
import { materialize, treeIndex, treeInfo } from '../cache.ts';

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
    const dest = mkdtempSync(join(tmpdir(), 'ctk-export-'));
    try {
      writeFileSync(join(dir, 'b.txt'), 'later');
      const copy = materialize(dir, withB.hash, dest);
      assert.deepEqual(readdirSync(copy).sort(), ['.gitignore', 'a.txt', 'b.txt']);
      assert.equal(readFileSync(join(copy, 'b.txt'), 'utf8'), 'b\n');
      assert.equal(readFileSync(join(copy, 'a.txt'), 'utf8'), 'a\n');
      assert.deepEqual([...treeIndex(dir, treeInfo(dir).hash).keys()], ['.gitignore', 'b.txt']);
    } finally {
      rmSync(dest, { recursive: true, force: true });
    }
    assert.notEqual(treeInfo(dir).hash, withB.hash);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("tree hash: a same-size edit in the index's own tick is seen (git's racily clean entries; the copy keeps the index's time)", () => {
  const dir = mkdtempSync(join(tmpdir(), 'ctk-gate-racy-'));
  try {
    git(dir, 'init', '-q');
    // a test cannot set ctime: without it, git compares mtime and size, which the test places
    git(dir, 'config', 'core.trustctime', 'false');
    const a = join(dir, 'a.txt');
    const T = Math.floor(Date.now() / 1000) - 60;
    writeFileSync(a, '42\n');
    utimesSync(a, T, T);
    git(dir, 'add', '-A');
    git(dir, 'commit', '-q', '-m', 'one');
    // the index written in the same tick as the file: the entry is racily clean
    utimesSync(join(dir, '.git', 'index'), T, T);
    const before = treeInfo(dir).hash;
    // a same-size edit in that tick: its stat data is what git recorded
    writeFileSync(a, '43\n');
    utimesSync(a, T, T);
    assert.equal(git(dir, 'diff-files', '--name-only'), 'a.txt\n', 'the real index sees the edit');
    // the tree as an index with no stat data to trust stages it
    const fresh = join(dir, 'fresh-index');
    const env = { ...process.env, GIT_INDEX_FILE: fresh };
    execFileSync('git', ['-C', dir, 'add', '-A', '--', 'a.txt'], { env });
    const expected = execFileSync('git', ['-C', dir, 'write-tree'], { encoding: 'utf8', env }).trim();
    rmSync(fresh);
    assert.notEqual(expected, before);
    assert.equal(treeInfo(dir).hash, expected);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('moving a file between workspaces changes both owners', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ctk-gate-move-'));
  try {
    git(dir, 'init', '-q');
    for (const name of ['before', 'after']) mkdirSync(join(dir, name));
    writeFileSync(join(dir, 'before/x.ts'), 'export const x = 1;');
    git(dir, 'add', '-A');
    git(dir, 'commit', '-qm', 'base');
    git(dir, 'mv', 'before/x.ts', 'after/x.ts');
    assert.deepEqual(changedFiles(dir, 'HEAD'), ['after/x.ts', 'before/x.ts']);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
