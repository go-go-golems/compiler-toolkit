import assert from 'node:assert/strict';
import { ObservedHeap } from './02-observe.mjs';
import { census } from './01-study.mjs';

function controls(nested) {
  // Four old objects (8 words), the nine young pairs and a source vector.
  // Keep exactly this graph in the arena to exclude any implicit collection.
  const heap = new ObservedHeap({initialWords:8 + 9*3 + 2, verify:true});
  const owner = heap.allocate('cell',[1n]), scalar = heap.allocate('cell',[1n]);
  const dest = heap.allocate('vector',[1n]), weak = heap.allocate('weak',[1n]);
  const symbol = 5n;
  const roots = [owner,scalar,dest,weak,symbol];
  const release = heap.roots(() => roots);
  heap.collect();
  // In the second graph the only path to both the symbol and the scalar
  // holder is a side provider. It must forward non-young words too.
  if (nested) roots.splice(0, roots.length, owner,dest,weak);
  const observe = census().build(), rows = [];
  heap.observe((data,trace) => rows.push({...data, coverage:observe(trace)}));
  const pair = () => heap.cons(1n,1n);
  const bySet = pair(), byCopy = pair(), byWeak = pair(), byOld = pair(), bySymbol = pair();
  const direct = pair(), back = pair(), byYoung = pair();
  const dead = pair();
  const src = heap.allocate('vector',[byCopy]);
  heap.set(scalar,0,bySet).set(weak,0,byWeak);
  heap.copyStorage(src,0,dest,0,1);
  roots.push(direct);
  heap.set(direct,0,back).set(back,0,direct);
  const visits = [], retired = [];
  for (const [w,child] of [[symbol,bySymbol],[owner,byOld],[direct,byYoung],[dead,dead]]) {
    heap.attach(w, () => {
      visits.push(w);
      return nested && w === owner ? [symbol, scalar, child] : [child];
    }, () => retired.push(w));
  }
  assert.equal(heap.imageLiveness()(direct),false); // only transient roots
  assert.equal(rows.length,0);
  assert.equal(visits.length,0);
  heap.collect();
  const [row] = rows;
  assert.equal(rows.length,1);
  assert.deepEqual(visits,nested ? [owner,direct,symbol] : [owner,symbol,direct]);
  assert.deepEqual(retired,[dead]);
  assert.equal(heap.get(weak,0),1n);
  assert.equal(heap.alive(byWeak),false);
  assert.equal(heap.alive(src),false);
  assert.equal(heap.alive(dead),false);
  assert.equal(heap.get(dest,0),byCopy);
  for (const [name,w] of Object.entries({bySet,byCopy,byOld,bySymbol,direct,back,byYoung}))
    assert(heap.alive(w), name + " not live, " + JSON.stringify(row));
  assert.deepEqual([row.oldToYoung,row.oldWeakToYoung,row.immediateSide,row.oldSide,row.youngSide],[2,1,1,1,1]);
  assert.deepEqual(Object.values(row.coverage).map(v=>v.missing),[5,4,3,0]);
  assert.equal(row.liveYoung,7);
  assert.equal(row.liveYoungWords,21);
  release();
  assert.equal(heap.collect().objects,0);
  assert.equal(rows[1].liveOld,0);
  assert.equal(retired.length,4);
  assert.equal(visits.length,3);
  console.log('CONTROL ' + JSON.stringify({nested, rows}));
}
controls(false);
controls(true);
