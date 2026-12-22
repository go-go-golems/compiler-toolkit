import { build, median, time, tune } from './tune.ts';
import { tactics } from './tactics.ts';

const shapes = [[1, 784, 128], [1, 128, 10], [64, 64, 64], [128, 128, 128], [256, 256, 256], [64, 256, 4], [256, 8, 16], [512, 64, 3], [8, 512, 512]] as const;
const f = (x: number) => x.toPrecision(3).padStart(9);
console.log('M x K x N'.padEnd(16), ...tactics.map(t => t.name.padStart(9)), '  winner      vs dot  GFLOP/s');
for (const [M, K, N] of shapes) {
  const rows = tune({ M, K, N }), ms = new Map(rows.map(r => [r.tactic, r.ms]));
  console.log(`${M}x${K}x${N}`.padEnd(16), ...tactics.map(t => ms.has(t.name) ? f(ms.get(t.name)!) : '-'.padStart(9)),
    ' ', rows[0].tactic.padEnd(10), (ms.get('dot')! / rows[0].ms).toFixed(1).padStart(6) + 'x', (2 * M * K * N / rows[0].ms / 1e6).toFixed(1).padStart(8));
}
console.log('\n20 repeated builds: how often each tactic wins');
for (const [M, K, N] of [[64, 64, 64], [1, 784, 128], [256, 8, 16], [8, 512, 512]] as const) for (const samples of [1, 5, 15]) {
  const wins = new Map<string, number>();
  for (let i = 0; i < 20; i++) { const w = tune({ M, K, N }, { samples, target: 0.5 })[0].tactic; wins.set(w, (wins.get(w) ?? 0) + 1); }
  console.log(`${M}x${K}x${N}`.padEnd(14), `samples ${String(samples).padStart(2)}`, [...wins].sort((a, b) => b[1] - a[1]).map(([t, n]) => `${t} ${n}`).join(', '));
}
const t0 = performance.now(); for (const t of tactics) build(t, { M: 64, K: 64, N: 64 }); console.log('\ncompile all 7 candidates once:', (performance.now() - t0).toFixed(0), 'ms');
void median; void time;
