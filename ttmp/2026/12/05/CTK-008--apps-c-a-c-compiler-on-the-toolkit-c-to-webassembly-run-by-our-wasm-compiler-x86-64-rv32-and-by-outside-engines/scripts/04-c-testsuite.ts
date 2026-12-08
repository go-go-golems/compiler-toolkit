// 04-c-testsuite.ts — c-testsuite's single-exec programs (untrusted input: read as text, never executed, never
// copied into the repository) through ctk-c's stages, counting how many preprocess and parse, how many type-check
// (sema), and how many compile to a module that apps/wasm validates. Twice: with ctk-c's freestanding headers only,
// and with the corpus-only shim of hosted headers next to this script (04-shim/: prototypes for stdio.h and co.).
//
//   node --conditions=ctk-source --stack-size=4000 <this file> [--dir DIR] [--failures]

import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { preprocess } from '../../../../../../apps/c/src/pp.ts';
import { parse } from '../../../../../../apps/c/src/parse.ts';
import { analyze } from '../../../../../../apps/c/src/sema.ts';
import { compile } from '../../../../../../apps/c/src/index.ts';
import { fileResolver } from '../../../../../../apps/c/src/resolve.ts';
import { decode, validate } from '../../../../../../apps/wasm/src/index.ts';

const here = dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const dir = argv.includes('--dir') ? argv[argv.indexOf('--dir') + 1] : '/home/manuel/code/wesen/go-go-golems/compiler-toolkit-wt/_third_party/c-testsuite/tests/single-exec';
const showFailures = argv.includes('--failures');
const files = readdirSync(dir).filter(f => /^\d+\.c$/.test(f)).sort();

for (const [label, dirs] of [['freestanding headers only', []], ['with the hosted-header shim (04-shim/)', [join(here, '04-shim')]]] as const) {
  const resolve = fileResolver([...dirs]);
  let parsed = 0,
    checked = 0,
    compiled = 0;
  const failures: Record<string, string[]> = { parse: [], sema: [], codegen: [] };
  for (const f of files) {
    const text = readFileSync(join(dir, f), 'utf8');
    let stage = 'parse';
    try {
      const ast = parse(preprocess(text, f, { resolve }).tokens);
      parsed++;
      stage = 'sema';
      analyze(ast);
      checked++;
      stage = 'codegen';
      validate(decode(compile(text, f, { resolve }).bytes));
      compiled++;
    } catch (e) {
      failures[stage].push(`${f}: ${String((e as Error).message).split('\n')[0]}`);
    }
  }
  console.log(`${label}: ${files.length} programs; ${parsed} preprocess and parse, ${checked} type-check, ${compiled} compile to a valid module`);
  if (showFailures) for (const [stage, list] of Object.entries(failures)) for (const x of list) console.log(`  [${stage}] ${x}`);
}
