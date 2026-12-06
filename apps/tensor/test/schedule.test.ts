// Scheduling: the kernels IR each pass makes, the plans the rules choose, and the plans the passes refuse.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { compile } from '../src/index.ts';
import { parse } from '../src/parser.ts';
import { fusionEligible } from '../src/fusion.ts';
import { scheduleText, tilePass, unfused, variantViolation, selectionViolation, warpPass, type Variant } from '../src/schedule.ts';
import { chooseFusion, chooseLoops, schedule, selection } from '../src/strategy.ts';

const corpus = (p: string) => readFileSync(new URL(`../corpus/${p}.tix`, import.meta.url), 'utf8');
const kernels = (text: string) => text.split('\n').filter(l => / = (pointwise|rows|contraction) /.test(l)).map(l => l.trim().split(' ').slice(2, 4).join(' '));

test('attention: fusion groups the row statements, the rule tiles both contractions', () => {
  const f = parse(corpus('attention')).fn('attention');
  const s = schedule(f);
  assert.deepEqual(kernels(String(s.unfused)), ['pointwise [score]', 'pointwise [shift]', 'pointwise [e]', 'pointwise [z]', 'pointwise [weight]', 'pointwise [out]']);
  assert.deepEqual(kernels(String(s.fused)), ['pointwise [score]', 'rows [shift,', 'pointwise [out]']);
  assert.deepEqual(kernels(String(s.tiled)), ['contraction [score]', 'rows [shift,', 'contraction [out]']);
  const text = scheduleText(s.tiled.fn('attention'));
  assert.match(text, /^k0: contraction \[score\] reads q, k, stores score$/m);
  assert.match(text, /launch: variant 1 if blocks >= 16 per SM; variant 2 if blocks >= 2 per SM and terms >= 256;/);
  assert.match(text, /gate: fused if the longest row >= 96 or the grid <= 1024 blocks/);
  // each stage is its own module: the earlier ones are unchanged
  assert.equal(s.unfused.fn('attention').values('pointwise').length, 6);
  // the outs of the old kernels passed their uses on: the function returns the fused kernel's out
  const ret = s.fused.fn('attention').values('ret')[0];
  assert.equal(ret.arg(0).arg(0).kind, 'pointwise');
});

test('the fusion rule refuses block mode for a tileable contraction (mlp keeps h with its epilogue g)', () => {
  const f = parse(corpus('mlp')).fn('mlp');
  const choice = chooseFusion(f);
  assert.deepEqual(choice.groups.map(g => g.statements), [['h', 'g'], ['y']]);
  assert.ok(fusionEligible(f, choice).ok);
  const bad = { groups: [{ statements: ['g', 'h'], depth: 2, reasons: [] }, { statements: ['y'], depth: 2, reasons: [] }], refusals: [] };
  assert.equal(fusionEligible(f, bad).ok, false);
  assert.throws(() => schedule(f, { fusion: bad }), /fusion plan: /);
});

test('the tile pass refuses a nest that reorders the accumulation, and a launch rule that is not total', () => {
  const f = parse(corpus('matmul')).fn('matmul');
  const mod = schedule(f, { loops: 'none' }).fused;
  const plan = chooseLoops(mod, f);
  assert.equal(plan.kernels.length, 1);
  const [v0, v1] = plan.kernels[0].variants;
  assert.equal(variantViolation(v1), undefined);
  // r bound to threads: a reassociation
  const parallelR: Variant = { ...v0, loops: v0.loops.map(l => (l.dim === 'r' ? { ...l, bind: 'thread' } : l)) };
  assert.match(variantViolation(parallelR)!, /reduction loop r.0 is bound to thread/);
  // r.1 outside r.0: the terms of an output would be added out of order
  const swapped: Variant = { ...v1, loops: v1.loops.map(l => (l.id === 'r.0' ? { ...l, id: 'r.1', level: 1, factor: 8, bind: 'unroll' } : l.id === 'r.1' ? { ...l, id: 'r.0', level: 0, factor: null, bind: 'serial' } : l)) };
  assert.ok(variantViolation(swapped));
  assert.match(selectionViolation('k0', plan.kernels[0].variants, selection.slice(0, 3))!, /uncovered launch/);
  const bad = { kernels: [{ ...plan.kernels[0], variants: [v0, parallelR] , select: [{ variant: 1, minBlocks: 1 }, { variant: 0, minBlocks: 0 }] }] };
  assert.throws(() => mod.clone().apply(tilePass(f, bad)), /tile: k0 variant 1: reduction loop/);
});

test('warp lanes only for one-statement kernels with an outermost split reduction', () => {
  const src = 'fn f(x:f32[N,K]):f32[N] { y[i] = sum(k) x[i,k]; return y; }';
  const plain = compile(src).get('fn');
  assert.throws(() => unfused(plain).apply(warpPass(plain, ['k0'])), /warp: y has no outermost split reduction/);
  const g = compile(src, { passes: ['split-k:4'], plan: { split: true } });
  assert.match(g.get('cuda').source, /const I lane = static_cast<I>\(threadIdx.x % 32\);/);
  assert.equal(g.get('scheduled').warped.fn('f').values('pointwise')[0].attrs.warp, true);
});

test('the stage graph recomputes only what an option change reaches', () => {
  const g = compile(corpus('softmax'));
  const fused = g.get('cuda').source;
  assert.equal(g.runs('parsed'), 1);
  g.set('options', { plan: { fusion: 'unfused', loops: 'none', warps: 'none' } });
  const stage2 = g.get('cuda').source;
  assert.notEqual(stage2, fused);
  assert.equal(g.runs('parsed'), 1);
  assert.equal(g.runs('scheduled'), 2);
});

test('the tix command prints stages, checks passes and writes the unit', () => {
  const bin = new URL('../bin/tix.ts', import.meta.url).pathname;
  const file = new URL('../corpus/layernorm.tix', import.meta.url).pathname;
  const r = spawnSync(process.execPath, ['--conditions=ctk-source', bin, file, '--pass', 'inline', '--pass', 'split-sum', '--print', 'optimized,passes,fused,manifest', '--check'], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /;; ---- optimized \(inline, split-sum\) ----/);
  assert.match(r.stdout, /;; ---- fused \(layernorm\) ----/);
  assert.match(r.stdout, /;; ---- pass split-sum ----\nlayernorm  \d+ -> \d+ values\n  split-sum: split-sum: create \d+, replace 2/);
  assert.match(r.stderr, /inline \(exact\): agrees on \d+ cases/);
  assert.match(r.stderr, /split-sum \(tolerance\): agrees on \d+ cases/);
  const cuda = spawnSync(process.execPath, ['--conditions=ctk-source', bin, file], { encoding: 'utf8' });
  assert.match(cuda.stdout, /__global__ void/);
  const dir = mkdtempSync(join(tmpdir(), 'tix-'));
  writeFileSync(join(dir, 'bad.tix'), 'fn f(x:f32[N]):f32[N]{\n y[i]=x[j]; return y;}');
  const bad = spawnSync(process.execPath, ['--conditions=ctk-source', bin, join(dir, 'bad.tix')], { encoding: 'utf8' });
  rmSync(dir, { recursive: true });
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /bad\.tix:2:\d+: Unknown index\n {4} y\[i\]=x\[j\]; return y;}\n {4}\s*\^/);
  const run = spawnSync(process.execPath, ['--conditions=ctk-source', bin, '-', '--eval', 'x=[1, 2]'], { input: 'fn f(x:f32[N]):f32[N]{ y[i]=x[i]*3; return y;}', encoding: 'utf8' });
  assert.equal(run.stdout, 'y: f32[2] = [3, 6]\n');
});
