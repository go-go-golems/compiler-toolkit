// 71-model-vs-board.ts — the P4 cycle model's prediction for our benchmark images against the board (CTK-007 R3):
// each image of apps/wasm/p4/build/ours (the bytes `p4.ts ours-suite` uploaded) runs under the emulator runtime with
// packages/rv32's CycleModel (P4_V1) at its P4 n (apps/wasm/bench/p4.ts), one warm-up call first (at --warm-n, default
// 1, to warm the caches without doubling the run), then the measured call; the board's median cycles and instret come
// from a `p4.ts ours-suite` results file.
//
// The map is the board's, as far as the model knows it: contexts, tables and the stack in internal SRAM, linear
// memories in PSRAM, and (unlike emu.ts's P4_LAYOUT, which puts code in flash) code in PSRAM, where wasmrt.c's code arena
// is. The helpers are the emulator's library in the code region; on the board they are the ROM's libgcc and newlib's
// libm (internal ROM and flash), so f64-heavy benchmarks differ there.
//
//   node --conditions=ctk-source 71-model-vs-board.ts --runs apps/wasm/bench/results/<date>-picocalc-p4-ours-runs.json
//        [--only a,b] [--warm-n N] [--limit INSTRUCTIONS] [--out FILE.json]
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CycleModel, P4_V1 } from '@go-go-golems/rv32';
import { p4Benchmarks } from '../../../../../../apps/wasm/bench/p4.ts';
import { EmuRuntime, P4_LAYOUT } from '../../../../../../apps/wasm/src/backend/rv32/emu.ts';
import type { EmuLayout } from '../../../../../../apps/wasm/src/backend/rv32/emu.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const root = resolve(here, '../../../../../..');
const argv = process.argv.slice(2);
const opt = (k: string, d: string) => (argv.includes(k) ? argv[argv.indexOf(k) + 1]! : d);
const only = opt('--only', '').split(',').filter(Boolean);
const warmN = Number(opt('--warm-n', '1'));
const limit = Number(opt('--limit', '3e9'));
const runsFile = opt('--runs', '');
const outFile = opt('--out', '');
if (!runsFile) throw new Error('--runs FILE (a p4.ts ours-suite results file)');
const board = JSON.parse(readFileSync(resolve(runsFile), 'utf8')) as { date: string; rows: Record<string, unknown>[] };

/** code in PSRAM above the memories, as the board's code arena */
const BOARD_LAYOUT: EmuLayout = { ...P4_LAYOUT, code: [0x4b000000, 0x4c000000], mems: [0x48000000, 0x4b000000] };

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length % 2 ? s[s.length >> 1]! : (s[(s.length >> 1) - 1]! + s[s.length >> 1]!) / 2;
};
const rows: Record<string, unknown>[] = [];
for (const b of p4Benchmarks) {
  if (only.length && !only.includes(b.name)) continue;
  const br = board.rows.find(r => r['name'] === b.name && r['n'] === b.n);
  if (!br || br['error']) {
    console.error(`${b.name}: no board result at n=${b.n}`);
    continue;
  }
  const img = new Uint8Array(readFileSync(join(root, 'apps/wasm/p4/build/ours', `${b.name}.img`)));
  const rt = new EmuRuntime({ checks: false, layout: BOARD_LAYOUT });
  rt.stepLimit = limit;
  const cm = new CycleModel(rt.m, P4_V1);
  rt.exec = l => cm.run(l);
  const inst = rt.instantiate(img, () => undefined);
  const run = inst.exports.get('bench_run');
  if (!run || run.kind !== 'func') throw new Error(`${b.name}: no bench_run`);
  const t0 = Date.now();
  if (warmN > 0) rt.call(run.value, [BigInt(warmN)]);
  const c0 = cm.counters();
  const [res] = rt.call(run.value, [BigInt(b.n)]);
  const c1 = cm.counters();
  const checksum = b.result === 'i64' ? `0x${res!.toString(16).padStart(16, '0')}` : `0x${(res! & 0xffffffffn).toString(16).padStart(8, '0')}`;
  const cycles = c1.cycles - c0.cycles;
  const instret = c1.instret - c0.instret;
  const boardCycles = Number(br['median_cycles']);
  const boardInstret = median((br['instret'] as number[]).map(Number));
  const row = {
    name: b.name, n: b.n, checksum, board_checksum: br['checksum'], checksum_agrees: checksum === br['checksum'],
    model_cycles: cycles, board_cycles: boardCycles, model_over_board: cycles / boardCycles,
    model_instret: instret, board_instret: boardInstret, instret_ratio: instret / boardInstret,
    model_cpi: cycles / instret, board_cpi: boardCycles / boardInstret,
    l1d_misses: c1.l1d.misses - c0.l1d.misses, l2_misses: c1.l2.misses - c0.l2.misses,
    mispredicts: c1.mispredicts - c0.mispredicts, host_s: (Date.now() - t0) / 1e3,
  };
  rows.push(row);
  console.error(JSON.stringify(row));
}
const f = (x: number) => (x / 1e6).toFixed(1);
const L = [
  `# The P4 cycle model against the board, our images (board run ${board.date})`,
  '',
  '| benchmark | n | model Mcycles | board Mcycles | model / board | model Minstret | board Minstret | instret ratio | model CPI | board CPI | checksum = board |',
  '|---|--:|--:|--:|--:|--:|--:|--:|--:|--:|:-:|',
];
for (const r of rows as Record<string, number & string>[])
  L.push(
    `| ${r['name']} | ${r['n']} | ${f(r['model_cycles'])} | ${f(r['board_cycles'])} | ${Number(r['model_over_board']).toFixed(3)} | ${f(r['model_instret'])} | ${f(r['board_instret'])} | ${Number(r['instret_ratio']).toFixed(3)} | ${Number(r['model_cpi']).toFixed(2)} | ${Number(r['board_cpi']).toFixed(2)} | ${r['checksum_agrees'] ? 'yes' : '**no**'} |`,
  );
const ratios = rows.map(r => Number(r['model_over_board']));
const geo = Math.exp(ratios.reduce((a, x) => a + Math.log(x), 0) / ratios.length);
const absErr = ratios.map(x => Math.abs(Math.log(x)));
L.push('', `Geomean model / board: ${geo.toFixed(3)} over ${rows.length} benchmarks; mean |log error| ${(absErr.reduce((a, x) => a + x, 0) / absErr.length * 100).toFixed(1)} %.`);
console.log(L.join('\n'));
if (outFile) {
  writeFileSync(outFile, `${JSON.stringify({ board_runs: runsFile, warm_n: warmN, layout: BOARD_LAYOUT, rows, geomean_model_over_board: geo }, null, 1)}\n`);
  writeFileSync(outFile.replace(/\.json$/, '.md'), `${L.join('\n')}\n`);
}
