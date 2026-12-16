// Count exact emitted units. The map deliberately retains strings only
// during this experiment. No cached value is used to execute a request.
import assert from 'node:assert/strict';
import { tk } from '@go-go-golems/compiler-toolkit';
import { nativeWindow } from '@go-go-golems/ctk-run/window';
import { native } from '@go-go-golems/ctk-common-lisp';

export function census(label) {
  const units = new Map(), all = [];
  const backend = native((program,widths) => {
    let asm;
    const handle = tk.instrument({after(e) {
      if (e.name === 'window.target') asm = e.result.asm;
    }}, () => nativeWindow(program,widths));
    assert.equal(typeof asm,'string');
    const key = widths.join(',')+'\n'+asm;
    const entry = units.get(key) ?? { live:0 };
    const request = {overlap:entry.live>0,duplicate:units.has(key),size:handle.bytes,
      functions:widths.length,used:new Set(),calls:0,closed:false};
    entry.live++;
    units.set(key,entry);
    all.push(request);
    return {
      bytes:handle.bytes,
      invoke(index,frame) {
        request.calls++;
        request.used.add(index);
        handle.invoke(index,frame);
      },
      close() {
        assert(!request.closed);
        request.closed = true;
        entry.live--;
        handle.close();
      },
    };
  });
  function emit() {
    assert(all.length);
    assert(all.every(x=>x.closed));
    const sum = f => all.reduce((a,x)=>a+Number(f(x)),0);
    const row = {label,links:all.length,functions:sum(x=>x.functions),used:sum(x=>x.used.size),
      calls:sum(x=>x.calls),never:sum(x=>!x.calls),distinct:units.size,overlap:sum(x=>x.overlap),
      bytes:sum(x=>x.size),overlapBytes:sum(x=>x.overlap ? x.size : 0),neverBytes:sum(x=>x.calls ? 0 : x.size),
      keyBytes:[...units.keys()].reduce((s,k)=>s+Buffer.byteLength(k),0)};
    assert.equal(all.length-units.size,sum(x=>x.duplicate));
    console.log('UNITS',JSON.stringify(row));
    return row;
  }
  return { backend,emit };
}
