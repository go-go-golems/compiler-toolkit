// 22-board-bench.ts — CTK-008 C3: the 13 benchmarks' RV32 images (scripts/20-bench-images.ts: DIR/ctkc and DIR/clang)
// on the ESP32-P4, with the method of CTK-007's `p4.ts ours-suite`: per benchmark `w reset`, upload, instantiate,
// `w bench ID bench_run n W R` (W untimed calls, then the median of R timed ones with mcycle on core 1), at the P4 n
// (apps/wasm/bench/p4.ts); checksums against the host build at the same size and n (p4.ts hostChecksum). Writes the rows
// to --out (never to apps/wasm/bench/results). Needs the board lease and the engines firmware.
//
//   node --conditions=ctk-source --stack-size=4000 <this file> --dir DIR --sets ctkc,clang --out FILE.json
//        [--runs 5] [--warmup 1] [--only a,b]

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { nativeCflags, warnings } from '../../../../../../apps/wasm/bench/build.ts';
import { p4Benchmarks, p4Defines } from '../../../../../../apps/wasm/bench/p4.ts';
import type { P4Benchmark } from '../../../../../../apps/wasm/bench/p4.ts';
import { Port } from '../../../../../../apps/wasm/p4/host/serial.ts';
import { uploadImage, wInst } from '../../../../../../apps/wasm/p4/host/wasmrt.ts';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../../..');
/** p4.ts's hostChecksum (p4.ts runs its command line when imported): the C at the P4 size and n, built for the host */
function hostChecksum(b: P4Benchmark): string {
  const hostBuild = join(repo, 'apps/wasm/p4/build/host');
  mkdirSync(hostBuild, { recursive: true });
  const driver = join(hostBuild, 'bench-native');
  if (!existsSync(driver)) execFileSync('clang', ['-O2', ...warnings, '-o', driver, join(repo, 'apps/wasm/bench/driver/native.c')]);
  const so = join(hostBuild, `${b.name}.so`);
  execFileSync('clang', [...nativeCflags, ...warnings, ...p4Defines(b), '-o', so, join(repo, 'apps/wasm/bench/src', `${b.name}.c`)]);
  const args = [so, String(b.n), '--runs', '1', '--warmup', '0', '--name', b.name, '--engine', 'host-native'];
  if (b.result === 'i64') args.push('--result', 'i64');
  return (JSON.parse(execFileSync(driver, args, { encoding: 'utf8' })) as { checksum: string }).checksum;
}

const argv = process.argv.slice(2);
const opt = (k: string, d: string) => (argv.includes(k) ? argv[argv.indexOf(k) + 1]! : d);
const dir = resolve(opt('--dir', ''));
const sets = opt('--sets', 'ctkc,clang').split(',');
const outFile = resolve(opt('--out', ''));
const runs = Number(opt('--runs', '5'));
const warmup = Number(opt('--warmup', '1'));
const only = opt('--only', '').split(',').filter(Boolean);
if (!opt('--dir', '') || !opt('--out', '')) throw new Error('--dir DIR --out FILE');

const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]!;
const toDec = (c: string, i64: boolean) => (i64 ? BigInt(c).toString() : String(Number(BigInt(c) & 0xffffffffn)));
const set = p4Benchmarks.filter(b => !only.length || only.includes(b.name));
const host = new Map(set.map(b => [b.name, hostChecksum(b)]));
const rows: Record<string, unknown>[] = [];
let board: Record<string, unknown> = {};
const port = new Port();
try {
  board = Port.json(port.waitReady())[0] ?? {};
  const hz = Number(board['measured_hz_core1'] ?? 360e6);
  for (const b of set)
    for (const s of sets) {
      const img = new Uint8Array(readFileSync(join(dir, s, `${b.name}.img`)));
      port.command('w reset', 10_000);
      uploadImage(port, img);
      const inst = wInst(port, []);
      if (inst.kind !== 'ok') {
        rows.push({ name: b.name, set: s, error: JSON.stringify(inst) });
        console.error(`${b.name} ${s}: ${JSON.stringify(inst)}`);
        continue;
      }
      const lines = port.command(`w bench ${inst.id} bench_run ${b.n} ${warmup} ${runs}`, 7_200_000);
      const err = lines.find(l => l.startsWith('#ERR') || l.startsWith('#TRAP'));
      if (err) {
        rows.push({ name: b.name, set: s, error: err });
        console.error(`${b.name} ${s}: ${err}`);
        continue;
      }
      const j = Port.json(lines).find(x => x['bench'])!;
      const cycles = (j['cycles'] as number[]).map(Number);
      const instret = (j['instret'] as number[]).map(Number);
      const checksum = String(j['checksum']);
      const agree = toDec(checksum, b.result === 'i64') === host.get(b.name) && j['checksums_agree'] === true;
      const row = { name: b.name, set: s, n: b.n, checksum, host_checksum: host.get(b.name), agree, median_cycles: median(cycles), median_instret: median(instret), median_ms: (median(cycles) / hz) * 1e3, cycles, instret, code_bytes: j['code_bytes'], image_bytes: img.length };
      rows.push(row);
      console.error(`${b.name.padEnd(13)} ${s.padEnd(6)} ${(row.median_cycles / 1e6).toFixed(2).padStart(9)} Mcycles ${(row.median_instret / 1e6).toFixed(2).padStart(9)} Minstret  checksum ${checksum} ${agree ? '= host' : `!= host ${host.get(b.name)}`}`);
    }
} finally {
  port.close();
}
writeFileSync(outFile, `${JSON.stringify({ date: new Date().toISOString(), board, dir, sets, runs, warmup, rows }, null, 1)}\n`);
if (!rows.every(r => r['agree'] === true)) process.exitCode = 1;
