// The JS benchmarks' pieces: options, sizes and check items; the reports (run times less the startup program, the
// interpreter scaled, ratios, the CSV, several files combined); then the JS kernel fib and the startup program on every
// build end to end, when node 22.23.5 is there.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SCHEMA, combine, withSummary } from '@go-go-golems/ctk-bench/results';
import type { Cell, Results } from '@go-go-golems/ctk-bench/results';
import { captureNode, readProfile } from '@go-go-golems/ctk-js';
import { checkItems, parseArgs, runAll } from '../bench.ts';
import { JS_BUILDS, JS_WORKLOADS, buildJs, jsSize, jsWorkload, profileFile, sizeOf, trainSize } from '../js.ts';
import { PER_ROUND, jsRunTime, renderJsCsv, renderJsMarkdown } from '../render.ts';

const KERNELS = JS_WORKLOADS.filter(k => k.kind === 'kernel');
const PROGRAMS = JS_WORKLOADS.filter(k => k.kind === 'program');

test('options: the workloads with their startup program, the builds, check items, sizes', () => {
  const o = parseArgs(['run', '--workloads', 'js/mandel,fib']);
  assert.deepEqual(o.workloads, ['fib', 'mandel', 'startup']);
  assert.deepEqual(o.builds, ['node', 'node-sparkplug', 'node-jitless', 'ours', 'ours-wasm', 'ign', 'ours-pgo', 'ours-pgo-wasm', 'ours-front']);
  assert.equal(parseArgs(['run']).workloads.length, JS_WORKLOADS.length);
  assert.equal(parseArgs(['run', '--workloads', 'js']).workloads.length, JS_WORKLOADS.length);
  // the kinds by name (CTK-JS-016): the startup program comes with the programs too
  assert.deepEqual(parseArgs(['run', '--workloads', 'kernels']).workloads, KERNELS.map(k => k.name));
  assert.deepEqual(parseArgs(['run', '--workloads', 'programs']).workloads, ['startup', ...PROGRAMS.map(k => k.name)]);
  const c = parseArgs(['check', '--builds', 'ours-wasm,node']);
  assert.equal(c.rounds, 1);
  assert.deepEqual(checkItems(c).slice(0, 3), ['ours-wasm/fib', 'node/fib', 'ours-wasm/loop']);
  assert.equal(checkItems(c).length, 2 * JS_WORKLOADS.length);
  assert.throws(() => parseArgs(['run', '--workloads', 'nonesuch']), /no JS workload nonesuch/);
  assert.throws(() => parseArgs(['run', '--builds', 'clang']), /unknown build clang/);
  const fib = jsWorkload('fib');
  assert.deepEqual([jsSize(fib, 'ours', false), jsSize(fib, 'ign', false), jsSize(fib, 'ign', true)].map(s => [s.n, s.tag]), [[fib.n, String(fib.n)], [fib.ign, String(fib.ign)], [fib.check, String(fib.check)]]);
  for (const k of JS_WORKLOADS) assert.ok(k.check <= k.ign && k.ign <= k.n, `${k.name}: check n <= ign n <= n`);
  // the training size (CTK-JS-014): a size of its own, never the timed one; series' past its int32 overflow at 46341
  for (const k of KERNELS) assert.ok(k.train === null ? k.name === 'startup' : k.train !== k.n && k.train !== k.ign && k.train <= k.ign, `${k.name}: train n`);
  assert.ok(jsWorkload('series').train! >= 46341);
  // a program's training run is never its timed run: another size, or another input (seed, file) (CTK-JS-016 §2.2)
  for (const p of PROGRAMS) assert.notEqual(trainSize(p)!.tag, jsSize(p, 'ours', false).tag, `${p.name}: its own training input`);
  const acorn = jsWorkload('acorn-parse');
  assert.deepEqual(sizeOf(acorn, 8, 'run'), { n: 8, consts: { N: 8, INPUT: 'acorn/dist/acorn.js' }, tag: 'N8-INPUTacorn' });
  assert.equal(trainSize(acorn)!.tag, 'N2-INPUTreact.production');
  assert.equal(jsSize(jsWorkload('semver-many'), 'ours', true).tag, 'N1-K50-SEED7');
  assert.deepEqual(parseArgs(['run', '--train-n', '40000']).trainN, 40000);
  assert.ok(parseArgs(['run']).builds.includes('ours-pgo'), 'the profiled builds are among the default ones');
});

const cell = (workload: string, build: string, n: number, samples: number[], run_ns?: number[]): Cell =>
  withSummary({ workload, build, engine: 'host', unit: 'ns', n, samples, checksum: '1', expected: '1', ok: true, ...(run_ns ? { detail: { run_ns } } : {}) });

const results = (label: string, cells: Cell[]): Results => ({
  schema: SCHEMA, label, started: '2026-12-09T00:00:00.000Z', commit: 'abc', tools: { node22: 'v22.23.5' },
  machine: { host: 'h', arch: 'x64', cpu: 'c', threads: 1, memory_gib: 1, os: null, kernel: 'k', scaling_driver: null, scaling_governor: null, loadavg_start: [0, 0, 0] },
  config: { rounds: 2, calls: 0, warmup: 0, baseline: 'node', workloads: [], builds: [], engines: ['host'] },
  timing: { timed: true, cpu: 15 }, rounds: [{ round: 1, started: '', seconds: 1, clock_mhz: 3800, interference: { cpu12: 0.5 } }], cells,
});

test('reports: run times less the startup, the interpreter scaled, ratios, the CSV, run times combined', () => {
  const r = results('js', [
    cell('js/fib', 'node', 1000, [140e6, 150e6], [100e6, 110e6]),
    cell('js/fib', 'node-sparkplug', 1000, [400e6], [360e6]),
    cell('js/fib', 'ours', 1000, [303e6]),
    cell('js/fib', 'ign', 10, [900e6], [500e6]),
    cell('js/startup', 'node', 0, [40e6], [5e6]),
    cell('js/startup', 'node-sparkplug', 0, [50e6], [10e6]),
    cell('js/startup', 'ours', 0, [3e6]),
    cell('js/startup', 'ign', 0, [800e6], [2e6]),
  ]);
  const at = (b: string) => jsRunTime(r, r.cells.find(c => c.workload === 'js/fib' && c.build === b)!);
  assert.deepEqual(at('node'), { ns: 100e6, scaled: false }); // the median of 100 and 110, less 5
  assert.deepEqual(at('ours'), { ns: 300e6, scaled: false }); // wall time less the startup's
  assert.deepEqual(at('ign'), { ns: 49800e6, scaled: true }); // (500 - 2) x 1000 / 10
  assert.equal(jsRunTime(r, r.cells.find(c => c.workload === 'js/startup')!), null);
  const md = renderJsMarkdown(r);
  assert.match(md, /^# Benchmarks: js/); // tools/bench's header
  assert.match(md, /clock 3800–3800 MHz/);
  assert.match(md, /\| js\/fib \| 145 \| 400 \| 303 \| 900 \|/);
  assert.match(md, /\| js\/fib \| 100 \| 350 \| 300 \| 49800\* \|/);
  assert.match(md, /relative to node-sparkplug[^]*\| js\/fib \| 0\.29 \| 0\.86 \| 142\.29 \|/);
  assert.match(md, /relative to node \(lower[^]*\| js\/fib \| 3\.50 \| 3\.00 \| 498\.00 \|/);
  const csv = renderJsCsv(r).trim().split('\n');
  assert.equal(csv[0], 'host,arch,workload,kind,build,n,wall_ms,wall_min_ms,wall_max_ms,inside_ms,run_ms,run_scaled,startup_wall_ms,run_ratio_to_node_sparkplug,run_ratio_to_node,noisy,ok');
  assert.equal(csv[3], 'h,x64,js/fib,kernel,ours,1000,303,303,303,,300,false,3,0.8571,3,false,true');
  const both = combine([r, results('more', [cell('js/fib', 'node', 1000, [160e6], [120e6])])], { perRound: PER_ROUND });
  assert.deepEqual(both.cells.find(c => c.workload === 'js/fib' && c.build === 'node')!.detail, { run_ns: [100e6, 110e6, 120e6] });
  // without perRound, combine keeps the first file's detail
  assert.deepEqual(combine([r, results('more', [cell('js/fib', 'node', 1000, [160e6], [120e6])])]).cells[0]!.detail, { run_ns: [100e6, 110e6] });
});

test('reports: a geometric mean for the kernels and one for the programs, never one over both; the compile table (CTK-JS-016)', () => {
  const compiled = (c: Cell, ms: Record<string, number>, bytes: number): Cell => ({ ...c, detail: { ...c.detail, compile: { ms, bytes, buildPeakKiB: 54321 } } });
  const r = results('js', [
    cell('js/fib', 'node', 1000, [110e6], [110e6]),
    cell('js/fib', 'ours', 1000, [210e6]),
    cell('js/gcd', 'node', 1000, [110e6], [110e6]),
    cell('js/gcd', 'ours', 1000, [810e6]),
    compiled(cell('js/richards', 'ours', 1000, [410e6]), { compileWhole: 3000, optimizeMid: 1200, legalize: 400, select: 300, allocate: 900, emit: 200, cc: 150 }, 123456),
    cell('js/richards', 'node', 1000, [110e6], [110e6]),
    cell('js/startup', 'node', 0, [10e6], [10e6]),
    cell('js/startup', 'ours', 0, [10e6]),
  ]);
  const md = renderJsMarkdown(r);
  // kernels: 2 and 8, geometric mean 4; programs: 4 alone
  assert.match(md, /relative to node \(lower[^]*\| js\/fib \| 2\.00 \|\n\| js\/gcd \| 8\.00 \|\n\| \*\*geometric mean \(kernels\)\*\* \| \*\*4\.000\*\* \|\n\| js\/richards \| 4\.00 \|\n\| \*\*geometric mean \(programs\)\*\* \| \*\*4\.000\*\* \|/);
  assert.match(md, /## JS: compile time[^]*\| workload \| build \| compileWhole \| optimizeMid \| legalize \| select \| allocate \| emit \| cc \| total \| bytes \|[^]*\| js\/richards \| ours \| 3000 \| 1200 \| 400 \| 300 \| 900 \| 200 \| 150 \| 6150 \| 123456 \| 54321 \|/);
  assert.equal(renderJsCsv(r).split('\n').find(l => l.includes('js/richards,'))!.split(',')[3], 'program');
});

const haveNode22 = (() => {
  try {
    execFileSync(process.env['CC'] || 'cc', ['--version'], { stdio: 'ignore' });
    return process.platform === 'linux' && captureNode() !== null;
  } catch {
    return false;
  }
})();

test('reports: the interpreter is scaled to the full size without a node cell (another full-size build, else the kernel table) (PR #51 review)', () => {
  // --builds node-sparkplug,ign: the reference size is node-sparkplug's n, not ign's own
  const r = results('js', [
    cell('js/fib', 'node-sparkplug', 1000, [400e6], [360e6]),
    cell('js/fib', 'ign', 10, [900e6], [500e6]),
    cell('js/startup', 'node-sparkplug', 0, [50e6], [10e6]),
    cell('js/startup', 'ign', 0, [800e6], [2e6]),
  ]);
  const ign = (x: Results) => jsRunTime(x, x.cells.find(c => c.workload === 'js/fib' && c.build === 'ign')!);
  assert.deepEqual(ign(r), { ns: 49800e6, scaled: true }); // (500 - 2) x 1000 / 10
  // --builds ign alone: the kernel table's n
  const alone = results('js', [cell('js/fib', 'ign', 10, [900e6], [500e6]), cell('js/startup', 'ign', 0, [800e6], [2e6])]);
  assert.deepEqual(ign(alone), { ns: ((500e6 - 2e6) * jsWorkload('fib').n) / 10, scaled: true });
});

const node22 = captureNode();
test('the pinned node installed after a failed discovery is found: a missing node is not remembered (PR #51 review)', { skip: !node22 ? 'needs node 22.23.5' : node22 === process.execPath ? 'this process is node 22.23.5: discovery returns it' : false }, () => {
  const empty = mkdtempSync(join(tmpdir(), 'ctk-bench-js-nonode-'));
  try {
    // a process with no pinned node where it looks (no $CTK_JS_NODE, an empty third-party directory and home), which
    // then gets one (as installNode22 provides it), asked again in the same process
    const script = `import { captureNode, readProfile } from '@go-go-golems/ctk-js';
const before = captureNode();
process.env.CTK_JS_NODE = ${JSON.stringify(node22)};
console.log(JSON.stringify([before, captureNode()]));`;
    const env: Record<string, string> = { ...(process.env as Record<string, string>), HOME: empty, CTK_THIRD_PARTY: empty, NODE_OPTIONS: '' };
    delete env['CTK_JS_NODE'];
    const out = execFileSync(process.execPath, ['--conditions=ctk-source', '--input-type=module', '-e', script], { env, encoding: 'utf8', cwd: import.meta.dirname });
    assert.deepEqual(JSON.parse(out), [null, node22]);
  } finally {
    rmSync(empty, { recursive: true, force: true });
  }
});

test("check: the kernel fib and the startup program on every build print node's output, the profiled ones trained", { skip: haveNode22 ? false : 'needs node 22.23.5 (npm run node22 -w apps/js) and cc on Linux' }, async () => {
  const work = mkdtempSync(join(tmpdir(), 'ctk-bench-js-'));
  try {
    const o = parseArgs(['check', '--workloads', 'fib', '--work', work, '--builds', Object.keys(JS_BUILDS).join(',')]);
    const r = await runAll(o, await buildJs(o.work, o.workloads, o.builds, true, { jobs: 2 }));
    assert.deepEqual(r.cells.filter(c => !c.ok).map(c => `${c.workload} ${c.build}: ${c.error ?? c.checksum}`), []);
    assert.equal(r.cells.length, 2 * Object.keys(JS_BUILDS).length);
    // the profiled builds: compiled with the profile of fib at its train n, which a training run wrote
    assert.deepEqual(r.cells.filter(c => c.workload === 'js/fib' && JS_BUILDS[c.build]!.profiled).map(c => c.detail?.['train_n']), [4, 4, 4]);
    const p = readProfile(readFileSync(profileFile(work, 'fib', trainSize(jsWorkload('fib'))!), 'utf8'));
    assert.equal(Object.values(p.functions).find((_, i) => Object.keys(p.functions)[i]!.startsWith('fib#'))!.invocations, 207360);
    assert.ok(r.cells.every(c => c.checksum === c.expected && c.expected !== null));
    assert.ok(r.cells.filter(c => JS_BUILDS[c.build]!.runner !== 'native').every(c => Array.isArray(c.detail?.['run_ns'])), 'every runner but the native one times itself');
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
});
