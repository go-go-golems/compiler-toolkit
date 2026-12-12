// qjs.test.ts — QuickJS built by ctk-c and run natively: a script, the bytecode pipeline (QuickJS's compiler, the
// bytecode read back and dumped in a fresh runtime, then run), and how an uncaught exception is reported. The one
// expensive file of apps/qjs: it builds QuickJS (minutes) unless the build is cached (src/build.ts).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { APP, buildQuickJS, checkWalks, compileJS, dumpBytecode, fetchQuickJS, opcodeTable, runQjs, uncaught } from '../src/index.ts';

const b = buildQuickJS();
const work = mkdtempSync(join(tmpdir(), 'ctk-qjs-test-'));
test.after(() => rmSync(work, { recursive: true, force: true }));
const source = readFileSync(join(APP, 'test', 'fixtures', 'guarded.js'), 'utf8');

test('a script on stdin runs natively', () => {
  const r = runQjs(b, ['-'], { stdin: Buffer.from(source) });
  assert.equal(r.stdout, '45 10\n');
  assert.equal(r.code, 0);
});

test("the bytecode pipeline: QuickJS's compiler, the dump, the walk, and the bytecode run", () => {
  const c = compileJS(b, source, work);
  assert.ok('bytecode' in c, JSON.stringify(c));
  const fns = dumpBytecode(b, c.bytecode, work);
  assert.deepEqual(fns.map(f => f.name), ['<eval>', 'sum', 'guarded']);
  assert.deepEqual(checkWalks(fns, opcodeTable(fetchQuickJS({ offline: true }))), []);
  const r = runQjs(b, ['--run-bytecode', 'prog.bin'], { dir: work });
  assert.equal(r.stdout, '45 10\n');
});

test('an uncaught exception: status 1 and its constructor named; a syntax error refused at compile time', () => {
  const r = runQjs(b, ['-'], { stdin: Buffer.from('console.log(1); null.x;') });
  assert.equal(r.code, 1);
  assert.equal(r.stdout, '1\n');
  assert.equal(uncaught(r)?.name, 'TypeError');
  const c = compileJS(b, 'let = ;', work, 'bad');
  assert.ok('error' in c && c.error.startsWith('SyntaxError'), JSON.stringify(c));
});
