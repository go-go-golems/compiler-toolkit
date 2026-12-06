// The test programs (test/programs/*.c): each compiled by ctk-c, decoded and validated by apps/wasm, run on its
// interpreter, its output and exit code compared with NAME.expected (clang's behaviour, written by the ticket's
// scripts/02-expected-from-clang.ts). Every program runs twice: structured, and with every function in the
// basic-block scheme (--goto-all), so the goto lowering is tested by the whole suite.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compile } from '../src/index.ts';
import { fileResolver } from '../src/resolve.ts';
import { run } from '../src/host.ts';
import { decode, validate } from '@go-go-golems/ctk-wasm';

const dir = join(dirname(fileURLToPath(import.meta.url)), 'programs');
const programs = readdirSync(dir).filter(f => f.endsWith('.c')).sort();

for (const p of programs) {
  const file = join(dir, p);
  const expFile = file.replace(/\.c$/, '.expected');
  for (const gotoAll of [false, true])
    test(`${p}${gotoAll ? ' (--goto-all)' : ''}`, () => {
      assert.ok(existsSync(expFile), `${p} has no .expected file`);
      const r = compile(readFileSync(file, 'utf8'), file, { resolve: fileResolver([]), gotoAll });
      validate(decode(r.bytes));
      const res = run(r.bytes);
      const got = `${res.out}${res.out.endsWith('\n') || !res.out ? '' : '\n'}[exit ${res.code}]\n`;
      assert.equal(got, readFileSync(expFile, 'utf8'));
    });
}
