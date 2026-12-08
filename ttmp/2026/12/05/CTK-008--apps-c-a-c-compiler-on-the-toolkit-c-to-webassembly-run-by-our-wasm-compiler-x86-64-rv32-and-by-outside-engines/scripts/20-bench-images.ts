// 20-bench-images.ts — CTK-008 C3: the 13 benchmarks at the P4 sizes (apps/wasm/bench/p4.ts `defines`) as RV32 code
// images, from two front ends through the same RV32 backend (compileRv32Image of the working tree):
//   ctkc/NAME.wasm, ctkc/NAME.img    ctk-c (freestanding, as C1's scripts: bench_run exported), sources unchanged
//   clang/NAME.img                   clang -O2's module of `p4.ts wasm-build` (apps/wasm/p4/build/wasm/NAME.wasm, the
//                                    module WAMR and R4's "ours" run on the board)
// and a table of module sizes: wasm bytes, wasm instructions (static), functions, RV32 code bytes. The images are what
// CTK-007's scripts/81-model-bench.ts runs with --img-dir, and what scripts/22-board-bench.ts runs on the board.
//
//   node --conditions=ctk-source --stack-size=4000 <this file> --out DIR [--only a,b] [--ctkc-only] [--O0]
//   CTKC_OPT='{"cse":false}' passes ctk-c's PassOptions (opt.ts), for A/B runs of one pass

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compile } from '../../../../../../apps/c/src/index.ts';
import { fileResolver } from '../../../../../../apps/c/src/resolve.ts';
import { decode } from '../../../../../../apps/wasm/src/binary.ts';
import { compileRv32Image } from '../../../../../../apps/wasm/src/backend/rv32/compile.ts';
import { p4Benchmarks } from '../../../../../../apps/wasm/bench/p4.ts';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '../../../../../..');
const argv = process.argv.slice(2);
const opt = (k: string, d: string) => (argv.includes(k) ? argv[argv.indexOf(k) + 1]! : d);
const out = resolve(opt('--out', ''));
if (!opt('--out', '')) throw new Error('--out DIR');
const only = opt('--only', '').split(',').filter(Boolean);
const ctkcOnly = argv.includes('--ctkc-only');
const ctkcOpt = process.env['CTKC_OPT'] ? JSON.parse(process.env['CTKC_OPT']) : undefined;

/** static wasm instruction count of the code section (nested bodies counted too) */
function instrCount(bytes: Uint8Array): { funcs: number; instrs: number } {
  const m = decode(bytes);
  const count = (xs: readonly any[]): number => xs.reduce((s, x) => s + 1 + (Array.isArray(x.body) ? count(x.body) : 0) + (Array.isArray(x.else) ? count(x.else) : 0), 0);
  return { funcs: m.codes.length, instrs: m.codes.reduce((s, f) => s + count(f.body), 0) };
}

mkdirSync(join(out, 'ctkc'), { recursive: true });
mkdirSync(join(out, 'clang'), { recursive: true });
const rows: Record<string, unknown>[] = [];
console.log('| benchmark | defines | wasm bytes ctk-c / clang | functions | wasm instrs ctk-c / clang | RV32 code bytes ctk-c / clang |');
console.log('|---|---|--:|--:|--:|--:|');
for (const b of p4Benchmarks) {
  if (only.length && !only.includes(b.name)) continue;
  const file = join(repo, 'apps/wasm/bench/src', `${b.name}.c`);
  const defines = Object.fromEntries(Object.entries(b.defines ?? {}).map(([k, v]) => [k, String(v)]));
  const r = compile(readFileSync(file, 'utf8'), file, { resolve: fileResolver([]), defines, opt: argv.includes('--O0') ? 0 : 1, passes: ctkcOpt });
  writeFileSync(join(out, 'ctkc', `${b.name}.wasm`), r.bytes);
  const ci = compileRv32Image(r.bytes);
  writeFileSync(join(out, 'ctkc', `${b.name}.img`), ci.image);
  const cc = instrCount(r.bytes);
  let clang = { bytes: 0, funcs: 0, instrs: 0, code: 0 };
  if (!ctkcOnly) {
    const cw = new Uint8Array(readFileSync(join(repo, 'apps/wasm/p4/build/wasm', `${b.name}.wasm`)));
    const li = compileRv32Image(cw);
    writeFileSync(join(out, 'clang', `${b.name}.img`), li.image);
    clang = { bytes: cw.length, ...instrCount(cw), code: li.assembled.bytes.length };
  }
  const row = { name: b.name, defines, ctkc: { bytes: r.bytes.length, ...cc, code: ci.assembled.bytes.length }, clang };
  rows.push(row);
  console.log(`| ${b.name} | ${Object.entries(defines).map(([k, v]) => `${k}=${v}`).join(' ')} | ${r.bytes.length} / ${clang.bytes} | ${cc.funcs} / ${clang.funcs} | ${cc.instrs} / ${clang.instrs} | ${ci.assembled.bytes.length} / ${clang.code} |`);
}
writeFileSync(join(out, 'sizes.json'), `${JSON.stringify({ ctkc_opt: ctkcOpt ?? null, rows }, null, 1)}\n`);
