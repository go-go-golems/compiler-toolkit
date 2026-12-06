// The C library's test programs (test/libc/*.c) under wazero (tools/wazero-run, wazero's own WASI), against the same
// glibc expectations as the interpreter and the native engine. Skipped unless the runner has been built
// (`npm run build:wazero`, which needs Go and wazero v1.9.0 in the module cache).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileProgram } from '../src/index.ts';
import { fileResolver, libcSources } from '../src/resolve.ts';
import { runWazero, wazeroRun } from '../src/wazero.ts';
import { formatRun, testArgs, testStdin } from './libc-format.ts';

const bin = wazeroRun();
const dir = join(dirname(fileURLToPath(import.meta.url)), 'libc');
const programs = readdirSync(dir).filter(f => f.endsWith('.c')).sort();

test('the libc programs under wazero', { skip: bin ? false : 'tools/wazero-run is not built (npm run build:wazero)' }, async t => {
  const work = mkdtempSync(join(tmpdir(), 'ctk-c-wazero-'));
  try {
    for (const p of programs)
      await t.test(p, () => {
        const file = join(dir, p);
        const r = compileProgram([{ path: file, text: readFileSync(file, 'utf8') }], { resolve: fileResolver([], { hosted: true }), libc: libcSources() });
        const wasm = join(work, p.replace(/\.c$/, '.wasm'));
        writeFileSync(wasm, r.bytes);
        const root = mkdtempSync(join(work, 'root-'));
        const res = runWazero(bin!, wasm, testArgs(file), { stdin: testStdin(file), dir: root });
        assert.equal(res.signal, null);
        assert.equal(formatRun(res.stdout, res.stderr, res.code), readFileSync(file.replace(/\.c$/, '.expected'), 'latin1'));
      });
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
});
