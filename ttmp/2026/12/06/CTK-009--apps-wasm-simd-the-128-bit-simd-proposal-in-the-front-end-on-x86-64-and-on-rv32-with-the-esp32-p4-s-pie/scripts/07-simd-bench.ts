// 07-simd-bench.ts — CTK-009 S3: the 13 benchmarks built with -msimd128, on the RV32 emulator, against the scalar build.
//
//   node --conditions=ctk-source --stack-size=4000 07-simd-bench.ts DIR [--div D] [--only a,b] [--jobs J] [--out FILE.json]
//
// DIR is the output of `05-rv32-images.ts build DIR`: DIR/scalar/NAME.wasm and DIR/simd/NAME.wasm (the same P4-sized
// sources and flags, the second with -msimd128). For every benchmark and both builds: the module's SIMD instructions
// (counted in the decoded code section: every instruction of the 0xFD prefix), its RV32 image (compileRv32Image of the
// working tree; S3 splits every v128 into scalar code), and a run of bench_run(n) under the emulator runtime with the
// board's memory map and CycleModel(P4_V1), as CTK-007's scripts/81-model-bench.ts runs it: n = max(1, round(P4 n / D)),
// D = 8 by default, one warm-up call at n = 1 first unless n is 1. The checksum of the SIMD build must be the scalar
// build's (the exit code is 1 otherwise). The cycles are the model's (no host timing), for information: S3 is about
// correctness; S4 brings PIE. J worker processes (default 3, at most 4).
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CycleModel, P4_V1 } from '@go-go-golems/rv32';
import { p4Benchmarks } from '../../../../../../apps/wasm/bench/p4.ts';
import { decode } from '../../../../../../apps/wasm/src/binary.ts';
import { SIMD } from '../../../../../../apps/wasm/src/opcodes.ts';
import { compileRv32Image } from '../../../../../../apps/wasm/src/backend/rv32/compile.ts';
import { EmuRuntime, P4_LAYOUT } from '../../../../../../apps/wasm/src/backend/rv32/emu.ts';
import type { EmuLayout } from '../../../../../../apps/wasm/src/backend/rv32/emu.ts';

const argv = process.argv.slice(2);
const opt = (k: string, d: string) => (argv.includes(k) ? argv[argv.indexOf(k) + 1]! : d);
const dir = resolve(argv[0] ?? '');
const div = Number(opt('--div', '8'));
const only = opt('--only', '').split(',').filter(Boolean);
const jobs = Math.min(4, Number(opt('--jobs', '3')));
const outFile = opt('--out', '');
const worker = opt('--worker', '');

/** code in PSRAM above the memories, as the board's code arena (CTK-007 script 71) */
const BOARD_LAYOUT: EmuLayout = { ...P4_LAYOUT, code: [0x4b000000, 0x4c000000], mems: [0x48000000, 0x4b000000] };

interface Build {
  simd_instrs: number;
  /** the SIMD instructions by name, the most frequent first */
  simd_ops: Record<string, number>;
  code_bytes: number;
  checksum: string;
  cycles: number;
  instret: number;
}
interface Row {
  name: string;
  n: number;
  scalar: Build;
  simd: Build;
}

function build(name: string, kind: 'scalar' | 'simd', n: number, result: 'i32' | 'i64'): Build {
  const bytes = new Uint8Array(readFileSync(join(dir, kind, `${name}.wasm`)));
  const ops = new Map<string, number>();
  for (const f of decode(bytes).codes) for (const ins of f.body) if (SIMD.has(ins.op)) ops.set(ins.op, (ops.get(ins.op) ?? 0) + 1);
  const out = compileRv32Image(bytes);
  const rt = new EmuRuntime({ checks: false, layout: BOARD_LAYOUT });
  rt.stepLimit = 6e9;
  const cm = new CycleModel(rt.m, P4_V1);
  rt.exec = l => cm.run(l);
  const inst = rt.instantiate(out.image, () => undefined);
  const run = inst.exports.get('bench_run');
  if (!run || run.kind !== 'func') throw new Error(`${kind}/${name}: no bench_run`);
  if (n > 1) rt.call(run.value, [1n]);
  const c0 = cm.counters();
  const [res] = rt.call(run.value, [BigInt(n)]);
  const c1 = cm.counters();
  return {
    simd_instrs: [...ops.values()].reduce((a, b) => a + b, 0),
    simd_ops: Object.fromEntries([...ops].sort((a, b) => b[1] - a[1])),
    code_bytes: out.assembled.bytes.length,
    checksum: result === 'i64' ? `0x${res!.toString(16).padStart(16, '0')}` : `0x${(res! & 0xffffffffn).toString(16).padStart(8, '0')}`,
    cycles: Math.round(c1.cycles - c0.cycles),
    instret: c1.instret - c0.instret,
  };
}

if (worker) {
  const b = p4Benchmarks.find(x => x.name === worker)!;
  const n = Math.max(1, Math.round(b.n / div));
  const row: Row = { name: b.name, n, scalar: build(b.name, 'scalar', n, b.result), simd: build(b.name, 'simd', n, b.result) };
  process.stdout.write(`${JSON.stringify(row)}\n`);
} else {
  const names = p4Benchmarks.map(b => b.name).filter(x => !only.length || only.includes(x));
  const order = ['binary_trees', 'matmul', 'sieve', 'mandelbrot', 'jacobi2d', 'nbody'];
  names.sort((a, b) => (order.indexOf(a) < 0 ? 99 : order.indexOf(a)) - (order.indexOf(b) < 0 ? 99 : order.indexOf(b)));
  const rows: Row[] = [];
  const queue = [...names];
  const one = (): Promise<void> => {
    const name = queue.shift();
    if (!name) return Promise.resolve();
    return new Promise<void>((res, rej) => {
      const p = spawn(process.execPath, ['--conditions=ctk-source', '--stack-size=4000', fileURLToPath(import.meta.url), dir, '--worker', name, '--div', String(div)], {
        stdio: ['ignore', 'pipe', 'inherit'],
      });
      let out = '';
      p.stdout.on('data', d => (out += d));
      p.on('close', code => {
        if (code !== 0) return rej(new Error(`${name}: worker exited with ${code}`));
        rows.push(JSON.parse(out));
        res(one());
      });
    });
  };
  await Promise.all(Array.from({ length: jobs }, one));
  rows.sort((a, b) => names.indexOf(a.name) - names.indexOf(b.name));
  const pad = (s: string | number, w: number) => String(s).padStart(w);
  console.log(`div ${div}; P4_V1 cycle model; cycles of bench_run(n) after a warm-up`);
  console.log(`${'benchmark'.padEnd(13)} ${pad('n', 5)} ${pad('checksum', 18)} ${pad('same', 4)} ${pad('simd ins', 8)} ${pad('scalar cyc', 12)} ${pad('simd cyc', 12)} ${pad('ratio', 6)} ${pad('code s', 7)} ${pad('code v', 7)}  top SIMD ops`);
  let bad = 0,
    logSum = 0,
    logN = 0;
  for (const r of rows) {
    const same = r.scalar.checksum === r.simd.checksum;
    if (!same) bad++;
    const ratio = r.simd.cycles / r.scalar.cycles;
    if (r.simd.simd_instrs) {
      logSum += Math.log(ratio);
      logN++;
    }
    const top = Object.entries(r.simd.simd_ops).slice(0, 4).map(([k, v]) => `${k} ${v}`).join(', ');
    console.log(
      `${r.name.padEnd(13)} ${pad(r.n, 5)} ${pad(r.simd.checksum, 18)} ${pad(same ? 'yes' : 'NO', 4)} ${pad(r.simd.simd_instrs, 8)} ${pad(r.scalar.cycles, 12)} ${pad(r.simd.cycles, 12)} ${pad(ratio.toFixed(3), 6)} ${pad(r.scalar.code_bytes, 7)} ${pad(r.simd.code_bytes, 7)}  ${top}${!same ? `  (scalar ${r.scalar.checksum})` : ''}`,
    );
  }
  if (logN) console.log(`geomean simd/scalar cycles over the ${logN} modules with SIMD instructions: ${Math.exp(logSum / logN).toFixed(3)}`);
  console.log(`${bad} checksums differ`);
  if (outFile) writeFileSync(outFile, JSON.stringify(rows, null, 1));
  process.exitCode = bad ? 1 : 0;
}
