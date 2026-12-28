import { test } from 'node:test';
import assert from 'node:assert/strict';
import { drawing, changes } from '../src/drawing.ts';
import type { DrawingSite } from '../src/drawing.ts';

// Same catalog contract as F12, small enough to see each effect and count
// sample generation. The callbacks never mutate their coordinate arguments.
const source = `(function(root) {
  'use strict';
  const ln = (x,y,u,v) => [[x,y],[u,v]];
  const HEADS = {
    line(p,e,t) {
      const y = e * 13, D = c => c.map(([a,b]) => [a,b+y]);
      p.l(D(ln(247,34,247,86)),1.2);
      if (e > .03) for(let i=0;i<2;i++) p.d(i,p.now,e,0);
      p.l(ln(1,2,3,4));
      p.s([[0,p.lv(t)]]);
    },
    shadow(p,e) {
      const ln = (x,y,u,v) => [[x,e],[u,v]];
      p.l(ln(1,2,3,4));
    }
  };
  root.parts = HEADS;
})(self)`;

test('drawing stages describe sites without executing author code', () => {
  const g = drawing(source);
  assert.ok(g.stages().describe().length);
  const sites = g.stages().get('sites');
  assert.equal(sites.help().summary, 'Ordered pen sites');
  assert.equal(sites.help({ fn: 'line' }).summary, 'Ordered pen sites for line');
  assert.equal(g.runs('plan'), 0);
  const list = g.get('sites');
  assert.deepEqual(JSON.parse(JSON.stringify(list)), list);
  assert.equal(g.runs('javascript'), 0);
  assert.deepEqual(list.map(s => s.reuse), ['level','none','static','none','none']);
  assert.deepEqual(list[0].geometry, ['level']);
  assert.deepEqual(list[1].control, ['iteration', 'level']);
  assert.ok(list[3].geometry.includes('delayedLevel'));
  assert.equal(list[4].id, 'HEADS/shadow/0');
  const other = drawing(source);
  const js = other.get('javascript');
  assert.deepEqual(other.get('sites'), list);
  list[0].method = 'd';
  assert.equal(g.get('javascript'), js);
  g.set('source', source.replace('b+y', 'b-y'));
  assert.equal(g.get('sites')[0].reuse, 'none');
  assert.equal(other.get('sites')[0].reuse, 'level');
  // @ts-expect-error Only proved paths can be reused.
  const invalid: DrawingSite['reuse'] = 'always';
  assert.notEqual(other.get('sites')[0].reuse, invalid);
});

test('drawing retains effects, cold branches, signed zero and shadowing', () => {
  const emitted = drawing(source).get('javascript');
  const load = (code: string) => Function('self', code + ';return self.parts')({});
  const [ref, compiled] = [source, emitted].map(load);
  let last: number[][] | undefined, level: number | undefined;
  for (const e of [0, -0, .03, .5, .5, 0]) {
    function trace(parts: typeof ref) {
      const log: unknown[][] = [];
      const pen = {now: 4, lv(x: number) { log.push(['lv',x]); return x; },
        l(...args: unknown[]) { assert.equal(this, pen); log.push(['l',...args]); },
        d(...args: unknown[]) { log.push(['d',...args]); },
        s(...args: unknown[]) { log.push(['s',...args]); }};
      parts.line(pen,e,3);
      parts.shadow(pen,e);
      return log;
    }
    const seen = trace(compiled);
    assert.deepEqual(seen, trace(ref));
    const points = seen[0][1] as number[][];
    assert.equal(points === last, Object.is(level, e));
    level = e;
    last = points;
  }
});

test('drawing distinguishes call arguments, captured levels and update scopes', () => {
  const renamed = source.replace('const y = e * 13', 'const dy = e * 2')
    .replace('b+y','b+dy').replace('p.s([[0,p.lv(t)]]);', `
      const draw = value => p.s([[0, value]]);
      draw(p.lv(t));
    `);
  const site = drawing(renamed).get('sites');
  assert.equal(site[0].reuse, 'level');
  assert.ok(site[3].geometry.includes('delayedLevel'));
  assert.deepEqual(changes(site[0]), {
    static: false,
    edit: ['palette','still','stroke','tolerance'],
    frame: ['level','now'],
    instance: ['placement','scale'],
    vertex: ['sampleIndex'],
    iteration: [],
    opaque: [],
  });
  assert.equal(renamed.slice(...site[0].span), 'p.l(D(ln(247,34,247,86)),1.2)');
});

import { affine, choose, dispatch, writeRows } from '../src/drawing-targets.ts';

test('lowering keeps order, tracks the source offset and retires resources', () => {
  const [site, guarded] = drawing(source).get('sites');
  assert.deepEqual(site.lineSample, { ends: [247,34,247,86], dy: 13 });
  const g = affine();
  assert.equal(g.runs('kernel'), 0);
  assert.match(g.get('vertex'), /rowX.x \* point.x/);
  assert.equal(g.runs('kernel'), 0);
  const out = new Float32Array(8);
  writeRows(out, 0, [1,0,2,1,0,0]);
  assert.deepEqual([...out], [1,2,0,0,0,1,0,0]);
  assert.throws(() => writeRows(out, 1, []), /two rows/);
  const id = {site: site.id, geometry: 1, revision: 1, surface: 2, paint: 3, epoch: 4};
  const us = { direct: 12, scalar: 9, paired: 7, resident: 5, upload: 15 };
  assert.equal(choose(site,id,id,us).target, 'vertex');
  for (const key of ['revision','surface','epoch','paint']) {
    const old = {...id, [key]: 42};
    assert.equal(choose(site,id,old,us).target, 'paired');
    assert.equal(choose(site,id,old,us,'fixed').commands[0], 'upload');
  }
  assert.equal(choose(site,id,id,{direct: 5, resident: 5}).target, 'direct');
  assert.equal(choose(guarded,id,id,us,'fixed').target, 'direct');
});

test('generated mixed draws wait for uploads and execute in paint order', async () => {
  const [site] = drawing(source).get('sites');
  const id = {site: site.id, geometry: 4, revision: 1,
    surface: 2, paint: 3, epoch: 4};
  const costs = {direct: 7, upload: 4, resident: 2};
  const plan = choose(site, id, {...id, geometry: 3}, costs);
  const trace: string[] = [];
  const rows = {put(offset: number, bytes: Uint8Array) {
    assert.equal(offset, 0);
    assert.deepEqual([...new Float32Array(bytes.buffer as ArrayBuffer)],
      [1,2,0,0,0,1,800,0]);
    trace.push('put');
  }};
  const batch = {instances(...args: unknown[]) {
    assert.deepEqual(args, [10,20,6,rows,1]);
    trace.push('draw');
    return {async run() { await Promise.resolve(); trace.push('done'); }};
  }};
  const run = Function('matrix','batch','rows','upload','vertices',
    'ids','count', 'return (async()=>{' + dispatch(plan) + '})()');
  await run([1,0,2,1,0,800], batch, rows,
    async () => { await Promise.resolve(); trace.push('upload'); },10,20,6);
  assert.deepEqual(trace, ['upload','put','draw','done']);
  assert.doesNotMatch(dispatch(choose(site,id,id,costs)), /upload/);
  assert.match(dispatch(choose(site,id,id,{direct: 7})), /cpu/);
});
