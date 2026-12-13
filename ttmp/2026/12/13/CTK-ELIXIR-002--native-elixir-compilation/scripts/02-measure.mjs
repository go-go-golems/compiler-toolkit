// Run via the ticket's bench/timed override. No startup or parsing in the timer.
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { compileMid } from '@go-go-golems/ctk-backend';
import { wasmBinary } from '@go-go-golems/ctk-backend/wasm';
import { lower } from '@go-go-golems/ctk-elixir/mid';
import { nativeSession } from '@go-go-golems/ctk-elixir/native';
import { decode, encode } from '@go-go-golems/ctk-elixir';

const commit = process.argv[2];
const read = name => JSON.parse(readFileSync('apps/elixir/examples/' + name + '.json', 'utf8'));
const log = data => console.log(JSON.stringify({ commit, ...data }));
const { samples } = read('reference');
const numbers = samples.flatMap(s => [...s.args, ...(s.value ? [s.value] : [])]);
let immediate = 0, total = 0;
for (const [tag, x] of numbers) {
  if (tag === 'integer') {
    total++;
    if (BigInt.asIntN(30, BigInt(x)) === BigInt(x)) immediate++;
  } else if (tag === 'tuple' || tag === 'list') numbers.push(...x);
}
log({ boundaryIntegers: total, immediate });
for (const fixture of ['demo', 'allocation']) {
  const machines = [];
  try {
    for (const specialize of [false, true]) {
      const compiled = lower(read(fixture), { specialize, stress: fixture === 'demo' });
      const { program, roots, eliminated } = compiled;
      const { asm, stats } = compileMid(program.module, program.ir.clone(), { target: 'x64' });
      const machine = nativeSession(compiled);
      machines.push(machine);
      const calls = program.ir.fns.flatMap(f => f.values().filter(v => ['call', 'tail.call'].includes(v.kind)));
      const record = { fixture, specialize, roots, eliminated, asmChars: asm.length,
        wasmBytes: wasmBinary(program).length, callSites: calls.length,
        spillSlots: stats.reduce((n, f) => n + f.slots, 0) };
      if (fixture === 'demo') {
        const summary = { allocations: 0, collections: 0, moves: 0, peak: 0, livePeak: 0 };
        for (const sample of samples) {
          const run = () => machine.run(sample.name, ...sample.args.map(decode));
          if ('error' in sample) assert.throws(run, { name: sample.error });
          else assert.deepEqual(encode(run()), sample.value);
          const stats = machine.statistics();
          for (const key of ['allocations', 'collections', 'moves']) summary[key] += stats[key];
          for (const key of ['peak', 'livePeak']) summary[key] = Math.max(summary[key], stats[key]);
        }
        const depths = [1, 2 ** 10, 2 ** 20];
        for (const n of depths) assert.equal(machine.run('even', BigInt(n)), n % 2 ? 'false' : 'true');
        log({ ...record, cases: samples.length, summary, depths, stackKiB: 2048 });
      } else {
        // Largest triangular number below the signed 30-bit immediate ceiling.
        const run = () => machine.run('walk', 32767n, 0n);
        assert.equal(run(), 536854528n);
        log({ ...record, iterations: 32767, stats: machine.statistics() });
      }
    }
    if (fixture === 'allocation') {
      // Balance order effects. Two complete ABBA blocks allow a repeat
      // of each order, with all samples retained for inspection.
      for (const i of [0, 1, 1, 0, 0, 1, 1, 0]) {
        const start = performance.now();
        const result = machines[i].run('walk', 32767n, 0n);
        const ms = performance.now() - start;
        assert.equal(result, 536854528n);
        log({ fixture, specialize: Boolean(i), ms });
      }
    }
  } finally {
    for (const m of machines) m.close();
  }
}
