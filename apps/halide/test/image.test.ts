import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { compile, execute } from '../src/index.ts';
import type { Schedule, Shape } from '../src/index.ts';

interface Fixture extends Shape { input: number[]; output: number[] }
const oracle: {halide: string; images: Fixture[]} =
  JSON.parse(readFileSync(new URL('reference.json', import.meta.url),'utf8'));

// A direct two-dimensional sum has no horizontal intermediate or strip indexing.
function reference(input: Uint8Array, width: number, height: number) {
  const values: number[] = [];
  for (let y=0; y<height; y++) for (let x=0; x<width; x++) {
    let sum = 0;
    for (let j=0; j<3; j++) for (let i=0; i<3; i++) sum += input[(y+j)*(width+2)+x+i];
    values.push(sum);
  }
  return values;
}

test('all schedules match Halide and direct sums, including the maximum and a corner impulse', () => {
  assert.equal(oracle.halide, '21.0.0');
  for (const {width,height,input,output} of oracle.images) {
    const data = Uint8Array.from(input);
    assert.deepEqual(reference(data,width,height),output);
    const g = compile({width,height});
    const schedules: Schedule[] = [{kind:'inline'}, {kind:'root'}];
    for (let rows=1; rows<=height+1; rows++) schedules.push({kind:'strip',rows});
    for (const s of schedules) {
      g.set('schedule',s);
      const result = execute(g.get('plan'),data);
      assert.deepEqual([...result.output],output);
      const inline = s.kind==='inline';
      const rows = s.kind==='strip' ? s.rows : height;
      const strips = Math.ceil(height/rows);
      assert.equal(result.producerEvaluations, width*(inline ? 3*height : height+2*strips));
      assert.equal(result.peakScratchElements, inline ? 0 : width*(Math.min(rows,height)+2));
    }
  }
});

test('the short tail uses local scratch, global input and no extra output row', () => {
  const plan = compile({width:4,height:3}, {kind:'strip',rows:2}).get('plan');
  assert.deepEqual(plan.bounds.input, {x0:0,y0:0,x1:6,y1:5});
  const strips = [...plan.strips()];
  assert.equal(strips.length,2);
  assert.deepEqual(strips[1], {
    produce: {x0:0,y0:2,x1:4,y1:5}, consume: {x0:0,y0:2,x1:4,y1:3},
  });
});

test('replanning retains the checked domain and each invocation owns its pixels', () => {
  const g = compile({width:1,height:1});
  const a = g.get('plan');
  g.set('schedule',{kind:'root'});
  const b = g.get('plan');
  assert.equal(a.bounds,b.bounds);
  assert.equal(g.runs('plan'),2);
  assert.equal(g.runs('domain'),1);
  const first = execute(b,new Uint8Array(9).fill(255));
  assert.deepEqual([...execute(b,new Uint8Array(9)).output],[0]);
  assert.deepEqual([...first.output],[2295]);
});

test('input sizes and loop bounds are checked before execution', () => {
  assert.throws(() => compile({width:0,height:1}).get('plan'), /dimensions/);
  assert.throws(() => compile({width:1,height:1},{kind:'strip',rows:0}).get('plan'), /strip height/);
  assert.throws(() => execute(compile({width:1,height:1}).get('plan'),new Uint8Array(8)), /input pixels/);
});
