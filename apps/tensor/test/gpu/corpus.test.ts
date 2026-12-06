// On the GPU (CUDA_REMOTE_HOST, e.g. manuel@bling.local; `npm run test:gpu`): every corpus program and every
// function of the schedule-features fixture, in every configuration of the reference (passes x schedule plans), is
// compiled with nvcc and run on the sample cases in every mode of its launch rules (each contraction variant forced,
// each gate side), and its results equal the f32 meaning of the optimized function bit for bit (NaN as a class).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { compile } from '../../src/index.ts';
import { checkCuda, describeGpu, runCuda } from '../../src/remote.ts';
import { evaluate } from '../../src/evaluate.ts';
import { CONFIGS } from '../reference.ts';

const host = process.env.CUDA_REMOTE_HOST;
const skip = host ? false : 'CUDA_REMOTE_HOST is not set';
const fixture = JSON.parse(readFileSync(new URL('../fixtures/reference.json', import.meta.url), 'utf8'));
const corpus = (p: string) => readFileSync(new URL(`../../corpus/${p}.tix`, import.meta.url), 'utf8');

test('the GPU machine', { skip }, async () => {
  const d = await describeGpu();
  assert.ok(d.gpus.length > 0);
  console.log(JSON.stringify(d));
});

for (const program of Object.keys(fixture))
  test(`GPU: ${program} in every configuration and mode equals the f32 meaning`, { skip }, async () => {
    const source = corpus(program);
    const seen = new Set<string>();
    const jobs: Promise<string>[] = [];
    for (const [config, expected] of Object.entries<any>(fixture[program]))
      for (const fn of Object.keys(expected.fns)) {
        const { passes, plan } = CONFIGS[config];
        const g = compile(source, { passes, fn, plan });
        const unit = g.get('cuda');
        // configurations that give one function the same unit and the same meaning are run once
        const key = JSON.stringify([fn, passes, unit.source]);
        if (seen.has(key)) continue;
        seen.add(key);
        jobs.push(
          checkCuda(g.get('fn'), unit).then(r => {
            assert.ok(r.ok, `${program}/${fn} ${config}: ${r.reason}`);
            return `${fn} ${config}: ${r.compared} (cases x modes ${r.modes.length})`;
          }),
        );
      }
    const done = await Promise.all(jobs);
    console.log(`${program}: ${done.length} units\n  ${done.join('\n  ')}`);
  });

test('GPU: the check is not vacuous (a mutant unit is caught) and a partial final block keeps split rounding', { skip }, async () => {
  const g = compile('fn f(x:f32[N,K]):f32[N] { y[i] = sum(k) x[i,k]; return y; }', {
    passes: ['split-sum'],
    plan: { fusion: 'unfused', loops: 'none', warps: 'none' },
  });
  const f = g.get('fn');
  const inputs = { x: { shape: [1, 7], data: Float32Array.of(1, 0, 0, 0, 2 ** -24, 2 ** -24, 2 ** -24) } };
  const reference = evaluate(f, inputs);
  assert.equal(reference.data[0], 1 + 2 ** -22);
  const [result] = await runCuda(g.get('cuda'), f, [inputs]);
  assert.deepEqual(new Uint32Array(result.data.buffer), new Uint32Array(Float32Array.from(reference.data).buffer));
  const unit = g.get('cuda');
  const mutant = unit.source.replace(' + ((d1) % 4 != 0)', '');
  assert.notEqual(mutant, unit.source);
  const r = await checkCuda(f, { ...unit, source: mutant });
  assert.equal(r.ok, false);
  assert.match(r.reason!, /At \[.*\], expected/);
});
