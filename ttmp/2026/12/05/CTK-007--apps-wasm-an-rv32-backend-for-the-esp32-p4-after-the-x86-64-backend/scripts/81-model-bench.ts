// 81-model-bench.ts — CTK-007 R4: the 13 benchmarks compiled by the current RV32 backend, on packages/rv32's P4 cycle
// model, at a fraction of the P4 n, for comparing compiler versions without the board. Each module is the P4-sized one
// of `p4.ts wasm-build` (apps/wasm/p4/build/wasm/NAME.wasm, the bytes WAMR and our board runs use), compiled by
// compileRv32Image as it is in the working tree, and run under the emulator runtime with the board's map as script 71
// has it (contexts and stack in SRAM, memories and code in PSRAM) and CycleModel(P4_V1). One warm-up call at n = 1
// first, except where the model n is 1 (sieve, binary_trees, and whatever the divisor makes 1).
//
//   node --conditions=ctk-source 81-model-bench.ts [--div D] [--only a,b] [--jobs J] [--out FILE.json] [--base FILE.json]
//     n = max(1, round(P4 n / D)), D defaults to 8; J worker processes (default 3); --base compares cycles, instret and
//     checksums with an earlier run at the same n (a checksum that differs is reported, and the exit code is 1)
//   RV32_OPT='{"opt":false}' passes options to compileRv32Image (JSON), for A/B runs of one switch
//   --img-dir DIR runs the images DIR/NAME.img (e.g. R3's, as `p4.ts ours-build` wrote them) instead of compiling
//   --emit-img DIR only compiles: writes DIR/NAME.img for every benchmark, runs nothing (a snapshot of a compiler version)
//   --rom-f64 FILE replaces the f64 helpers by hooks at the board's measured costs (backend/rv32/rom-f64.ts; FILE from
//     scripts/83-f64-microbench.ts calibrate, e.g. various/r4-model/rom-f64-cycles.json)
//
// Output: a table (cycles, instret, CPI, code bytes; with --base, the ratios and their geomean) on stdout, the rows as
// JSON in --out. No host timing: the numbers are the model's.
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CycleModel, P4_V1 } from '@go-go-golems/rv32';
import { p4Benchmarks } from '../../../../../../apps/wasm/bench/p4.ts';
import { compileRv32Image } from '../../../../../../apps/wasm/src/backend/rv32/compile.ts';
import { EmuRuntime, P4_LAYOUT } from '../../../../../../apps/wasm/src/backend/rv32/emu.ts';
import type { EmuLayout } from '../../../../../../apps/wasm/src/backend/rv32/emu.ts';
import { stubF64Helpers } from '../../../../../../apps/wasm/src/backend/rv32/rom-f64.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const root = resolve(here, '../../../../../..');
const argv = process.argv.slice(2);
const opt = (k: string, d: string) => (argv.includes(k) ? argv[argv.indexOf(k) + 1]! : d);
const div = Number(opt('--div', '8'));
const only = opt('--only', '').split(',').filter(Boolean);
const jobs = Number(opt('--jobs', '3'));
const outFile = opt('--out', '');
const baseFile = opt('--base', '');
const worker = opt('--worker', '');
const imgDir = opt('--img-dir', '');
const emitDir = opt('--emit-img', '');
const romF64 = opt('--rom-f64', '');
const compileOpts = process.env['RV32_OPT'] ? JSON.parse(process.env['RV32_OPT']) : {};

/** code in PSRAM above the memories, as the board's code arena (script 71) */
const BOARD_LAYOUT: EmuLayout = { ...P4_LAYOUT, code: [0x4b000000, 0x4c000000], mems: [0x48000000, 0x4b000000] };

interface Row {
  name: string;
  n: number;
  checksum: string;
  cycles: number;
  instret: number;
  code_bytes: number;
  l1d_misses: number;
  l2_misses: number;
  mispredicts: number;
  /** cycles per model event kind (hz.load, hz.mul, br.mis, …), the nonzero ones */
  cyc?: Record<string, number>;
  host_s: number;
}

function runOne(name: string): Row {
  const b = p4Benchmarks.find(x => x.name === name)!;
  const n = Math.max(1, Math.round(b.n / div));
  let image: Uint8Array, codeBytes: number;
  if (imgDir) {
    image = new Uint8Array(readFileSync(join(resolve(imgDir), `${name}.img`)));
    codeBytes = image.length;
  } else {
    const out = compileRv32Image(new Uint8Array(readFileSync(join(root, 'apps/wasm/p4/build/wasm', `${name}.wasm`))), compileOpts);
    image = out.image;
    codeBytes = out.assembled.bytes.length;
  }
  const rt = new EmuRuntime({ checks: false, layout: BOARD_LAYOUT });
  rt.stepLimit = 6e9;
  const cm = new CycleModel(rt.m, P4_V1);
  if (romF64) stubF64Helpers(cm, (JSON.parse(readFileSync(resolve(romF64), 'utf8')) as { cycles: Record<string, number> }).cycles);
  rt.exec = l => cm.run(l);
  const inst = rt.instantiate(image, () => undefined);
  const run = inst.exports.get('bench_run');
  if (!run || run.kind !== 'func') throw new Error(`${name}: no bench_run`);
  const t0 = Date.now();
  if (n > 1) rt.call(run.value, [1n]);
  const c0 = cm.counters();
  const [res] = rt.call(run.value, [BigInt(n)]);
  const c1 = cm.counters();
  const checksum = b.result === 'i64' ? `0x${res!.toString(16).padStart(16, '0')}` : `0x${(res! & 0xffffffffn).toString(16).padStart(8, '0')}`;
  return {
    name, n, checksum, cycles: c1.cycles - c0.cycles, instret: c1.instret - c0.instret, code_bytes: codeBytes,
    l1d_misses: c1.l1d.misses - c0.l1d.misses, l2_misses: c1.l2.misses - c0.l2.misses, mispredicts: c1.mispredicts - c0.mispredicts,
    cyc: Object.fromEntries(Object.keys(c1.cyc).map(k => [k, Math.round(c1.cyc[k]! - c0.cyc[k]!)]).filter(([, v]) => v)),
    host_s: (Date.now() - t0) / 1e3,
  };
}

if (emitDir) {
  mkdirSync(emitDir, { recursive: true });
  for (const b of p4Benchmarks) {
    if (only.length && !only.includes(b.name)) continue;
    const out = compileRv32Image(new Uint8Array(readFileSync(join(root, 'apps/wasm/p4/build/wasm', `${b.name}.wasm`))), compileOpts);
    writeFileSync(join(emitDir, `${b.name}.img`), out.image);
    console.log(`${b.name}: ${out.assembled.bytes.length} bytes of code`);
  }
} else if (worker) {
  process.stdout.write(`${JSON.stringify(runOne(worker))}\n`);
} else {
  const names = p4Benchmarks.map(b => b.name).filter(x => !only.length || only.includes(x));
  // the longest first, so the workers finish together
  const order = ['binary_trees', 'matmul', 'sieve', 'mandelbrot', 'jacobi2d', 'nbody'];
  names.sort((a, b) => (order.indexOf(a) < 0 ? 99 : order.indexOf(a)) - (order.indexOf(b) < 0 ? 99 : order.indexOf(b)));
  const rows: Row[] = [];
  const queue = [...names];
  const one = (): Promise<void> => {
    const name = queue.shift();
    if (!name) return Promise.resolve();
    return new Promise<void>((res, rej) => {
      const p = spawn(process.execPath, ['--conditions=ctk-source', '--stack-size=4000', fileURLToPath(import.meta.url), '--worker', name, '--div', String(div), ...(imgDir ? ['--img-dir', imgDir] : []), ...(romF64 ? ['--rom-f64', romF64] : [])], {
        stdio: ['ignore', 'pipe', 'inherit'],
      });
      let s = '';
      p.stdout.on('data', d => (s += d));
      p.on('close', code => {
        if (code !== 0) return rej(new Error(`${name}: worker exited with ${code}`));
        const r = JSON.parse(s) as Row;
        rows.push(r);
        process.stderr.write(`${name}: ${(r.cycles / 1e6).toFixed(2)} Mcycles, ${(r.instret / 1e6).toFixed(2)} Minstret, ${r.host_s.toFixed(0)} s\n`);
        res();
      });
    }).then(one);
  };
  await Promise.all(Array.from({ length: jobs }, one));
  rows.sort((a, b) => names.indexOf(a.name) - names.indexOf(b.name));
  const canon = p4Benchmarks.map(b => b.name);
  rows.sort((a, b) => canon.indexOf(a.name) - canon.indexOf(b.name));
  const base = baseFile ? (JSON.parse(readFileSync(resolve(baseFile), 'utf8')) as { rows: Row[] }).rows : [];
  const M = (x: number) => (x / 1e6).toFixed(2);
  const L = [
    `# P4 cycle model, n = P4 n / ${div}${process.env['RV32_OPT'] ? ` (RV32_OPT=${process.env['RV32_OPT']})` : ''}${imgDir ? ` (images of ${imgDir}; code bytes = image bytes)` : ''}`,
    '',
    base.length
      ? '| benchmark | n | Mcycles | Minstret | CPI | code bytes | base Mcycles | cycles / base | instret / base | checksum = base |'
      : '| benchmark | n | Mcycles | Minstret | CPI | code bytes | checksum |',
    base.length ? '|---|--:|--:|--:|--:|--:|--:|--:|--:|:-:|' : '|---|--:|--:|--:|--:|--:|---|',
  ];
  let bad = false;
  const ratios: number[] = [],
    iratios: number[] = [];
  for (const r of rows) {
    const o = base.find(x => x.name === r.name && x.n === r.n);
    if (o) {
      const same = o.checksum === r.checksum;
      bad ||= !same;
      ratios.push(r.cycles / o.cycles);
      iratios.push(r.instret / o.instret);
      L.push(
        `| ${r.name} | ${r.n} | ${M(r.cycles)} | ${M(r.instret)} | ${(r.cycles / r.instret).toFixed(2)} | ${r.code_bytes} | ${M(o.cycles)} | ${(r.cycles / o.cycles).toFixed(3)} | ${(r.instret / o.instret).toFixed(3)} | ${same ? 'yes' : `**no** (${r.checksum} vs ${o.checksum})`} |`,
      );
    } else L.push(`| ${r.name} | ${r.n} | ${M(r.cycles)} | ${M(r.instret)} | ${(r.cycles / r.instret).toFixed(2)} | ${r.code_bytes} | \`${r.checksum}\` |`);
  }
  const geo = (xs: number[]) => Math.exp(xs.reduce((a, x) => a + Math.log(x), 0) / xs.length);
  if (ratios.length) L.push('', `Geomean cycles / base ${geo(ratios).toFixed(4)}, instret / base ${geo(iratios).toFixed(4)} over ${ratios.length}.`);
  console.log(L.join('\n'));
  if (outFile) writeFileSync(outFile, `${JSON.stringify({ div, rv32_opt: compileOpts, img_dir: imgDir || undefined, layout: BOARD_LAYOUT, rows }, null, 1)}\n`);
  if (bad) process.exitCode = 1;
}
