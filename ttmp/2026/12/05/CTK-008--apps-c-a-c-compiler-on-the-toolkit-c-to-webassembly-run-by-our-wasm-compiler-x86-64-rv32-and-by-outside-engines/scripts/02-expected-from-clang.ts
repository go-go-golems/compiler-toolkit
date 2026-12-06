// 02-expected-from-clang.ts — write apps/c/test/programs/NAME.expected for each test program from clang's build of
// it (clang --target=wasm32, rust-lld, run on apps/wasm's interpreter with apps/c's test host), so the committed
// expectations are clang's behaviour and the test suite needs no clang. The format: the program's output, then a
// line `[exit N]`.
//
//   node --conditions=ctk-source --stack-size=4000 <this file> [files.c …]   (default: every program)

import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { INCLUDE_DIR } from '../../../../../../apps/c/src/resolve.ts';
import { run } from '../../../../../../apps/c/src/host.ts';
import { findRustLld } from '../../../../../../apps/wasm/bench/build.ts';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '../../../../../..');
let files = process.argv.slice(2);
const dir = join(repo, 'apps/c/test/programs');
if (!files.length) files = readdirSync(dir).filter(f => f.endsWith('.c')).sort().map(f => join(dir, f));
const work = mkdtempSync(join(tmpdir(), 'ctk-c-expected-'));
const lld = findRustLld();
for (const file of files) {
  const obj = join(work, 'p.o'),
    wasm = join(work, 'p.wasm');
  execFileSync(process.env['CLANG'] ?? 'clang', ['--target=wasm32', '-O1', '-nostdlib', '-nostdinc', '-isystem', INCLUDE_DIR, '-fno-builtin', '-c', file, '-o', obj], { stdio: 'pipe' });
  execFileSync(lld, ['-flavor', 'wasm', '--no-entry', '--export=main', '--allow-undefined', '-o', wasm, obj], { stdio: 'pipe' });
  const r = run(new Uint8Array(readFileSync(wasm)));
  const out = `${r.out}${r.out.endsWith('\n') || !r.out ? '' : '\n'}[exit ${r.code}]\n`;
  writeFileSync(file.replace(/\.c$/, '.expected'), out);
  console.log(`${basename(file)}: exit ${r.code}, ${r.out.length} bytes`);
}
rmSync(work, { recursive: true, force: true });
