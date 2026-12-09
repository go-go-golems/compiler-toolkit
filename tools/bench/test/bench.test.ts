// The runner's pieces: statistics, options, the results format and its renderings; then small checks end to end: fib
// through clang, our backend and ctk-c, one call each, when clang and rust-lld are there; the JS kernel fib on every JS
// build, when node 22.23.5 is there (js.ts).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { geomean, median, summarize } from '../stats.ts';
import { buildAll, checkItems, jsBuilds, kernelBuilds, parseArgs, runAll } from '../bench.ts';
import { JS_KERNELS, jsKernel, jsSize } from '../js.ts';
import { SCHEMA, combine, jsRunTime, renderCsv, renderJsCsv, renderMarkdown, withSummary } from '../results.ts';
import { captureNode } from '@go-go-golems/ctk-js';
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

test('JS options: the js workloads with their startup program, the JS builds, check items, sizes', () => {
  const o = parseArgs(['run', '--workloads', 'js/mandel,fib,js/fib']);
  assert.deepEqual(o.kernels, ['fib']); // `fib` alone is the C kernel
  assert.deepEqual(o.js, ['fib', 'mandel', 'startup']);
  assert.deepEqual(jsBuilds(o), ['node', 'node-sparkplug', 'node-jitless', 'ours', 'ours-wasm', 'ign']);
  const all = parseArgs(['check', '--workloads', 'js', '--builds', 'ours-wasm,node']);
  assert.equal(all.js.length, JS_KERNELS.length);
  assert.deepEqual(all.kernels, []);
  assert.deepEqual(jsBuilds(all), ['ours-wasm', 'node']);
  assert.deepEqual(checkItems(all).slice(0, 3), ['ours-wasm/js/fib', 'node/js/fib', 'ours-wasm/js/loop']);
  assert.equal(checkItems(all).length, 2 * JS_KERNELS.length);
  assert.throws(() => parseArgs(['run', '--workloads', 'js/nonesuch']), /no JS kernel nonesuch/);
  const fib = jsKernel('fib');
  assert.deepEqual([jsSize(fib, 'ours', false), jsSize(fib, 'ign', false), jsSize(fib, 'ign', true)], [fib.n, fib.ign, fib.check]);
  for (const k of JS_KERNELS) assert.ok(k.check <= k.ign && k.ign <= k.n, `${k.name}: check n <= ign n <= n`);
});

const jsCell = (workload: string, build: string, n: number, samples: number[], run_ns?: number[]): Cell =>
  withSummary({ workload, build, engine: 'host', unit: 'ns', n, samples, checksum: '1', expected: '1', ok: true, ...(run_ns ? { detail: { run_ns } } : {}) });

test('JS results: run times less the startup, the interpreter scaled, ratios, CSV, run times combined', () => {
  const r = results('js', [
    jsCell('js/fib', 'node', 1000, [140e6, 150e6], [100e6, 110e6]),
    jsCell('js/fib', 'node-sparkplug', 1000, [400e6], [360e6]),
    jsCell('js/fib', 'ours', 1000, [303e6]),
    jsCell('js/fib', 'ign', 10, [900e6], [500e6]),
    jsCell('js/startup', 'node', 0, [40e6], [5e6]),
    jsCell('js/startup', 'node-sparkplug', 0, [50e6], [10e6]),
    jsCell('js/startup', 'ours', 0, [3e6]),
    jsCell('js/startup', 'ign', 0, [800e6], [2e6]),
  ]);
  const at = (b: string) => jsRunTime(r, r.cells.find(c => c.workload === 'js/fib' && c.build === b)!);
  assert.deepEqual(at('node'), { ns: 100e6, scaled: false }); // the median of 100 and 110, less 5
  assert.deepEqual(at('ours'), { ns: 300e6, scaled: false }); // wall time less the startup's
  assert.deepEqual(at('ign'), { ns: 49800e6, scaled: true }); // (500 - 2) x 1000 / 10
  assert.equal(jsRunTime(r, r.cells.find(c => c.workload === 'js/startup')!), null);
  const md = renderMarkdown(r);
  assert.doesNotMatch(md, /## host: median ms/); // JS cells only in the JS section
  assert.match(md, /\| js\/fib \| 145 \| 400 \| 303 \| 900 \|/);
  assert.match(md, /\| js\/fib \| 100 \| 350 \| 300 \| 49800\* \|/);
  assert.match(md, /relative to node-sparkplug[^]*\| js\/fib \| 0\.29 \| 0\.86 \| 142\.29 \|/);
  assert.match(md, /relative to node \(lower[^]*\| js\/fib \| 3\.50 \| 3\.00 \| 498\.00 \|/);
  const csv = renderJsCsv(r).trim().split('\n');
  assert.equal(csv[0], 'host,arch,workload,build,n,wall_ms,wall_min_ms,wall_max_ms,inside_ms,run_ms,run_scaled,startup_wall_ms,run_ratio_to_node_sparkplug,run_ratio_to_node,noisy,ok');
  assert.equal(csv[3], 'h,x64,js/fib,ours,1000,303,303,303,,300,false,3,0.8571,3,false,true');
  assert.equal(renderJsCsv(results('none', [cell('kernel/fib', 'clang', [1])])), '');
  const both = combine([r, results('more', [jsCell('js/fib', 'node', 1000, [160e6], [120e6])])]);
  assert.deepEqual(both.cells.find(c => c.workload === 'js/fib' && c.build === 'node')!.detail, { run_ns: [100e6, 110e6, 120e6] });
});

const haveNode22 = (() => {
  try {
    execFileSync(process.env['CC'] || 'cc', ['--version'], { stdio: 'ignore' });
    return process.platform === 'linux' && captureNode() !== null;
  } catch {
    return false;
  }
})();

test('check: the JS kernel fib and the startup program on every JS build, node\'s output', { skip: haveNode22 ? false : 'needs node 22.23.5 (npm run node22 -w apps/js) and cc on Linux' }, async () => {
  const work = mkdtempSync(join(tmpdir(), 'ctk-bench-js-'));
  try {
    const o = parseArgs(['check', '--workloads', 'js/fib', '--work', work]);
    const r = await runAll(o, await buildAll(o));
    assert.deepEqual(r.cells.filter(c => !c.ok).map(c => `${c.workload} ${c.build}: ${c.error ?? c.checksum}`), []);
    assert.equal(r.cells.length, 2 * 6);
    assert.ok(r.cells.every(c => c.checksum === c.expected && c.expected !== null));
    assert.ok(r.cells.filter(c => c.build !== 'ours').every(c => Array.isArray(c.detail?.['run_ns'])), 'every runner but the native one times itself');
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
});
