// The 13 benchmarks of apps/wasm/bench (sources unchanged): each compiles to mid (its SSA checked); the ones that are
// cheap on the interpreter run at a small n on mid's interpreter and must give clang's checksum (test/bench.expected.json, written by the
// ticket's scripts/06-bench-expected.ts). The full comparison, at the interpreter's n and natively through the
// x86-64 backend, is the ticket's scripts/03 and scripts/05.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compile } from '../src/index.ts';
import { fileResolver } from '../src/front/resolve.ts';
import { instantiate } from '@go-go-golems/ctk-wasm';

const here = dirname(fileURLToPath(import.meta.url));
const src = join(here, '../../wasm/bench/src');
const expected: Record<string, { n: number; checksum: string }> = JSON.parse(readFileSync(join(here, 'bench.expected.json'), 'utf8'));

for (const f of readdirSync(src).filter(f => f.endsWith('.c')).sort()) {
  const name = f.slice(0, -2);
  test(`benchmark ${name}`, () => {
    const file = join(src, f);
    const { program: p } = compile(readFileSync(file, 'utf8'), file, { resolve: fileResolver([]), check: true });
    const inst = instantiate({ module: p.module, ir: p.ir, features: p.features });
    const e = expected[name];
    if (e) assert.equal(String(inst.invoke('bench_run', [e.n])[0]), e.checksum);
  });
}
