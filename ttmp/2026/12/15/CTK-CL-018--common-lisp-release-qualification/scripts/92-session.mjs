import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { tk } from '@go-go-golems/compiler-toolkit';
import { Heap, World, Session, printer, native } from '@go-go-golems/ctk-common-lisp';
import { nativeWindow } from '@go-go-golems/ctk-run/window';
import { measure, plan } from './90-observe.mjs';

export { plan, measure };
export const backends = ['vm','native'];
export const source = file => readFileSync(new URL(file,import.meta.url),'utf8');
export const emit = (kind,backend,data) => console.log(kind,JSON.stringify({
  arch:process.arch,node:process.version,checks:tk.checks(),backend,...data,
}));

export async function withSession(backend,operation,{heap={},configure=driver=>driver}={}) {
  const h = new Heap({verify:true,...heap});
  const w = new World(h), s = new Session(w), p = printer(w);
  if (backend==='native') s.use(configure(native(nativeWindow)));
  const display = words => words.map(word=>p.print(word));
  const integer = n => h.integer(BigInt(n));
  const call = (name,...args) => display(s.call(w.intern(name),...args));
  const load = file => s.evaluate(source(file),file);
  try {
    const result = await operation({s,w,h,call,display,integer,load});
    const state = await measure(s);
    assert.equal(state.native.invocations>0,backend==='native');
    assert.equal(state.streams.openFiles,0);
    assert.equal(state.host.children,0);
    s.platform().assertIdle();
    return result;
  } finally {
    s.close();
    const {programs,native} = s.describe();
    assert.equal(programs,0);
    assert.equal(native.liveBytes,0);
    assert.equal(native.linked,native.released);
  }
}
