// 23-simd-census.ts — what clang's -msimd128 build of the benchmarks contains, and what we make of it: per benchmark,
// the static count of SIMD instructions in <name>.simd.wasm (apps/wasm/bench/out, from bench/build.ts) with its most
// frequent ones, the count in the scalar <name>.wasm (0), and the count of packed SSE instructions (those on xmm
// registers other than scalar f32/f64 arithmetic and register copies, movaps) in our x86-64 assembler (default build) for the SIMD module
// and for the scalar one (which uses a few, such as xorps for f64.neg). Our backend unrolls some loops, so a SIMD
// instruction may appear more than once in our code. With --asm DIR it also writes our assembler for each SIMD module to
// DIR/<name>.simd.s and clang's native vectorized code (objdump of <name>.so) to DIR/<name>.native.s, for reading the
// inner loops side by side. Nothing is timed. Run from a compiler-toolkit worktree's root:
//   node --conditions=ctk-source --stack-size=4000 <this file> [--asm DIR] [--only a,b]
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = process.cwd();
const wasm = resolve(root, 'apps/wasm');
const imp = (p: string) => import(pathToFileURL(join(wasm, p)).href);
const { decode } = await imp('src/binary.ts');
const { compileWasm } = await imp('src/backend/compile.ts');
const { benchmarks } = await imp('bench/benchmarks.ts');
const out = join(wasm, 'bench/out');
const argv = process.argv.slice(2);
const asmDir = argv.includes('--asm') ? resolve(argv[argv.indexOf('--asm') + 1]) : null;
const only = argv.includes('--only') ? argv[argv.indexOf('--only') + 1].split(',') : null;
if (asmDir) mkdirSync(asmDir, { recursive: true });

const isSimd = (op: string) => op.startsWith('v128.') || /^[if](8|16|32|64)x\d+\./.test(op);
function census(file: string): Map<string, number> {
  const m = decode(new Uint8Array(readFileSync(file)));
  const counts = new Map<string, number>();
  for (const c of m.codes) for (const i of c.body) if (isSimd(i.op)) counts.set(i.op, (counts.get(i.op) ?? 0) + 1);
  return counts;
}
/** SSE instructions on xmm registers that are not the scalar ones the backend uses for f32/f64 */
const SCALAR_SSE = /^(movaps|movapd|movs[sd]|cvt\w*s[sd]2|cvts[sd]2|cvtsi2|cvtts|adds[sd]|subs[sd]|muls[sd]|divs[sd]|sqrts[sd]|mins[sd]|maxs[sd]|ucomis|comis|rounds[sd]|movq|movd)\b/;
function sseCount(asm: string): number {
  let n = 0;
  for (const line of asm.split('\n')) {
    const t = line.trim();
    if (!/\bxmm\d+/.test(t) || t.startsWith('.') || t.endsWith(':')) continue;
    const op = t.split(/\s+/)[0];
    if (!SCALAR_SSE.test(op)) n++;
  }
  return n;
}

console.log('| benchmark | SIMD instructions in .simd.wasm | in .wasm | most frequent | packed SSE in our code: SIMD / scalar module |');
console.log('|---|---:|---:|---|---:|');
const opts = { name: 'm', cExports: true, initSymbol: 'bench_init' };
for (const b of benchmarks) {
  if (only && !only.includes(b.name)) continue;
  const simdFile = join(out, `${b.name}.simd.wasm`);
  const counts = census(simdFile);
  const total = [...counts.values()].reduce((a, x) => a + x, 0);
  const scalar = [...census(join(out, `${b.name}.wasm`)).values()].reduce((a, x) => a + x, 0);
  const top = [...counts].sort((x, y) => y[1] - x[1] || (x[0] < y[0] ? -1 : 1)).slice(0, 4).map(([op, n]) => `${op} ${n}`).join(', ');
  const c = compileWasm(new Uint8Array(readFileSync(simdFile)), opts);
  const s = compileWasm(new Uint8Array(readFileSync(join(out, `${b.name}.wasm`))), opts);
  console.log(`| ${b.name} | ${total} | ${scalar} | ${top || '-'} | ${sseCount(c.asm)} / ${sseCount(s.asm)} |`);
  if (asmDir) {
    writeFileSync(join(asmDir, `${b.name}.simd.s`), c.asm);
    const dis = execFileSync('objdump', ['-d', '--no-show-raw-insn', '-M', 'intel', join(out, `${b.name}.so`)], { encoding: 'utf8' });
    writeFileSync(join(asmDir, `${b.name}.native.s`), dis);
  }
}
