import assert from 'node:assert/strict';
import { Session, CompiledFile, native } from '@go-go-golems/ctk-common-lisp';
import { nativeWindow } from '@go-go-golems/ctk-run/window';
import { plan, measure, source } from './90-observe.mjs';

console.log('input',process.arch,process.version,JSON.stringify(plan));
for (const mode of ['vm','native']) for (const path of ['source','compiled']) {
  const s = new Session(), w = s.world, h = w.heap;
  const log = async phase => console.log('PROBE',mode,path,phase,JSON.stringify(await measure(s)));
  const symbol = w.intern('SAMPLE');
  function install(stamp) {
    const text = source('SAMPLE',stamp);
    if (path==='source') s.evaluate(text,'sample.lisp');
    else s.load(CompiledFile.decode(s.compile(text,'sample.lisp').encode()));
    const fn = w.symbol(symbol).function.get();
    assert.equal(h.kind(fn),'closure');
    const pool = h.get(fn,1);
    assert.equal(h.kind(pool),'vector');
    return {fn,pool};
  }
  function call(fn,value,stamp) {
    const words = s.call(fn,h.integer(1n));
    assert.deepEqual(words.map(word=>Number(h.integerValue(word))),[value,stamp]);
  }
  try {
    if (mode==='native') s.use(native(nativeWindow));
    await log('start');
    const old = install(1);
    const root = w.retain(old.fn);
    call(symbol,2,1);
    await log('first');
    const current = install(2);
    await log('overlap');
    call(root.get(),3,1);
    call(symbol,3,2);
    root.release();
    await log('release');
    assert(!h.alive(old.fn) && !h.alive(old.pool));
    assert(h.alive(current.fn) && h.alive(current.pool));
    call(symbol,4,2);
  } finally { s.close(); }
  await log('closed');
}
