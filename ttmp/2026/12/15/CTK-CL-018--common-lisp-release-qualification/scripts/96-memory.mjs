// Linux/glibc observation in this disposable process only.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { getHeapStatistics } from 'node:v8';
import { bindings } from '@go-go-golems/ctk-common-lisp/node-foreign';

const module = bindings('CTK-RESIDENCY')
  .source(`
    #include <malloc.h>
    static uint64_t bytes_in_use(void) { return mallinfo2().uordblks; }
    static uint64_t bytes_free(void) { return mallinfo2().fordblks; }
    static int32_t return_pages(int32_t enabled) {
      return enabled ? malloc_trim(0) : 0;
    }`)
  .bind('ARENA-IN-USE','bytes_in_use',b=>b.returns('u64'))
  .bind('ARENA-FREE','bytes_free',b=>b.returns('u64'))
  .bind('RETURN-PAGES','return_pages',b=>b.takes('i32').returns('i32'))
  .plan().get('module');

export function allocationProbe(s) {
  module.install(s);
  const pkg=s.world.package('CTK-RESIDENCY'), h=s.world.heap;
  function call(name,...args) {
    const [result] = s.call(pkg.find(name),...args.map(n=>h.integer(BigInt(n))));
    return Number(h.integerValue(result));
  }
  function read() {
    const {total_heap_size,total_physical_size,used_heap_size}=getHeapStatistics();
    const pages=readFileSync('/proc/self/smaps_rollup','utf8');
    const field = name=>Number(pages.match(new RegExp('^'+name+': +([0-9]+) kB','m'))[1])*1024;
    const bytes={rss:field('Rss'),anonymous:field('Anonymous'),
      v8Total:total_heap_size,v8Physical:total_physical_size,v8Used:used_heap_size,
      arenaUsed:call('ARENA-IN-USE'),arenaFree:call('ARENA-FREE')};
    for (const n of Object.values(bytes)) assert(Number.isSafeInteger(n) && n>=0);
    return bytes;
  }
  assert.equal(call('RETURN-PAGES',0),0);
  read(); // Probe and warm the observer, using only the no-op branch.
  return ()=>{
    const initial=read();
    assert.equal(call('RETURN-PAGES',0),0);
    const control=read();
    const released=call('RETURN-PAGES',1);
    const treated=read();
    s.platform().assertIdle();
    return {initial,control,treated,released};
  };
}
