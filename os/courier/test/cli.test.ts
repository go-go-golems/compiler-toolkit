// The command line: nodes that are processes of their own, one of which dies, and a run that is cut off and continued.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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
  const dies = `${JSON.stringify(process.execPath)} -e "console.log('[1,[\\"work\\",\\"w\\"]]'); setTimeout(() => process.exit(1), 300)"`;
  const r = courier(...wc, '--node', `b=${dies}`, '--node', `a=${web}`, '--every', '0');
  assert.deepEqual([r.code, r.out], [0, OUTPUT], r.err);
  assert.match(r.err, /b is gone\n.*wc.wat goes on at a/);
});

test('a run whose home stopped continues from its journal', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ctk-courier-'));
  try {
    const journal = join(dir, 'journal');
    const run = () => courier(...wc, '--journal', journal, '--node', `a=${web}`, '--node', `b=${web}`);
    assert.equal(run().out, OUTPUT);
    const lines = readFileSync(journal, 'utf8').split('\n');
    const requests = (text: string) => text.split('\n').filter(l => l.startsWith('{"t":"perform"')).length;
    assert.equal(requests(lines.join('\n')), 27);
    // the home died in the middle of writing a line, once while the program ran and once while it was parked
    for (const last of ['admit', 'park']) {
      const at = lines.findIndex((l, i) => i > 30 && l.startsWith(`{"t":"${last}"`));
      writeFileSync(journal, `${lines.slice(0, at + 1).join('\n')}\n${lines[at + 1].slice(0, 20)}`);
      const r = run();
      assert.deepEqual([r.code, r.out], [0, OUTPUT], r.err);
      assert.equal(requests(readFileSync(journal, 'utf8')), 27, 'no request was performed again');
    }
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
