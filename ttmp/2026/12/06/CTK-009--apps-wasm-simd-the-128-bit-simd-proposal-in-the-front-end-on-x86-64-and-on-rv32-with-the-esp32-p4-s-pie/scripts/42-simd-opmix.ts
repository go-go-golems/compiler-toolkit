// 42-simd-opmix.ts — CTK-009 S4: the dynamic SIMD op mix of the -msimd128 benchmarks, the input of the PIE decision.
//
//   node --conditions=ctk-source --stack-size=4000 42-simd-opmix.ts DIR [--div D] [--only a,b] [--jobs J] [--out FILE.json]
//
// DIR is the output of `05-rv32-images.ts build DIR` (DIR/simd/NAME.wasm). For every benchmark with SIMD instructions:
// bench_run(n), n = max(1, round(P4 n / D)) (D = 64 by default), runs on the interpreter (the reference engine, S1)
// with every SIMD op's eval wrapped by a counter, so the counts are of SIMD instructions executed (keyed by Wasm name:
// `i32x4.add`, `v128.load`, `i8x16.shuffle 0,1,2,…`), and the same call runs on the RV32 emulator with
// CycleModel(P4_V1) for the cycles of the split code (S3). As in 07-simd-bench.ts a warm-up call at n = 1 comes first
// when n > 1, on both engines; only the second call is counted. J worker processes (default 3, at most 4).
// No host timing: the interpreter is only a counter.
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CycleModel, P4_V1 } from '@go-go-golems/rv32';
import { p4Benchmarks } from '../../../../../../apps/wasm/bench/p4.ts';
import { decode } from '../../../../../../apps/wasm/src/binary.ts';
import { SIMD } from '../../../../../../apps/wasm/src/opcodes.ts';
import { Wasm } from '../../../../../../apps/wasm/src/ir.ts';
import { compile, instantiate } from '../../../../../../apps/wasm/src/runtime.ts';
import { compileRv32Image } from '../../../../../../apps/wasm/src/backend/rv32/compile.ts';
import { EmuRuntime, P4_LAYOUT } from '../../../../../../apps/wasm/src/backend/rv32/emu.ts';
import type { EmuLayout } from '../../../../../../apps/wasm/src/backend/rv32/emu.ts';

const argv = process.argv.slice(2);
const opt = (k: string, d: string) => (argv.includes(k) ? argv[argv.indexOf(k) + 1]! : d);
const dir = resolve(argv[0] ?? '');
const div = Number(opt('--div', '64'));
const only = opt('--only', '').split(',').filter(Boolean);
const jobs = Math.min(4, Number(opt('--jobs', '3')));
const outFile = opt('--out', '');
const worker = opt('--worker', '');

const BOARD_LAYOUT: EmuLayout = { ...P4_LAYOUT, code: [0x4b000000, 0x4c000000], mems: [0x48000000, 0x4b000000] };

interface Row {
  name: string;
  n: number;
  checksum: string;
  emu_checksum: string;
  cycles: number;
  instret: number;
  simd_dynamic: number;
  ops: Record<string, number>;
}

/** the Wasm name of an evaluated SIMD op: the family's shape.operation, else the op with its shape and sign */
function key(kind: string, at: Record<string, unknown>): string {
  if (typeof at['operation'] === 'string') return `${at['shape']}.${at['operation']}`;
  if (kind === 'v128.shuffle') return `i8x16.shuffle ${(at['lanes'] as number[]).join(',')}`;
  const sg = at['signed'] === true ? '_s' : at['signed'] === false ? '_u' : '';
  return `${typeof at['shape'] === 'string' ? at['shape'] : 'v128'}.${kind.slice(5)}${sg}`;
}

function one(name: string, n: number): Row {
  const bytes = new Uint8Array(readFileSync(join(dir, 'simd', `${name}.wasm`)));
  // the interpreter, counting
  const counts = new Map<string, number>();
  let counting = false;
  for (const [kind, op] of Wasm.ops as Map<string, { spec: { eval?: (...a: unknown[]) => unknown } }>) {
    if (!kind.startsWith('v128.')) continue;
    const ev = op.spec.eval;
    if (!ev) continue;
    op.spec.eval = (a: unknown, at: unknown, ctx: unknown) => {
      if (counting) {
        const k = key(kind, at as Record<string, unknown>);
        counts.set(k, (counts.get(k) ?? 0) + 1);
      }
      return ev(a, at, ctx);
    };
  }
  const inst = instantiate(compile(bytes));
  if (n > 1) inst.invoke('bench_run', [1]);
  counting = true;
  const [res] = inst.invoke('bench_run', [n]);
  counting = false;
  // the RV32 emulator, the split code's cycles
  const out = compileRv32Image(bytes);
  const rt = new EmuRuntime({ checks: false, layout: BOARD_LAYOUT });
  rt.stepLimit = 6e9;
  const cm = new CycleModel(rt.m, P4_V1);
  rt.exec = l => cm.run(l);
  const ei = rt.instantiate(out.image, () => undefined);
  const run = ei.exports.get('bench_run');
  if (!run || run.kind !== 'func') throw new Error(`${name}: no bench_run`);
  if (n > 1) rt.call(run.value, [1n]);
  const c0 = cm.counters();
  const [eres] = rt.call(run.value, [BigInt(n)]);
  const c1 = cm.counters();
  const ops = Object.fromEntries([...counts].sort((a, b) => b[1] - a[1]));
  return {
    name,
    n,
    checksum: `0x${((res as number) >>> 0).toString(16).padStart(8, '0')}`,
    emu_checksum: `0x${(eres! & 0xffffffffn).toString(16).padStart(8, '0')}`,
    cycles: Math.round(c1.cycles - c0.cycles),
    instret: c1.instret - c0.instret,
    simd_dynamic: [...counts.values()].reduce((x, y) => x + y, 0),
    ops,
  };
}

if (worker) {
  const b = p4Benchmarks.find(x => x.name === worker)!;
  process.stdout.write(`${JSON.stringify(one(b.name, Math.max(1, Math.round(b.n / div))))}\n`);
} else {
  const hasSimd = (name: string) => decode(new Uint8Array(readFileSync(join(dir, 'simd', `${name}.wasm`)))).codes.some(f => f.body.some(i => SIMD.has(i.op)));
  const names = p4Benchmarks.map(b => b.name).filter(x => (!only.length || only.includes(x)) && hasSimd(x));
  const rows: Row[] = [];
  const queue = [...names];
  const next = (): Promise<void> => {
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
        res(next());
      });
    });
  };
  await Promise.all(Array.from({ length: jobs }, next));
  rows.sort((a, b) => names.indexOf(a.name) - names.indexOf(b.name));
  let bad = 0;
  for (const r of rows) {
    if (r.checksum !== r.emu_checksum) bad++;
    console.log(`${r.name.padEnd(10)} n ${String(r.n).padStart(4)}  ${r.checksum}${r.checksum === r.emu_checksum ? '' : ` (emu ${r.emu_checksum})`}  cycles ${String(r.cycles).padStart(11)}  SIMD executed ${String(r.simd_dynamic).padStart(10)} (${((100 * r.simd_dynamic) / r.instret).toFixed(2)}% of RV32 instret)`);
    for (const [k, v] of Object.entries(r.ops).slice(0, 14)) console.log(`    ${String(v).padStart(10)}  ${k}`);
  }
  console.log(`${bad} checksums differ between the interpreter and the emulator`);
  if (outFile) writeFileSync(outFile, JSON.stringify(rows, null, 1));
  process.exitCode = bad ? 1 : 0;
}
