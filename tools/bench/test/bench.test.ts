// The runner's pieces: statistics, options, the results format and its renderings; then one small check end to end
// (fib through clang, our backend and ctk-c, one call each), when clang and rust-lld are there.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { geomean, median, summarize } from '../stats.ts';
import { buildAll, kernelBuilds, parseArgs, runAll, timingItems } from '../bench.ts';
import { SCHEMA, combine, renderCsv, renderMarkdown, withSummary } from '../results.ts';
import type { Cell, Results } from '../results.ts';
import { findRustLld } from '../../../apps/wasm/bench/build.ts';

test('statistics: median, spread and the noisy flag, geometric mean', () => {
  assert.equal(median([3, 1, 2]), 2);
  assert.equal(median([4, 1, 3, 2]), 2.5);
  assert.deepEqual(summarize([100, 104, 102]), { median: 102, min: 100, max: 104, spread: 4 / 102, noisy: false });
  assert.equal(summarize([100, 125, 110]).noisy, true);
  assert.equal(geomean([2, 8]), 4);
  assert.equal(geomean([]), null);
});

test('options: workloads, builds, the baseline first, check is one call', () => {
  const o = parseArgs(['run', '--workloads', 'fib,kernel/sieve,coremark', '--builds', 'ours,ctkc,gcc', '--extra', 'base=/tmp/x']);
  assert.deepEqual(o.kernels, ['fib', 'sieve']);
  assert.deepEqual(o.programs, ['coremark']);
  assert.deepEqual(kernelBuilds(o), ['clang', 'ours', 'ctkc', 'gcc', 'base']);
  const c = parseArgs(['check']);
  assert.equal(c.kernels.length, 13);
  assert.equal(c.programs, null);
  assert.deepEqual([c.rounds, c.calls, c.warmup], [1, 1, 0]);
  assert.ok(kernelBuilds(c).includes('ctkc-checked'));
  assert.throws(() => parseArgs(['run', '--builds', 'nonesuch']), /unknown build nonesuch/);
  assert.throws(() => parseArgs(['run', '--engines', 'qemu']), /unknown engine/);
});

test("a timed run's items (CTK-043): each kernel, each program project, a program named alone", () => {
  assert.deepEqual(timingItems(parseArgs(['items', '--workloads', 'fib,embench/crc32,zstd'])), ['kernel/fib', 'embench/crc32', 'zstd']);
  assert.equal(timingItems(parseArgs(['items'])).length, 13);
  const progs = timingItems(parseArgs(['items', '--workloads', 'programs']));
  assert.ok(progs.includes('embench') && progs.includes('coremark') && !progs.some(x => x.includes('/')), progs.join(' '));
});

const cell = (workload: string, build: string, samples: number[], ok = true): Cell =>
  withSummary({ workload, build, engine: 'host', unit: 'ns', n: 1, samples, checksum: '1', expected: '1', ok });

const results = (label: string, cells: Cell[]): Results => ({
  schema: SCHEMA, label, started: '2026-12-06T00:00:00.000Z', commit: 'abc', tools: { clang: '18' },
  machine: { host: 'h', arch: 'x64', cpu: 'c', threads: 1, memory_gib: 1, os: null, kernel: 'k', scaling_driver: null, scaling_governor: null, loadavg_start: [0, 0, 0] },
  config: { rounds: 2, calls: 9, warmup: 1, baseline: 'clang', workloads: [], builds: [], engines: ['host'] },
  timing: { timed: true, cpu: 15 }, rounds: [{ round: 1, started: '', seconds: 1, clock_mhz: 3800, interference: { cpu12: 0.5 } }], cells,
});

test('results: ratios to the baseline with their geometric mean, CSV rows, several files combined', () => {
  const a = results('a', [cell('kernel/fib', 'clang', [100e6, 102e6]), cell('kernel/fib', 'ours', [200e6, 204e6]), cell('kernel/sieve', 'clang', [50e6]), cell('kernel/sieve', 'ours', [25e6], false)]);
  const md = renderMarkdown(a);
  assert.match(md, /\| kernel\/fib \| 101 \| 202 \|/);
  assert.match(md, /\| kernel\/sieve \| 50.0 \| 25.0! \|/);
  assert.match(md, /\| \*\*geometric mean\*\* \| \*\*1\.000\*\* \|/); // 2.00 and 0.50
  assert.match(md, /clock 3800–3800 MHz/);
  const csv = renderCsv(a).trim().split('\n');
  assert.equal(csv[0], 'workload,build,engine,unit,n,median,min,max,spread,noisy,ok,ratio_to_clang');
  assert.equal(csv[2], 'kernel/fib,ours,host,ns,1,202000000,200000000,204000000,0.0198,false,true,2');
  const both = combine([a, results('b', [cell('kernel/fib', 'clang', [130e6])])]);
  const fib = both.cells.find(c => c.workload === 'kernel/fib' && c.build === 'clang')!;
  assert.deepEqual(fib.samples, [100e6, 102e6, 130e6]);
  assert.equal(fib.median, 102e6);
  assert.equal(fib.noisy, true);
  assert.equal(both.config.rounds, 4);
  assert.equal(both.label, 'a + b');
  // cells of other sizes or with other results are not combined (PR #13 review)
  const sized = (n: number, checksum = '1'): Cell => ({ ...cell('kernel/fib', 'clang', [1]), n, checksum });
  assert.throws(() => combine([results('a', [sized(1)]), results('b', [sized(2)])]), /kernel\/fib clang host: n is 1 in one file and 2 in another/);
  assert.throws(() => combine([results('a', [sized(1)]), results('b', [sized(1, '7')])]), /checksum is 1 in one file and 7 in another/);
  assert.equal(combine([results('a', [sized(1)]), results('b', [{ ...sized(1), checksum: null }])]).cells[0]!.samples.length, 2);
});

test('results: the parts of one run measured apart (a timed run in items, CTK-043): rounds kept, each cell with its CPU', () => {
  const part = (cpu: number, workload: string, started: string, cells: Cell[]): Results => {
    const r = results(`p${cpu}`, cells);
    return { ...r, started, timing: { timed: true, cpu }, config: { ...r.config, workloads: [workload, 'js/startup'], builds: ['clang', 'ours'] } };
  };
  const fib = part(15, 'kernel/fib', '2026-12-11T10:00:01.000Z', [cell('kernel/fib', 'clang', [100e6, 102e6]), cell('kernel/fib', 'ours', [200e6, 204e6]), cell('js/startup', 'clang', [1e6, 1e6])]);
  const sieve = part(11, 'kernel/sieve', '2026-12-11T10:00:00.000Z', [cell('kernel/sieve', 'clang', [50e6, 51e6]), cell('kernel/sieve', 'ours', [25e6, 26e6]), cell('js/startup', 'clang', [2e6, 2e6])]);
  const r = combine([fib, sieve], { parts: true });
  assert.equal(r.config.rounds, 2);
  assert.deepEqual(r.config.workloads, ['kernel/fib', 'js/startup', 'kernel/sieve']);
  assert.deepEqual(r.timing, { timed: true, cpu: null, cpus: [15, 11] });
  assert.equal(r.started, '2026-12-11T10:00:00.000Z');
  assert.equal(r.label, 'p15');
  assert.deepEqual(r.rounds.map(x => [x.cpu, x.workloads?.[0]]), [[11, 'kernel/sieve'], [15, 'kernel/fib']]);
  const at = (w: string, b: string) => r.cells.find(c => c.workload === w && c.build === b)!;
  assert.deepEqual([at('kernel/fib', 'ours').cpu, at('kernel/sieve', 'ours').cpu, at('js/startup', 'clang').cpu], [15, 11, null]);
  assert.deepEqual(at('js/startup', 'clang').samples, [1e6, 1e6, 2e6, 2e6]);
  assert.match(renderMarkdown(r), /CPUs 15, 11 \(each workload on one/);
  // one part alone is a merged run too: its cells say their CPU
  assert.equal(combine([fib], { parts: true }).cells[0]!.cpu, 15);
});

const haveTools = (() => {
  try {
    execFileSync(process.env['CLANG'] ?? 'clang', ['--version'], { stdio: 'ignore' });
    findRustLld();
    execFileSync(process.env['CC'] || 'cc', ['--version'], { stdio: 'ignore' });
    return process.platform === 'linux';
  } catch {
    return false;
  }
})();

test('check: fib through clang, our backend and ctk-c, one call each, equal checksums', { skip: haveTools ? false : 'needs clang, rust-lld and cc on Linux' }, async () => {
  const work = mkdtempSync(join(tmpdir(), 'ctk-bench-'));
  try {
    const o = parseArgs(['check', '--workloads', 'fib', '--builds', 'ours,ctkc', '--work', work]);
    const r = await runAll(o, await buildAll(o));
    assert.deepEqual(r.cells.map(c => [c.build, c.ok]), [['clang', true], ['ours', true], ['ctkc', true]]);
    assert.equal(r.cells[0]!.checksum, r.cells[1]!.checksum);
    assert.equal(r.timing.timed, false);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
});
