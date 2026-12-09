// gc.ts — the collector's part of the runtime (CTK-JS-005 design-doc/01): what a module needs so that compiled code can
// allocate under a precise, moving collector.
//
//   marks             `tagged(v)` marks a mid value as holding a tagged value (mid's GC_ROOT side table): the rtq
//                     lowering marks its expressions of tagged types and its tagged parameters, the tjs lowerings
//                     (lower.ts, whole.ts) every value of representation `tagged`; the root pass closes the set under
//                     block parameters and select
//   AllocateRawSlow   the allocator's cold path (Rt.allocate's fast path bumps `top`): collect, then bump, then grow
//                     memory, then abort
//   the root pass     `keepRoots(ir, m)`: keepGcRoots's precise mode over the module's root stack (globals root_sp
//                     and root_limit), before mid's optimizer; a module without a root stack (the probes) has no
//                     collector and no root pass

import type { AnyValue, ModuleOf } from '@go-go-golems/compiler-toolkit';
import { GC_ROOT, keepCollectorsCalled, keepGcRoots } from '@go-go-golems/ctk-mid';
import type { GcRootsStats, MidIR } from '@go-go-golems/ctk-mid';
import { ABORT, GLOBAL, PAGE } from './lib.ts';
import type { RuntimeModule } from './lib.ts';

type V = AnyValue;

export const ALLOCATE_RAW_SLOW = 'AllocateRawSlow';
/** the function every collection runs in: the root pass finds the calls that may collect by this name */
export const COLLECTOR = 'CollectGarbage';
export const ROOT_STACK_OVERFLOW = 'RootStackOverflow';

/** mark a mid value as a tagged value (a root for the precise pass); returns it */
export function tagged<T extends V>(v: T): T {
  GC_ROOT.set(v, true);
  return v;
}

/** whether a module has a collector: it has a root stack */
export const collects = (m: RuntimeModule): boolean => !!m.memory.rootStack;

/** what a module needs at `finish` (lib.ts): the allocator's slow path when something allocates, and with a root
 * stack the collector and the overflow function the root pass calls */
export function finishGc(m: RuntimeModule): void {
  const defined = (n: string) => m.ir.fns.some(f => f.name === n);
  if (collects(m)) {
    if (!defined(COLLECTOR)) m.define(COLLECTOR, [], [], rt => rt.ret());
    if (!defined(ROOT_STACK_OVERFLOW)) m.define(ROOT_STACK_OVERFLOW, [], [], rt => rt.abort(ABORT.rootStackOverflow));
  }
  if (m.has(ALLOCATE_RAW_SLOW) && !defined(ALLOCATE_RAW_SLOW)) defineAllocator(m);
}

/** AllocateRawSlow(size) → address: collect (with a collector), then take `size` bytes below `limit` if they fit; else
 * grow memory by at least the shortfall and at least 1 MiB when it may grow, else abort */
function defineAllocator(m: RuntimeModule): void {
  const grows = (m.memory.maxPages ?? m.memory.pages) > m.memory.pages;
  m.define(ALLOCATE_RAW_SLOW, ['i32'], ['i32'], (rt, size) => {
    const b = rt.b;
    if (collects(m)) rt.call(COLLECTOR);
    const top = b['global.get']({ global: GLOBAL.top, ty: 'i32' });
    const next = b['i32.add'](top, size);
    const limit = b['global.get']({ global: GLOBAL.limit, ty: 'i32' });
    const short = rt.label('short');
    const wrapped = b['i32.lt_u'](next, top);
    rt.branchOut(b['i32.or'](b['i32.gt_u'](next, limit), wrapped), short);
    b['global.set'](next, { global: GLOBAL.top });
    rt.ret(top);
    rt.bind(short);
    if (!grows) {
      rt.abort(ABORT.heapExhausted);
      return;
    }
    const want = b['i32.shr_u'](b['i32.add'](b['i32.sub'](next, limit), rt.int32(PAGE - 1)), rt.int32(16));
    const pages = b.select(want, rt.int32(16), b['i32.gt_u'](want, rt.int32(16)));
    const failed = rt.label('grow_failed');
    rt.branchOut(b['i32.or'](wrapped, b['i32.eq'](b['memory.grow'](pages), rt.int32(-1))), failed);
    b['global.set'](b['i32.add'](limit, b['i32.shl'](pages, rt.int32(16))), { global: GLOBAL.limit });
    b['global.set'](next, { global: GLOBAL.top });
    rt.ret(top);
    rt.bind(failed);
    rt.abort(ABORT.heapExhausted);
  });
}

/** the precise root pass over a finished module, before mid's optimizer (nothing without a root stack) */
export function keepRoots(ir: ModuleOf<MidIR>, m: RuntimeModule): GcRootsStats | null {
  if (!collects(m)) return null;
  keepCollectorsCalled(ir, [COLLECTOR]);
  return keepGcRoots(ir, { mode: 'precise', collectors: [COLLECTOR], rootStack: { sp: GLOBAL.root_sp, limit: GLOBAL.root_limit, overflow: ROOT_STACK_OVERFLOW } });
}
