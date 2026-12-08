// The port against the workbench: for every corpus program, every function of the schedule-features fixture and
// every configuration of CTK-004 script 01 (passes x schedule plans), the CUDA unit is the workbench's byte for byte
// (sha256 and length), its kernel manifest is equal, and the module after the passes is equal (canonical JSON).
// test/fixtures/reference.json is made by script 02 from the workbench's output (2.9 MB of CUDA, not committed).
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { compile } from '../src/index.ts';
import { moduleModel } from '../src/ir.ts';
import { canonical, CONFIGS } from './reference.ts';

const fixture = JSON.parse(readFileSync(new URL('./fixtures/reference.json', import.meta.url), 'utf8'));
const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const corpus = (program: string) => readFileSync(new URL(`../corpus/${program}.tix`, import.meta.url), 'utf8');

for (const [program, configs] of Object.entries<any>(fixture))
  test(`${program}: CUDA, manifests and modules equal the workbench's in ${Object.keys(configs).length} configurations`, () => {
    const source = corpus(program);
    let units = 0;
    for (const [config, expected] of Object.entries<any>(configs)) {
      const { passes, plan } = CONFIGS[config];
      for (const [fn, unit] of Object.entries<any>(expected.fns)) {
        const g = compile(source, { passes, fn, plan });
        const cuda = g.get('cuda');
        const where = `${program}/${fn} ${config}`;
        assert.equal(sha(canonical(moduleModel(g.get('optimized')))), expected.module, `${where}: module`);
        assert.equal(canonical(cuda.kernels), canonical(unit.kernels), `${where}: manifest`);
        assert.equal(cuda.source.length, unit.bytes, `${where}: length`);
        assert.equal(sha(cuda.source), unit.sha256, `${where}: CUDA source`);
        units++;
      }
    }
    assert.ok(units >= 10);
  });
