// 63-quickjs-timing.ts — helpers of 61/62-quickjs-timing.sh, run on uu in the synced worktree (the repository is the
// current directory; this file sits in ~/ctk-uu/scripts, outside it, so apps/ is imported by absolute path).
//   node --conditions=ctk-source 63-quickjs-timing.ts so MODULE.wasm OUT.so    apps/wasm's x86-64 backend, ctk-c's runtime
//   node --conditions=ctk-source 63-quickjs-timing.ts json OUTDIR              the results as JSON on stdout
// The JSON: per build, microbench.js's time per test (ns, the median over the runs) and their sum, and the toolkit
// bundles' wall times (ms) with their median; the ratios of each build to gcc: the geometric mean of microbench's
// per-test ratios over the tests every build ran, and the toolkit's median wall time. microbench's own wall time is
// recorded but not compared: it calibrates its loops to a fixed time.
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const [cmd, ...args] = process.argv.slice(2);
const repo = process.env['CTK_REPO'] ?? process.cwd();

const median = (xs: number[]): number => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};

if (cmd === 'so') {
  const [wasm, so] = args;
  const native = await import(join(repo, 'apps/c/src/native.ts'));
  native.buildWasiHost();
  native.compileNative(new Uint8Array(readFileSync(wasm)), so);
  console.log(`${so}`);
} else if (cmd === 'json') {
  const [dir] = args;
  const wall = readFileSync(join(dir, 'wall.tsv'), 'utf8').trim().split('\n').map(l => l.split('\t'));
  const builds = ['gcc', 'clang', 'ref', 'ctkc'];
  const out: Record<string, unknown> = {
    what: "QuickJS 2026-06-04 on uu (Ryzen 9 3950X), CPU 15 (19-uu-timed.sh): `qjs --std tests/microbench.js` (per-test ns) and the toolkit's four test bundles (wall ms)",
    versions: existsSync(join(dir, 'versions.txt')) ? readFileSync(join(dir, 'versions.txt'), 'utf8').trim().split('\n') : [],
    state: existsSync(dir + '.state.txt') ? readFileSync(dir + '.state.txt', 'utf8').trim().split('\n') : [],
  };
  const per: Record<string, { wallMs: number[]; toolkitMs: number[]; failed: number; tests: Record<string, number[]> }> = {};
  for (const b of builds) per[b] = { wallMs: [], toolkitMs: [], failed: 0, tests: {} };
  for (const [b, , what, ms, rc] of wall) {
    (what === 'toolkit' ? per[b].toolkitMs : per[b].wallMs).push(Number(ms));
    if (rc !== '0') per[b].failed++;
  }
  // a toolkit run passes only if every bundle printed `failed 0`
  for (const f of readdirSync(dir).filter(f => f.endsWith('.toolkit'))) {
    const b = f.replace(/-\d+\.toolkit$/, '');
    const text = readFileSync(join(dir, f), 'utf8');
    if (per[b] && (text.match(/passed \d+, failed 0/g) ?? []).length !== 4) per[b].failed++;
  }
  for (const f of readdirSync(dir).filter(f => f.endsWith('.out'))) {
    const b = f.replace(/-\d+\.out$/, '');
    if (!per[b]) continue;
    for (const line of readFileSync(join(dir, f), 'utf8').split('\n')) {
      // "            empty_loop      10000      1.23"  (TEST N TIME); the header and the total line are skipped
      const m = /^\s*([a-z_0-9]+)\s+(\d+)\s+([\d.]+)\s*$/.exec(line);
      if (m) (per[b].tests[m[1]] ??= []).push(Number(m[3]));
    }
  }
  const res: Record<string, unknown> = {};
  const med: Record<string, Record<string, number>> = {};
  for (const b of builds) {
    med[b] = Object.fromEntries(Object.entries(per[b].tests).map(([t, xs]) => [t, median(xs)]));
    res[b] = {
      toolkitMs: per[b].toolkitMs,
      toolkitMsMedian: per[b].toolkitMs.length ? median(per[b].toolkitMs) : null,
      microbenchWallMs: per[b].wallMs,
      failedRuns: per[b].failed,
      microbenchTotalNs: Math.round(Object.values(med[b]).reduce((a, x) => a + x, 0) * 100) / 100,
      microbenchNs: med[b],
    };
  }
  const common = Object.keys(med['gcc'] ?? {}).filter(t => builds.every(b => med[b][t] > 0));
  const ratios: Record<string, unknown> = {};
  for (const b of builds) {
    const g = (res['gcc'] as { toolkitMsMedian: number }).toolkitMsMedian;
    const w = (res[b] as { toolkitMsMedian: number }).toolkitMsMedian;
    const geo = common.length ? Math.exp(common.reduce((a, t) => a + Math.log(med[b][t] / med['gcc'][t]), 0) / common.length) : null;
    ratios[b] = { toolkitWall: g && w ? Math.round((w / g) * 1000) / 1000 : null, microbenchGeomean: geo === null ? null : Math.round(geo * 1000) / 1000 };
  }
  out['testsCompared'] = common.length;
  out['ratiosToGcc'] = ratios;
  out['builds'] = res;
  console.log(JSON.stringify(out, null, 1));
} else {
  console.error('usage: 63-quickjs-timing.ts so MODULE.wasm OUT.so | json OUTDIR');
  process.exit(2);
}
