// The tree hash: untracked files in, ignored ones out, the real index untouched.

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { affected, changedFiles, reachOf } from '../select.ts';
import { filesOf, resolve } from '../inputs.ts';
import { Catalogue } from '../src/catalogue.ts';
import { fingerprinter } from '../src/inputs.ts';
import { CONFIG } from './repo.ts';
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

test('an explicit input under an inert directory is copied, reached and fingerprinted by its own family', () => {
  const root = mkdtempSync(join(tmpdir(), 'ctk-gate-input-'));
  try {
    git(root, 'init', '-q');
    mkdirSync(join(root, 'notes/a'), { recursive: true });
    const file = 'notes/a/check.ts', moved = 'notes/a/other.ts', excluded = 'notes/a/skip.ts';
    writeFileSync(join(root, 'README'), 'baseline');
    git(root, 'add', '-A');
    git(root, 'commit', '-q', '-m', 'baseline');

    const inert = ['notes/'];
    const cat = new Catalogue({ config: { ...CONFIG, root, inert }, tool: '' });
    const families = [
      { name: 'exact', paths: [file] },
      { name: 'glob', paths: ['notes/**', '!notes/a/skip.ts'] },
      { name: 'other', paths: ['notes/b/**'] },
      { name: 'broad', paths: [file], unenforced: 'whole tree' },
    ].map(({ name, ...inputs }) => ({ inputs: resolve({ name, workspaces: [], inputs }, [], { inert }) }));
    const snapshot = () => {
      const tree = treeInfo(root).hash;
      const key = fingerprinter(cat, tree, { env: {}, toolchains: { x64: { node: 'fixture' } } });
      return { tree, keys: families.map(f => key(f)) };
    };
    let prev = snapshot();
    const check = (paths: string[], expected: boolean[]) => {
      const next = snapshot();
      assert.notEqual(next.tree, prev.tree);
      const a = affected([], paths, new Map(), inert);
      assert.deepEqual(families.map(f => filesOf(f.inputs, paths).length > 0), expected);
      assert.deepEqual(families.map(f => reachOf(a, f.inputs).reached), expected);
      assert.deepEqual(next.keys.map((k, i) => k !== prev.keys[i]), expected);
      prev = next;
    };
    const selected = [true, true, false, true];
    writeFileSync(join(root, file), 'A');
    check([file], selected);
    writeFileSync(join(root, file), 'B');
    check([file], selected);
    writeFileSync(join(root, excluded), 'ignored');
    check([excluded], [false, false, false, false]);
    renameSync(join(root, file), join(root, moved));
    check([file, moved], selected);
    rmSync(join(root, moved));
    check([moved], [false, true, false, false]);
    writeFileSync(join(root, 'README'), 'changed');
    check(['README'], [false, false, false, true]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
