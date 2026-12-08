// 24-vectorize-census.ts — CTK-015 phase 4c: the loop vectorizer's verdict on every innermost loop of the 13 kernels
// (apps/wasm/bench/src), as ctk-c builds them (C → mid, optimized, freestanding: tools/bench's ctkc build) and as
// clang builds them (clang --target=wasm32 -O2, rust-lld; tools/bench's `ours` build). The verdicts come from the
// backend's own pipeline (compileMid's `vectorizeLog` debug option), so the IR is what the vectorizer really gets.
//
//   node --conditions=ctk-source --stack-size=4000 ttmp/…/scripts/24-vectorize-census.ts [--only k1,k2] [--md]
//        [--all] [--ir KERNEL:BUILD:FN] [--work DIR]
//     --all            also loops that are not innermost (skipped)
//     --ir K:B:FN      print function FN (ctk-c: its C name; clang: f<index>) of kernel K, build B (ctkc or clang), as
//                      the vectorizer gets it (after legalizeMid and hoistConstants), then its log
//     --work DIR       where clang's modules go (default tools/bench/out/census)
import { mkdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { VectorizeDecision } from '@go-go-golems/ctk-mid';

const repo = resolve(import.meta.dirname, '../../../../../..');
const imp = (p: string) => import(pathToFileURL(join(repo, p)).href);
const { benchmarks } = await imp('apps/wasm/bench/benchmarks.ts');
const { benchDir, findTools, run, wasmCflags, wasmLdflags, warnings } = await imp('apps/wasm/bench/build.ts');
const { compile: ctkc } = await imp('apps/c/src/index.ts');
const { fileResolver } = await imp('apps/c/src/front/resolve.ts');
const { compileWasm } = await imp('apps/wasm/src/compile.ts');
const { decode } = await imp('apps/wasm/src/binary.ts');
const { translate } = await imp('apps/wasm/src/translate.ts');
const { compileMid } = await imp('packages/backend/src/compile.ts');
const { hoistConstants } = await imp('packages/backend/src/x64/hoist.ts');
const { legalizeMid, vectorizeFn, WASM2 } = await imp('packages/mid/src/index.ts');

const args = process.argv.slice(2);
const opt = (name: string): string | undefined => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const only = opt('--only')?.split(',');
const work = resolve(opt('--work') ?? join(repo, 'tools/bench/out/census'));
const ir = opt('--ir');
const md = args.includes('--md');
const all = args.includes('--all');
mkdirSync(work, { recursive: true });

const ctkcProgram = (k: string) => {
  const file = join(benchDir, 'src', `${k}.c`);
  return ctkc(readFileSync(file, 'utf8'), file, { resolve: fileResolver([]) }).program;
};
const clangModule = (k: string): Uint8Array => {
  const t = findTools();
  const obj = join(work, `${k}.o`),
    wasm = join(work, `${k}.wasm`);
  run(t.clang, [...wasmCflags, ...warnings, '-c', join(benchDir, 'src', `${k}.c`), '-o', obj]);
  run(t.rustLld, [...wasmLdflags, '-o', wasm, obj]);
  return new Uint8Array(readFileSync(wasm));
};

if (ir) {
  const [k, b, fname] = ir.split(':');
  let fns: any[];
  if (b === 'ctkc') {
    const p = ctkcProgram(k);
    p.ir.apply(legalizeMid);
    p.ir.apply(hoistConstants);
    fns = p.ir.fns;
  } else {
    const bytes = clangModule(k);
    const m = decode(bytes, { features: WASM2 });
    const mir = translate(m, WASM2);
    mir.apply(legalizeMid);
    mir.apply(hoistConstants);
    fns = mir.fns;
  }
  const fn = fns.find(f => f.name === fname || f.name === `$${fname}`);
  if (!fn) throw new Error(`no function ${fname}: ${fns.map(f => f.name).join(' ')}`);
  console.log(String(fn));
  const log: VectorizeDecision[] = [];
  vectorizeFn(fn, log);
  for (const d of log) console.log(`// ${d.loop}: ${d.verdict} — ${d.reason}`);
  process.exit(0);
}

interface Row extends VectorizeDecision {
  kernel: string;
  build: string;
}
const rows: Row[] = [];
for (const bm of benchmarks as { name: string }[]) {
  const k = bm.name;
  if (only && !only.includes(k)) continue;
  for (const build of ['ctkc', 'clang']) {
    const log: VectorizeDecision[] = [];
    if (build === 'ctkc') {
      const p = ctkcProgram(k);
      compileMid(p.module, p.ir, { vectorizeLog: log });
    } else compileWasm(clangModule(k), { vectorizeLog: log });
    for (const d of log) if (all || !(d.verdict === 'skipped' && d.reason === 'not innermost')) rows.push({ kernel: k, build, ...d });
  }
}
if (md) {
  console.log('| kernel | build | function | loop | verdict | reason |\n|---|---|---|---|---|---|');
  for (const r of rows) console.log(`| ${r.kernel} | ${r.build} | ${r.fn} | ${r.loop} | ${r.verdict} | ${r.reason.replace(/\|/g, '\\|')} |`);
} else for (const r of rows) console.log(`${r.kernel} ${r.build} ${r.fn} ${r.loop}: ${r.verdict} — ${r.reason}`);
const count = new Map<string, number>();
for (const r of rows) {
  const key = `${r.build} ${r.verdict}${r.verdict === 'vectorized' ? '' : `: ${r.reason.replace(/\(.*\)/, '(…)')}`}`;
  count.set(key, (count.get(key) ?? 0) + 1);
}
console.log(`\n${rows.length} loops`);
for (const [key, n] of [...count].sort((a, b) => b[1] - a[1])) console.log(`${String(n).padStart(4)}  ${key}`);
