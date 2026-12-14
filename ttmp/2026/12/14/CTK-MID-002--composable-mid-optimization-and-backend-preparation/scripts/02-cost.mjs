// Gate timing slot only. See tools/bench/README.md for rounds, warmup and native call counts.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { compile } from '@go-go-golems/ctk-c';
import { fileResolver } from '@go-go-golems/ctk-c/resolve';
import { midOptimizer, midStrategy, optimizeMid } from '@go-go-golems/ctk-mid';
import { compileToSo } from '@go-go-golems/ctk-run/native';
import { DATA_BASE } from '../../../../../../apps/c/src/lower/layout.ts';
import { benchDir } from '../../../../../../apps/wasm/bench/build.ts';
import { buildKernels, runHost, soPath } from '../../../../../../tools/bench/kernels.ts';

const [, , commit, work, measurement] = process.argv;
// Repeat the optimization-only measurement after the first trial exposed noisy single-call samples.
const onlyOptimizer = measurement === '--optimizer-only';
const kernels = ['chacha20', 'binary_trees', 'sha256']; // inline helpers, recursion, load-heavy loop
const variants = {
  initial: 'standard',
  late: midStrategy('late').disable('function/after-licm/gvn'),
  early: midStrategy('early').disable('module/inline'),
};
const rounds = 3, calls = 9, warmup = 1; // defaults of the repository benchmark protocol
const now = () => performance.now();
const samples = [];
const tools = onlyOptimizer ? { node: process.versions.node } : buildKernels(work, ['clang'], kernels, () => {});
for (const k of kernels) {
  const file = join(benchDir, 'src', k + '.c');
  const source = readFileSync(file, 'utf8');
  const start = now();
  const { program: p } = compile(source, file, { resolve: fileResolver([]), optimize: false });
  const lowerMs = now() - start;
  const facts = { memoryUB: true, lowestObject: DATA_BASE,
    wholeProgram: { addressedInData: p.addressedInData, tableFunctions: p.tableFunctions } };
  const native = new Map();
  // Compare fresh and retained regions at equal observation cost. Include one non-instrumented batch case.
  function run(mode, round, call) {
    let copies = 0, copyMs = 0, retainedValues = 0;
    const copy = m => {
      if (m !== p.ir) retainedValues = m.size;
      const t = now(), clone = m.clone();
      copies++;
      copyMs += now() - t;
      return clone;
    };
    const replay = midOptimizer(p.ir, facts, copy);
    for (const [edit, strategy] of Object.entries(variants)) {
      copies = copyMs = 0;
      let module, reused = 0, executed = 0;
      const at = now();
      if (mode !== 'replay') {
        module = copy(p.ir);
        const events = [];
        optimizeMid(module, facts, strategy, mode === 'batch' ? undefined : e => events.push(e));
        executed = events.filter(e => e.status === 'executed').length;
      } else {
        const result = replay.run(strategy);
        module = result.module;
        reused = result.reused;
        executed = result.steps.slice(reused).flatMap(s => s.evidence).filter(e => e.status === 'executed').length;
      }
      const totalMs = now() - at;
      if (round >= 0) samples.push({ k, mode, edit, round, call, copies, copyMs, totalMs, reused,
        executed: mode === 'batch' ? undefined : executed, retainedValues });
      if (!onlyOptimizer && round === 0 && mode === 'replay') native.set(edit, module);
    }
  }
  const modes = ['batch', 'fresh', 'replay'];
  for (const mode of modes) run(mode, -1); // warm the same schedule
  for (let i = 0; i < rounds; ++i) {
    // Rotate the order so each strategy runs first, second and last.
    for (let c = 0; c < (onlyOptimizer ? calls : 1); ++c) {
      for (let j = 0; j < modes.length; ++j) run(modes[(i + c + j) % modes.length], i, c);
    }
  }
  // Heap released by clear is a noisy estimate. Keep the result alive to exclude its private output module.
  const owner = midOptimizer(p.ir, facts);
  const result = owner.run();
  gc();
  const bytes = process.memoryUsage().heapUsed;
  owner.clear();
  gc();
  const releasedBytes = bytes - process.memoryUsage().heapUsed;
  console.log(JSON.stringify({ commit, tools, k, lowerMs, inputValues: p.ir.size, outputValues: result.module.size, releasedBytes }));
  if (onlyOptimizer) continue;
  const expected = runHost(work, soPath(work, 'clang', k), k, 1, 0).checksum;
  for (const [edit, ir] of native) {
    const so = join(work, k + '-' + edit + '.so');
    const start = now();
    const c = compileToSo({ module: p.module, ir }, so, join(work, 'runtime'),
      { cExports: true, initSymbol: 'bench_init', name: k + '-' + edit });
    const nativeBuildMs = now() - start;
    for (let round = 0; round < rounds; ++round) {
      const r = runHost(work, so, k, calls, warmup);
      assert.equal(r.checksum, expected);
      console.log(JSON.stringify({ k, edit, round, nativeBuildMs, asmBytes: Buffer.byteLength(c.asm),
        nativeNs: r.median_ns, checksum: r.checksum }));
    }
  }
}
for (const sample of samples) console.log(JSON.stringify(sample));
