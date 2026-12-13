/**
 * The globals of a runtime module (CTK-JS-003 design-doc/01 §5.1; CTK-JS-005 design-doc/01 §5.3):
 *
 *   0 top                the allocation pointer (i32)
 *   1 limit              the end of the allocation space (i32)
 *   2 pending_exception  the value being thrown (tagged), the_hole when none (design-doc/01 §5.7)
 *   3 gc_interval        CTK-JS-005's stress interval (i32), declared now so that the numbering stays
 *   4 root_sp            the root stack's pointer (i32): the arguments of calls in progress (CTK-JS-002 design-doc/02 §4.9)
 *   5 root_limit         the root stack's end (i32)
 *   6 abort              the reason of the last abort (i32, 0: none), exported as `abort` so that every engine can read
 *                        it after a trap (CTK-JS-002 design-doc/02 §4.6; it was global 2 there)
 *   7…11                 the collector's (CTK-JS-005, rtq/gc.ts GC_GLOBALS): the current semispace and its end, the
 *                        other semispace and its end, the stress mode's countdown
 */
export const GLOBAL = { top: 0, limit: 1, pending_exception: 2, gc_interval: 3, root_sp: 4, root_limit: 5, abort: 6, gc_space: 7, gc_space_end: 8, gc_other: 9, gc_other_end: 10, gc_countdown: 11, gc_count: 12 } as const;

/** why compiled code aborted: the value of the global `abort` after its trap (the CTK-JS-002 design §4.6) */
export const ABORT = { heapExhausted: 1, notNumberOrOddball: 2, boundaryValue: 3, rootStackOverflow: 4, unsupported: 5, internal: 6, heapVerify: 7, pruned: 8 } as const;
export const ABORT_REASONS: Readonly<Record<number, string>> = {
  [ABORT.heapExhausted]: 'the heap is full: memory cannot grow',
  [ABORT.notNumberOrOddball]: 'an operand that is not a number or an oddball (strings and objects come with CTK-JS-003 and CTK-JS-004)',
  [ABORT.boundaryValue]: 'a result that is not a number or an oddball crossed to the interpreter',
  [ABORT.rootStackOverflow]: 'the root stack overflowed (too deep a recursion)',
  [ABORT.unsupported]: 'a feature compiled code does not have yet was reached (objects and the library beyond CTK-JS-003: CTK-JS-004, CTK-JS-006)',
  [ABORT.internal]: 'an internal error of the runtime',
  [ABORT.heapVerify]: 'the heap verifier found a broken heap (CTK-JS-005)',
  [ABORT.pruned]: 'a built-in function the build found unreachable was called (prune.ts: a bug of its analysis)',
};

/** the bytes of a Wasm page */
export const PAGE = 65536;
