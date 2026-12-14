import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { compile, execute } from '../src/index.ts';
import type { Kernel, Schedule, Shape } from '../src/index.ts';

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
  assert.equal(plan.groups.length,2);
  const tail = plan.groups[1];
  assert.equal(tail.start, 2);
  assert.equal(tail.count, 1);
  assert.deepEqual(tail.fills.map(f => [f.slot.stage.name, f.rows]), [['P',3], ['F',1]]);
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

const signed: {images:(Fixture & Kernel & {name:string})[]} =
  JSON.parse(readFileSync(new URL('kernels.json', import.meta.url),'utf8'));

test('custom signed filters agree with Halide across all strip tails and rolling windows', () => {
  for (const f of signed.images) {
    const {width,height,vertical} = f;
    const g = compile({width,height},{kind:'rolling'},f);
    const input = Uint8Array.from(f.input);
    const result = execute(g.get('plan'),input);
    assert.deepEqual([...result.output],f.output,f.name);
    assert.equal(result.producerEvaluations,width*(height+vertical.length-1));
    assert.equal(result.peakScratchElements,width*vertical.length);
    if (f.name==='wide') assert.ok(result.output instanceof Int32Array);
    const placements: Schedule[] = [{kind:'inline'}, {kind:'root'}];
    for (let rows=1; rows<=height+1; rows++) placements.push({kind:'strip',rows});
    for (const s of placements) {
      g.set('schedule',s);
      assert.deepEqual([...execute(g.get('plan'),input).output],f.output,f.name);
    }
    assert.equal(g.runs('algorithm'),1);
    assert.equal(g.runs('domain'),1);
  }
});

test('bound propagation accounts for each stage even if later coefficients cancel', () => {
  const image = {width:1, height:1};
  const plan = (horizontal:number[],vertical:number[]) =>
    compile(image,{kind:'rolling'},{horizontal,vertical}).get('plan');
  const max = Math.floor(0x7fffffff/255);
  assert.equal(execute(plan([max],[1]),Uint8Array.of(255)).output[0],255*max);
  assert.throws(() => plan([max+1],[0]),/32-bit/);
  assert.throws(() => plan([max],[1,-1]),/32-bit/);
  assert.throws(() => plan([],[1]),/nonempty/);
  assert.throws(() => plan([1],[0.5]),/i32/);
});

test('rolling convolution agrees with a direct two-dimensional derivative after repeated wraps', () => {
  // A full byte ramp per row, with one extra sample to shift the wrap on successive rows.
  const width=255, height=256;
  const input = Uint8Array.from({length:(width+2)*(height+2)},(_,i)=>i%256);
  const g = compile({width,height},{kind:'rolling'},{horizontal:[-1,0,1],vertical:[1,2,1]});
  const {output,producerEvaluations,peakScratchElements} = execute(g.get('plan'),input);
  const diff = (i:number) => input[i+2]-input[i];
  for (let y=0; y<height; y++) for (let x=0; x<width; x++) {
    const i=y*(width+2)+x;
    assert.equal(output[y*width+x], diff(i)+2*diff(i+width+2)+diff(i+2*(width+2)));
  }
  assert.equal(producerEvaluations,width*(height+2));
  assert.equal(peakScratchElements,3*width);
});

test('replacing a kernel updates storage and bounds while preserving shape and schedule', () => {
  const g = compile({width:1,height:1},{kind:'rolling'});
  const sum = g.get('plan');
  g.set('kernel', {horizontal:[-1,1], vertical:[1]});
  const diff = g.get('plan');
  assert.equal(diff.bounds.input.x1,2);
  assert.equal(diff.liveRows,1);
  assert.equal(execute(diff,Uint8Array.of(255,0)).output[0],-255);
  assert.equal(execute(sum,new Uint8Array(9).fill(255)).output[0],2295);
  assert.equal(g.runs('algorithm'),2);
  assert.equal(g.runs('domain'),2);
  assert.equal(g.runs('schedule'),1);
  assert.equal(g.runs('shape'),1);
});
