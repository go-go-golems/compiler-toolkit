# CTK-045: replaced the end of design-doc/01 with §3.7 (materialization), the on/inline options, the prologue rule (§3.4) and §9.6 (R0-R11). Usage: python3 08-….py DESIGN_DOC.md
import sys
p=sys.argv[1]
s=open(p).read()
def rep(a,b):
    global s
    assert a in s, a[:80]
    s=s.replace(a,b,1)
rep("""A call in the interpreter is emitted as a call. Its arguments must not be `ptr` values: a region whose address is
passed to a function would have to exist in memory. The spike stops the specialization in that case and reports the
region and the pc. The full design *materializes* the region on that path: a `stack.slot` in the caller's frame,
stores of the region's `dyn` and `const` entries before the call, and after the call its entries become `dyn` loads of
that memory. QuickJS's slow paths, which take `sp` and read their operands from the stack, need exactly this; the
spike's tagged toy passes values to its runtime calls instead.""","""A call in the interpreter is emitted as a call. When an argument is the address of a region (`ptr(r, off)`), the
region must exist in memory for the call, so the pass *materializes* it on that path: a `frame.enter` and a
`stack.slot` of the region's size, a store of each entry the state knows (constants and dynamic values), the call with
the slot's address plus `off`, then a load of each of those entries back as a new dynamic value (the callee may have
written any of them), and `frame.leave`. The region stays abstract before and after the call. The toy's `NEG` handler
(`neg_at(&stack[sp-1])`) exercises it; QuickJS's slow paths (`js_add_slow(ctx, sp)`) are the same shape. The frame
slot lives only for the call, which is right for a callee that does not keep the address. A region that holds an
address is refused at such a call, and so is a *store* of a region's address into memory (`sf->cur_sp = sp`): that
needs a home slot for the region for the whole function (section 9.6, R6). Every materialization is counted in the
report (`materialized`).

Calls a region's address reaches therefore do not make a slot escape: the privacy analysis accepts call arguments,
as it accepts loads, stores, bulk ops and block parameters.

Before any of this, `specializeMid` inlines small and `always_inline` callees into each interpreter (the module's
inliner, limited to the interpreters as callers: `InlineOptions.callers`), so an interpreter's helpers (the toy's
`arg_of(&in)`, QuickJS's `get_u16(pc)`) are code the pass evaluates rather than calls it must emit.""")
rep("""| `log` | Where reasons for leaving a call alone are reported. |""","""| `log` | Where reasons for leaving a call alone are reported. |
| `on` | Per interpreter name, the parameters to specialize on; the others count as dynamic even where a call passes a constant (a wrapper's `NULL`). Default: every constant argument. |
| `inline` | Inline small and `always_inline` callees into each interpreter first (default true; section 3.7). |""")
rep("""The number of nodes is bounded as follows.""","""Before the first marker (the interpreter's prologue) there is no key, and a loop there with a constant trip count
(QuickJS clears `arg_buf`, `var_buf` and `var_refs` with such loops; the toy clears its stack) must unroll completely,
or its counter would join into a dynamic value and the next address into a region would not be constant. So the
prologue splits without the `split` limit; `maxCopies` still bounds it.

The number of nodes is bounded as follows.""")
s=s.rstrip()+"""

### 9.6 CTK-JS-020's requirements R0–R11

CTK-JS-020's guide (§5.7, on its branch) lists what it needs from this pass. Where each stands after this ticket:

| # | need | status | how, or why not |
|---|---|---|---|
| R0 | helpers inlined before specialization | **meets** | `specializeMid` runs the inliner on the interpreters first (`opts.inline`, `InlineOptions.callers`); the toy's `arg_of(&in)` is inlined, then folded |
| R1 | the intrinsics and `<ctk/specialize.h>` | meets | §0.1 |
| R2 | a call site with the `global.addr` of a constant image | meets | §0.2; the toys |
| R3 | `spec.const` over a static struct, loads through constant pointers read from it | meets | a load from a declared range is a constant, a constant pointer's loads fold too; exercised by the toys' `code` only |
| R4 | `spec.private` over `alloca` memory | meets, untested | a dynamic address named by `spec.private` becomes a region (`Spec.value`); no toy uses `alloca` |
| R5 | materialization at a call that takes a region's address | **meets** | §3.7: a frame slot for the call, entries written before and read back after; the toy's `NEG` |
| R6 | a store of a region's address into memory | will meet | needs a home slot for the region for the whole function, entries written back before every call and read back after; the spike refuses the store with the region named |
| R7 | tag facts on NaN-boxed `i64`s | will meet, or avoid | `bits` facts (§0.3), plus an equality refinement through `wrap(shr_u(v, 32))`; or build the specialized QuickJS with the two-word `JSValue`, which works today |
| R8 | `call_indirect` with a constant index becomes a direct call | will meet | the specializer reads the table's element segments (as it reads data) and emits `call`; small, not built |
| R9 | budgets and a report | meets in part | `maxCopies`, `split`; the report has nodes, key values, leaders, refusals with reasons, refines and `materialized` per call; per-call emitted block counts come from `nodes` |
| R10 | a differential per-copy check on handlers that call the runtime | meets | `checkCopies` runs the runtime's functions on both sides and compares the calls; an argument that is a region's address matches the copy's frame slot when the region's bytes at the call are the same |
| R11 | constant-trip loops in the prologue unrolled | **meets** | §3.4: no split limit before the first marker; the toy's prologue clears its 16-word stack |

The constant-object facts (§4.5) and a resume-point key for generators (§9.5 item 7) are the two pieces CTK-JS-020's
later phases need that no row above covers.
"""
open(p,'w').write(s+"\n")
