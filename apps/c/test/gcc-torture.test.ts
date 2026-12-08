// corpus/gcc-torture.ts --compile-only (apps/c/docs/testing.md: "for the refusals"): it runs no engine, so it compiles
// every test that applies and reports what ctk-c refuses. Two tests of our own stand for the corpus: one compiles, one
// is refused (a nested function).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const runner = join(dirname(fileURLToPath(import.meta.url)), '..', 'corpus', 'gcc-torture.ts');

test('gcc-torture --compile-only compiles every applicable test and reports the refusals', () => {
  const root = mkdtempSync(join(tmpdir(), 'ctk-torture-compile-only-'));
  try {
    const dir = join(root, 'execute');
    const work = join(root, 'work');
    mkdirSync(dir);
    writeFileSync(join(dir, 'ok.c'), 'int main(void) { return 0; }\n');
    writeFileSync(join(dir, 'nested.c'), 'int main(void) { int f(void) { return 0; } return f(); }\n');
    // a gated job's item variables are the test process's, not this run's
    const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('GATED_')));
    const r = spawnSync(process.execPath, ['--conditions=ctk-source', '--stack-size=4000', runner, '--compile-only', '--dir', dir, '--work', work, '--out', join(work, 'r.json')], { encoding: 'utf8', env });
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /2 compiled/);
    const out = JSON.parse(readFileSync(join(work, 'r.json'), 'utf8')) as { engines: string[]; results: Record<string, { compile: { kind: string; detail: string } }> };
    assert.deepEqual(out.engines, []);
    assert.deepEqual(Object.keys(out.results).sort(), ['nested', 'ok']);
    assert.equal(out.results['ok']!.compile.kind, 'pass');
    assert.equal(out.results['nested']!.compile.kind, 'compile error');
    assert.match(out.results['nested']!.compile.detail, /^unsupported: .*nested functions are not supported/);
    assert.match(r.stdout, /compile errors:\n {2}nested {2}unsupported/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
