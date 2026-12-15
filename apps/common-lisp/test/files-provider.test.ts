import assert from 'node:assert/strict';
import { linkSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { memFS } from '@go-go-golems/ctk-run/wasi';
import { nodeFiles } from '../src/node-files.ts';
import { memoryFiles, type FileRequest, type FileSystem } from '../src/world/file-system.ts';

const write: FileRequest = { input: false, output: true, exists: 'ERROR', missing: 'CREATE' };
const read: FileRequest = { input: true, output: false, exists: null, missing: 'ERROR' };
function fixture(kind: 'memory' | 'linux', f: (fs: FileSystem, dir: string) => void) {
  const tmp = mkdtempSync(join(tmpdir(), 'ctk-files-'));
  try {
    mkdirSync(join(tmp, 'root'));
    const fs = kind === 'memory' ? memoryFiles(memFS()) : nodeFiles(join(tmp, 'root'));
    try { f(fs, tmp); } finally { fs.close(); }
    assert.throws(() => fs.stat([]), /closed/);
  } finally { rmSync(tmp, { recursive: true, force: true }); }
}
for (const kind of ['memory', 'linux'] as const) test(kind + ' provider uses positioned I/O, staged replacement and independent file identities', () => {
  fixture(kind, fs => {
    assert.equal(fs.mkdir(['d', 'x']), true);
    assert.equal(fs.mkdir(['d', 'x']), false);
    const path = ['d', 'x', 'data'];
    const file = fs.open(path, write)!;
    const contents = (p = path) => {
      const input = fs.open(p, read)!;
      const bytes = new Uint8Array(input.size());
      assert.equal(input.read(0, bytes), bytes.length);
      assert.equal(input.read(bytes.length + 1, bytes), 0);
      input.close(false);
      assert.throws(() => input.read(0, bytes), /closed/);
      return [...bytes];
    };
    assert.equal(fs.open(path, { ...write, exists: null }), undefined);
    assert.throws(() => fs.open(path, write), /exists/);
    file.write(3, new Uint8Array([3, 4]));
    file.write(0, new Uint8Array([1]));
    assert.throws(() => file.read(0, new Uint8Array(1)), /input/);
    assert.throws(() => file.write(-1, new Uint8Array(1)), /position/);
    file.finish();
    file.close(false);
    assert.deepEqual(contents(), [1, 0, 0, 3, 4]);
    assert.ok(fs.stat(path)?.modified);
    for (const exists of ['OVERWRITE', 'APPEND'] as const) {
      const output = fs.open(path, { ...write, exists })!;
      output.write(exists === 'APPEND' ? output.size() : 1, new Uint8Array([99]));
      output.close(false);
    }
    assert.deepEqual(contents(), [1, 99, 0, 3, 4, 99]);
    for (const exists of ['SUPERSEDE', 'NEW-VERSION', 'RENAME-AND-DELETE', 'RENAME'] as const) {
      const before = contents();
      for (const abort of [true, false]) {
        const output = fs.open(path, { ...write, exists })!;
        output.write(0, new Uint8Array([exists.length]));
        assert.deepEqual(contents(), before);
        output.close(abort);
        assert.deepEqual(contents(), abort ? before : [exists.length]);
      }
      if (exists === 'RENAME') assert.deepEqual(contents(['d', 'x', 'data~']), before);
    }
    assert.deepEqual(fs.entries(['d', 'x']), ['data', 'data~']);
    const next = ['moved'];
    const pending = fs.open(path, { ...write, exists: 'SUPERSEDE' })!;
    fs.rename(path, next);
    assert.throws(() => pending.close(false), /changed/);
    assert.deepEqual(fs.entries(['d', 'x']), ['data~']);
    assert.equal(fs.stat(path), undefined);
    fs.remove(next);
    assert.equal(fs.open(next, { ...read, missing: null }), undefined);
    assert.equal(fs.open(['absent', 'file'], { ...read, missing: null }), undefined);
    fs.open(next, write)!.close(true);
    assert.equal(fs.stat(next), undefined);
    for (const bad of ['..', '.', '', 'd/x', '/etc', 'x\0', '\ud800']) {
      assert.throws(() => fs.open([bad], write), /component/);
      assert.throws(() => fs.mkdir([bad]), /component/);
    }
  });
});

test('Linux provider rejects directory aliases, final links, hard links and substituted publication targets', () => {
  fixture('linux', (fs, tmp) => {
    const root = join(tmp, 'root'), sentinel = join(tmp, 'outside');
    writeFileSync(sentinel, 'keep');
    symlinkSync(tmp, join(root, 'escape'));
    symlinkSync(sentinel, join(root, 'link'));
    linkSync(sentinel, join(root, 'alias'));
    assert.deepEqual(fs.entries([]), []);
    assert.throws(() => fs.open(['escape', 'outside'], read));
    assert.throws(() => fs.mkdir(['escape', 'sub']));
    fs.open(['inside'], write)!.close(false);
    for (const path of [['link'], ['alias']]) {
      assert.throws(() => fs.open(path, { ...write, exists: 'OVERWRITE' }));
      assert.throws(() => fs.remove(path));
      assert.throws(() => fs.rename(['inside'], path));
    }
    const pending = fs.open(['inside'], { ...write, exists: 'SUPERSEDE' })!;
    pending.write(0, new Uint8Array([65]));
    renameSync(join(root, 'inside'), join(root, 'original'));
    symlinkSync(sentinel, join(root, 'inside'));
    assert.throws(() => pending.close(false));
    assert.deepEqual(fs.entries([]), ['original']);
    assert.equal(readFileSync(sentinel, 'utf8'), 'keep');
  });
});
