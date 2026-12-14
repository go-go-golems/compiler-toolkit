// Run on a Gate timing slot. Profile actual occurrences independently of the uninstrumented timings.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { compile as compileC } from '@go-go-golems/ctk-c';
import { fileResolver } from '@go-go-golems/ctk-c/resolve';
import { compile as compileWasm } from '@go-go-golems/ctk-wasm';
import { describeMidStrategy, midStrategy, optimizeMid } from '@go-go-golems/ctk-mid';
import { compileToSo } from '@go-go-golems/ctk-run/native';
import { DATA_BASE } from '../../../../../../apps/c/src/lower/layout.ts';
import { benchDir } from '../../../../../../apps/wasm/bench/build.ts';
import { buildKernels, runHost, soPath } from '../../../../../../tools/bench/kernels.ts';
import { median, summarize } from '../../../../../../tools/bench/stats.ts';

const [, , commit, work] = process.argv;
const kernels = ['binary_trees', 'sha256']; // pointer-rich recursion and a load-heavy loop
const clients = ['c', 'wasm'];
const candidates = ['standard', 'function/promote', 'function/initial-gvn'];
const rounds = 3, calls = 9; // same number of samples per round as tools/bench/README.md
const tools = buildKernels(work, ['clang'], kernels, () => {});

function input(k, client) {
  if (client === 'wasm') {
    const file = join(work, 'base', k + '.wasm');
    return { program: compileWasm(readFileSync(file), undefined, { importsThrow: false }), facts: {} };
  }
  const file = join(benchDir, 'src', k + '.c');
  const { program } = compileC(readFileSync(file, 'utf8'), file, { resolve: fileResolver([]), optimize: false });
  return { program, facts: { memoryUB: true, lowestObject: DATA_BASE,
    wholeProgram: { addressedInData: program.addressedInData, tableFunctions: program.tableFunctions } } };
}

// A user can reuse this collection loop with a prepared module from a different frontend.
function profile(program, facts, choice) {
  const ir = program.ir.clone();
  const visits = Object.fromEntries(describeMidStrategy(choice).map(({ slot, name }) =>
    [slot, { name, executed: 0, changed: 0, noChange: 0, skipped: {}, changedFunctions: [] }]));
  optimizeMid(ir, facts, choice, e => {
    const row = visits[e.slot];
    if (e.status !== 'executed') {
      row.skipped[e.status] = (row.skipped[e.status] ?? 0) + 1;
      return;
    }
    row.executed++;
    if (e.changed) {
      row.changed++;
      row.changedFunctions.push(e.fn ?? '<module>');
    } else row.noChange++;
  });
  return { ir, visits };
}

for (const k of kernels) {
  const expected = runHost(work, soPath(work, 'clang', k), k, 1, 0).checksum;
  for (const client of clients) {
    const { program, facts } = input(k, client);
    const choices = candidates.map(slot => slot === 'standard' ? 'standard' : midStrategy('omit ' + slot).disable(slot));
    const samples = choices.map(() => []);
    // Cloning, frontend time, observation, selection and linking are excluded from this measurement.
    for (const choice of choices) optimizeMid(program.ir.clone(), facts, choice);
    for (let round = 0; round < rounds; round++) {
      const batch = choices.map(() => []);
      for (let call = 0; call < calls; call++) for (let j = 0; j < choices.length; j++) {
        const index = (j + round + call) % choices.length;
        const ir = program.ir.clone();
        const start = performance.now();
        optimizeMid(ir, facts, choices[index]);
        batch[index].push(performance.now() - start);
      }
      for (let i = 0; i < choices.length; i++) samples[i].push(median(batch[i]));
    }
    for (let i = 0; i < choices.length; i++) {
      const { ir, visits } = profile(program, facts, choices[i]);
      const outputValues = ir.size;
      const so = join(work, k + '-' + client + '-' + i + '.so');
      compileToSo({ module: program.module, ir }, so, join(work, 'runtime'),
        { cExports: true, initSymbol: 'bench_init', name: k, verify: true });
      const text = execFileSync('size', ['-A', so], { encoding: 'utf8' }).match(/^\.text\s+(\d+)/m);
      assert.ok(text);
      const native = runHost(work, so, k, 1, 0); // a correctness check, no runtime speed claim
      assert.equal(native.checksum, expected);
      console.log(JSON.stringify({ commit, tools, k, client, choice: candidates[i], visits,
        inputValues: program.ir.size, outputValues, optimizerMs: summarize(samples[i]), rounds: samples[i],
        textBytes: Number(text[1]), checksum: native.checksum }));
    }
  }
}
