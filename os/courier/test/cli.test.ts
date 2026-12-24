// The command line: nodes that are processes of their own, one of which dies, and a run that is cut off and continued.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const courier = (...args: string[]) => {
  const r = spawnSync(process.execPath, ['--conditions=ctk-source', 'src/cli.ts', ...args], { cwd: root, encoding: 'utf8', timeout: 60_000 });
  return { code: r.status, out: r.stdout, err: r.stderr };
};
const web = `${JSON.stringify(process.execPath)} --conditions=ctk-source src/cli.ts node --engine web`;
const wc = ['run', 'examples/wc.wat', '--file', '/home/ada/log.txt=examples/log.txt'];
const OUTPUT = '........\n12 244\n';

test('two node processes pass a program back and forth', () => {
  const r = courier(...wc, '--node', `a=${web}`, '--node', `b=${web}`);
  assert.deepEqual([r.code, r.out], [0, OUTPUT], r.err);
  assert.match(r.err, /returned nothing after 27 requests and 27 moves/);
});

test('a node that dies is replaced', () => {
  // b takes its first process and is gone before it can ask anything
  const dies = `${JSON.stringify(process.execPath)} -e "console.log(JSON.stringify([1,['work']])); process.stdin.once('data', b => {console.log(JSON.stringify([2,['admit',JSON.parse(b)[1].ok]])); process.stdin.once('data', () => process.exit(1))})"`;
  const r = courier(...wc, '--node', `b=${dies}`, '--node', `a=${web}`, '--every', '0');
  assert.deepEqual([r.code, r.out], [0, OUTPUT], r.err);
  assert.match(r.err, /b is gone: .* goes on at a/);
});

test('a run whose home stopped continues from its journal', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ctk-courier-'));
  try {
    const journal = join(dir, 'journal');
    const run = () => courier(...wc, '--journal', journal, '--node', `a=${web}`, '--node', `b=${web}`);
    assert.equal(run().out, OUTPUT);
    for (const last of ['admit', 'park']) {
      const db = new DatabaseSync(journal);
      assert.equal(db.prepare("SELECT count(*) AS n FROM decisions WHERE json_extract(body,'$.t')='perform'").get()!.n, 27);
      // Restore the exact committed prefix at the first admission or park after request 10.
      db.prepare(`DELETE FROM decisions WHERE seq > (
        SELECT min(seq) FROM decisions WHERE json_extract(body,'$.t')=? AND seq >
        (SELECT seq FROM decisions WHERE json_extract(body,'$.t')='perform' AND json_extract(body,'$.n')=10))`).run(last);
      db.close();
      const r = run();
      assert.deepEqual([r.code, r.out], [0, OUTPUT], r.err);
    }
    const db = new DatabaseSync(journal);
    assert.equal(db.prepare("SELECT count(*) AS n FROM decisions WHERE json_extract(body,'$.t')='perform'").get()!.n, 27);
    db.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('mistakes are explained', () => {
  for (const [args, message] of [
    [['run', 'nothing.wat'], /no file nothing.wat/],
    [['run', 'examples/wc.wat', 'main'], /has no export main: it has _start/],
    [['node', '--engine', 'steam'], /no engine steam: native, web/],
    [['fly'], /courier describe PROGRAM/],
  ] as [string[], RegExp][]) {
    const r = courier(...args);
    assert.equal(r.code, 2);
    assert.match(r.err, message);
  }
});
