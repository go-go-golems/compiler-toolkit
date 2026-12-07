// The test programs (test/programs/*.c): each compiled by ctk-c to mid (its SSA checked by tk.std.verifySSA) and run on
// mid's interpreter, its output and exit code compared with NAME.expected (clang's behaviour, written by CTK-008's
// scripts/02-expected-from-clang.ts).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compile } from '../src/index.ts';
import { fileResolver } from '../src/resolve.ts';
import { run } from '../src/host.ts';

const dir = join(dirname(fileURLToPath(import.meta.url)), 'programs');
const programs = readdirSync(dir).filter(f => f.endsWith('.c')).sort();

for (const p of programs) {
  const file = join(dir, p);
  const expFile = file.replace(/\.c$/, '.expected');
  test(p, () => {
    assert.ok(existsSync(expFile), `${p} has no .expected file`);
    const r = compile(readFileSync(file, 'utf8'), file, { resolve: fileResolver([]), check: true });
    const res = run(r.program);
    const got = `${res.out}${res.out.endsWith('\n') || !res.out ? '' : '\n'}[exit ${res.code}]\n`;
    assert.equal(got, readFileSync(expFile, 'utf8'));
  });
}
