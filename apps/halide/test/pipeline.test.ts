import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compile, execute } from '@go-go-golems/ctk-halide/browser';
import { withAssembly } from '@go-go-golems/ctk-halide';
import type { Pipeline, Schedule } from '../src/index.ts';
import { oracle, sample } from './fixtures.ts';

test('each subset of stored stages and each strip tail agrees with independent Halide programs', () => {
  assert.equal(oracle.halide, '21.0.0');
  for (const image of oracle.images) {
    const g = compile(image, {kind:'inline'}, image.pipeline);
    const input = Uint8Array.from(image.input);
    const check = (s: Schedule) => {
      const plan = g.set('schedule', s).get('plan');
      assert.deepEqual([...execute(plan,input).output],image.output,image.name+' '+JSON.stringify(s));
    };
    check({kind:'inline'});
    const names = image.pipeline.stages.map(s => s.name).filter(n => n !== image.pipeline.output);
    for (let mask=0; mask<2**names.length; mask++) {
      const inline = names.filter((_,i) => mask & (1 << i));
      check({kind:'rolling', inline});
      check({kind:'root', inline});
      for (let rows=1; rows<=image.height+1; rows++) check({kind:'strip', rows, inline});
    }
    assert.equal(g.runs('domain'),1);
  }
});

test('demand propagation includes distant consumers and packs negative origins before addressing', () => {
  const f = sample('asymmetric');
  const {slots,bounds} = compile(f,{kind:'rolling'},f.pipeline).get('plan');
  assert.deepEqual(bounds.regions.get('P'),{x0:-1,y0:-2,x1:f.width+1,y1:f.height+2});
  assert.deepEqual(bounds.input,{x0:-1,y0:-2,x1:f.width+2,y1:f.height+2});
  assert.equal(slots.get('P')!.rows,5);
  assert.equal(slots.get('P')!.stage.buffer,Int32Array);
});

test('sharing P computes one copy per required coordinate and saves signed scratch by inlining D', () => {
  const f = sample('directional');
  const g = compile(f, {kind:'rolling'}, f.pipeline);
  const input = Uint8Array.from(f.input);
  const full = execute(g.get('plan'),input);
  const mixed = execute(g.set('schedule',{kind:'rolling',inline:['B','D']}).get('plan'),input);
  const expanded = execute(g.set('schedule',{kind:'inline'}).get('plan'),input);
  assert.equal(full.scratchBytes,f.width*(3*2 + 2 + 4));
  assert.equal(mixed.scratchBytes,f.width*3*2);
  assert.equal(expanded.scratchBytes,0);
  assert.equal(mixed.evaluations.get('P'),f.width*(f.height+2));
  assert.equal(expanded.evaluations.get('P'),f.width*f.height*(3+2));
  assert.deepEqual([...mixed.evaluations],[...full.evaluations]);
});

test('a single translated read can skip scratch entirely and unreachable definitions cost no storage', () => {
  const t = (from: string, dx: number, dy: number) => ({from, dx, dy, factor:1});
  const p = compile({width:2,height:2},{kind:'rolling'},{
    stages:[{name:'pass',taps:[t('input',-3,4)]},{name:'extra',taps:[t('input',9,9)]}],
    output:'pass',
  }).get('plan');
  assert.deepEqual(p.bounds.input,{x0:-3,y0:4,x1:-1,y1:6});
  const result = execute(p,Uint8Array.of(1,2,3,4));
  assert.deepEqual([...result.output],[1,2,3,4]);
  assert.equal(result.producerEvaluations,0);
  assert.equal(p.scratchBytes,0);
});

test('name resolution, schedules, translations and native address space are checked', () => {
  const f = sample('directional');
  const stage = (name: string, from: string, dx=0) => ({name, taps: [{from,dx,dy:0,factor:1}]});
  const build = (...stages: Pipeline['stages']) => compile(f,{kind:'root'},{stages,output:'Q'}).get('plan');
  assert.throws(() => build(stage('Q','R'),stage('R','Q')), /cycle at Q/);
  assert.throws(() => build(stage('Q','R')), /unknown image R/);
  assert.throws(() => build(stage('Q','input'),stage('Q','input')), /duplicate image name Q/);
  assert.throws(() => build(stage('Q','input',0.5)), /integer offsets/);
  assert.throws(() => build(stage('Q','input',Number.MAX_SAFE_INTEGER)), /inexact image offset/);
  assert.throws(() => compile(f,{kind:'root',inline:['F']},f.pipeline).get('plan'), /intermediate/);
  assert.throws(() => compile({width:2**31,height:1}).get('mid'), /32-bit memory/);
});

test('Mid is cached by plan and rebuilt after shape and schedule edits', () => {
  const f = sample('directional');
  const g = compile(f,{kind:'rolling'},f.pipeline);
  const small = g.get('mid');
  assert.equal(g.get('mid'),small);
  const big = g.set('shape',{width:f.width,height:f.height*2}).get('mid');
  assert.notEqual(small,big);
  assert.equal(g.runs('algorithm'),1);
  g.set('schedule',{kind:'root'}).get('mid');
  assert.equal(g.runs('mid'),3);
  assert.equal(g.runs('domain'),2);
  assert.equal(g.get('plan').groups.length,1);
});

test('direct execution follows schedule and kernel edits while both assembly targets stay cold', () => {
  const f = sample('directional');
  const bytes = Uint8Array.from(f.input);
  const graph = withAssembly(compile(f, { kind: 'inline' }, f.pipeline));
  const stages = graph.stages();
  assert.deepEqual(stages.filter(s => s.label !== undefined).map(s => s.name), ['plan', 'direct', 'mid', 'x64', 'a64']);
  assert.ok(stages.every(s => s.help().summary && s.runs === 0));
  const inline = graph.get('direct');
  assert.equal(inline, graph.get('direct'));
  const first = inline(bytes);
  assert.deepEqual([...first.output], f.output);
  assert.deepEqual([...inline(new Uint8Array(bytes.length)).output], f.output.map(() => 0));
  assert.deepEqual([...first.output], f.output);
  const next: Schedule = { kind: 'rolling' };
  const rolling = graph.set('schedule', next).get('direct');
  const actual = rolling(bytes);
  assert.deepEqual(actual, compile(f, next, f.pipeline).get('direct')(bytes));
  assert.deepEqual([...actual.output], f.output);
  assert.ok(actual.producerEvaluations < first.producerEvaluations);
  assert.equal(graph.runs('domain'), 1);
  assert.equal(graph.runs('direct'), 2);
  const changed = sample('asymmetric');
  const direct = graph.set('kernel', changed.pipeline).set('shape', changed).get('direct');
  const input = Uint8Array.from(changed.input);
  assert.deepEqual([...direct(input).output], changed.output);
  assert.deepEqual(direct(input), compile(changed, next, changed.pipeline).get('direct')(input));
  assert.equal(graph.runs('algorithm'), 2);
  assert.equal(graph.runs('domain'), 2);
  for (const name of ['mid', 'x64', 'a64'] as const) assert.equal(graph.runs(name), 0);
});

test('each native target consumes a private copy of one cached Mid program', () => {
  const f = sample('impulse');
  const graph = withAssembly(compile(f, { kind: 'root' }, f.pipeline));
  const program = graph.get('mid');
  const source = String(program.ir);
  assert.ok(graph.get('x64').length > 0);
  assert.equal(graph.runs('a64'), 0);
  assert.equal(String(program.ir), source);
  assert.ok(graph.get('a64').length > 0);
  assert.equal(graph.get('mid'), program);
  assert.equal(graph.runs('mid'), 1);
  assert.equal(String(program.ir), source);
  graph.set('schedule', { kind: 'rolling' }).get('a64');
  assert.equal(graph.runs('mid'), 2);
  assert.equal(graph.runs('a64'), 2);
  assert.equal(graph.runs('x64'), 1);
  assert.equal(graph.runs('direct'), 0);
});
