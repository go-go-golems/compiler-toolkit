---
Title: 'Packages follow-ups: SsaBuilder.adopt, cold blocks, overflow predicates'
Ticket: CTK-038
Status: active
Topics:
    - compiler
    - javascript
    - typescript
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Three changes to packages/ that CTK-038 deferred: a public SsaBuilder.adopt, cold blocks (rtq's deferred) in mid, the backends' layout and the inliner, and overflow predicates in mid selected as add/jo on x86-64 (tjs task 6)."
LastUpdated: 2026-12-08T19:29:46.758407493-05:00
WhatFor: "The design of the packages/ changes, written before their code."
WhenToUse: "Reviewing or extending SsaBuilder.adopt, mid.cold, or the i32.*_overflow ops."
---

# Packages follow-ups: SsaBuilder.adopt, cold blocks, overflow predicates

## Executive summary

PR #37 left three items undone because they change `packages/`, which the handoff kept out of scope. The user has since
allowed them (2026-12-08: "You can do the packages canges, btw."). This document designs all three before any code:

1. **`SsaBuilder.adopt(block)`** in `packages/mid`: a public way for a front end that makes its own blocks to give them
   to the SSA builder. It replaces two subclasses in apps/js that write the builder's private table.
2. **Cold blocks.** mid gains a side table that marks a block as rarely run (`COLD`). The backends lay out marked
   blocks last, the inliner does not count them against a callee's size, and rtq's `deferred` marks them.
3. **Overflow predicates (tjs task 6).** mid gains `i32.add_overflow`, `i32.sub_overflow` and `i32.mul_overflow`:
   pure ops of two i32s whose i32 result is 1 when the exact result is outside int32. `legalizeMid` expands them into
   today's sequences. The x86-64 backend asks to keep those used only as branch conditions, and selects them as
   `add`/`sub`/`imul` followed by `jo`. The tjs lowering emits them. **This departs from the tjs document's §8.2**,
   which proposed one op with two results read through `proj` (see "Alternatives").

Every change keeps the output of every other front end and target the same unless it opts in: no one marks blocks cold
today except rtq, and no one makes overflow ops except the tjs lowering.

## 1. SsaBuilder.adopt

### Problem

`SsaBuilder` (packages/mid/src/ssa.ts) records each block's incoming edges in `incoming`, filled by `newBlock` and
`edgesOut`. A front end that makes blocks itself cannot use `newBlock`:

- ign's translator (apps/js/src/translate.ts, `RegSsa`) makes blocks without parameter types, so it overrides
  `newBlock` and writes `this.incoming.set(blk, [])`.
- rtq's library (apps/js/src/rtq/lib.ts, `LabelSsa`) makes a block for every label, often with typed parameters of
  its own, and names it. It also writes `incoming` from a subclass.

Both reach into a field that the contract does not name.

### Interface

```ts
/** a block the front end made itself: the builder records its incoming edges from now on (newBlock does this for
 *  the blocks it makes) */
adopt(blk: Block): void
```

`newBlock` calls `adopt`. An adopted block follows the same rules as one from `newBlock`: it is sealed when the front
end calls `seal`, and its predecessors are the edges recorded by `edgesOut` after it was adopted.

### Migration

`LabelSsa` disappears: rtq's `Rt` calls `ssa.adopt(block)` on a plain `SsaBuilder`. `RegSsa.newBlock` calls
`this.adopt(blk)`. No shim is kept.

### Test

In packages/mid's SSA tests: a loop built with `b.block` plus `adopt` gives the same function as one built with
`newBlock`. The SSA test of apps/js's lowering already covers the rtq path.

## 2. Cold blocks

### Problem

rtq's `deferred` marks code that rarely runs: `label L deferred { … }` and `if (c) deferred { … }`. The rtq
document's §6 asks for two consequences. The backends should lay such blocks out after the hot code. And mid's inliner
should not count them against a callee's size, so that a builtin with a small fast path is inlined even when its slow
path is large. Today `deferred` parses and does nothing. The backends already lay out cold blocks last
(`layoutBlocks(fn, cold)` in packages/backend/src/common/layout.ts), but their predicate is "ends in `trapc`", and the
inliner measures every value (`size` in opt/inline.ts).

### Interface

In the toolkit: a side-table entry keyed by a block follows the block through a clone (as a value's entry does) and
through a lowering (`tk.lower`). A lowering makes one block for each source block, so the mark still describes the new
block; it makes values of another IR, so a value's entry does not cross. This is how the mark reaches the machine IR
without any backend's selection knowing about it (the toolkit's design.md, section 5, records the decision).

In packages/mid (ir.ts):

```ts
/** blocks marked as rarely run (rtq's deferred): the backends lay them out last, the inliner does not count them */
export const COLD = tk.attr<true>('mid.cold');
/** whether a block is marked cold */
export const isCold = (blk: Block): boolean => COLD.has(blk);
```

- **The backends** (x64, a64, rv32 emit.ts): the layout predicate becomes "ends in `trapc`, or is marked cold". The
  machine block carries the mark of its mid block, copied by the toolkit's lowering.
- **The inliner** (opt/inline.ts): whether a callee is small enough (`maxCallee`) is decided by its hot size, the
  values of blocks that are not cold. The limits on a caller's growth still count every value, since a copied cold
  block is still code. A callee's copy keeps the marks of the blocks it copies.
- **rtq** (apps/js/src/rtq): `Rt` has a cold depth. While it is above zero, every label made is marked. The lowering
  raises it around a deferred region and marks the region's entry label itself (a `try` label is made before its
  body).

### Principles

- **A cold mark is a hint, never a meaning.** No pass may change what a program computes because of it. A pass that
  copies or splits blocks may drop the mark: the only cost is layout.
- **A trap-only block is cold without a mark**, as before.

### Alternatives

- **Each backend's selection copies the mark** (this document's first version). Three selections (x64, a64, rv32)
  would each need the same line, and the next lowering would need it again. The toolkit's lowering already maps
  every block to its copy.
- **An attribute on the terminator, or a `cold` op.** An op would appear in every pass's view of the block, and a
  pass that rebuilds a block's terminator would lose an attribute stored there. A side table keyed by the block
  object, the toolkit's mechanism for data beside the IR, touches no pass.
- **Profile weights on edges.** These would be more general (a frequency per edge), but nothing produces them yet.
  `deferred` is a yes/no statement from the author.

### Tests

- mid: the inliner inlines a callee whose hot part is under the limit and whose cold part would put it over the
  limit; it does not inline the same callee unmarked.
- backend: `layoutBlocks` puts a marked block after the hot ones in a small function; x64 assembly for an rtq
  builtin with a deferred label has that label's code after the hot path's `ret`.
- apps/js: the blocks of a deferred region are marked, and the blocks outside it are not.

## 3. Overflow predicates (tjs task 6)

### Problem and evidence

A checked int32 addition in tjs lowers to the addition and the two's-complement sign test, `((x ^ r) & (y ^ r)) < 0`.
In `sum`'s loop after mid's optimizer that is `i32.add`, two `i32.xor`, an `i32.and`, an `i32.lt_s` and the branch
(the report's §3.4). On x86-64 one `add` followed by `jo` computes the same thing. WebAssembly has no overflow flag,
so the sequence must stay available.

### Interface

Three mid ops, each `(i32, i32) → i32`, pure, with exact evals:

| op | result |
|---|---|
| `i32.add_overflow x, y` | 1 when `x + y` (exact) is outside [−2³¹, 2³¹ − 1], else 0 |
| `i32.sub_overflow x, y` | the same for `x − y` |
| `i32.mul_overflow x, y` | the same for `x × y` |

They are in a table of their own, not in mid's numeric tables, because every backend selects the numeric tables
generically.

`legalizeMid` expands them, as the tjs lowering did before, into `i32.add`/`i32.sub` plus the sign test, and for
`mul` into `i64.mul` of the sign-extended operands compared with the wrapped product. No GVN runs after legalization,
so the expansion itself reuses the plain op (`i32.add x, y`, or `i32.mul`, or the extensions and the `i64.mul`) when
the predicate's block computes it earlier, which is where a front end that makes both puts it; otherwise it makes a
new one. It runs after the facts are dropped, so a reused op is never one whose `nsw` would make it poison. `legalizeMidWith({ overflow: 'branches' })` keeps an overflow op whose every use is the
condition of a `br`, and expands the others. `legalizeMid` is `legalizeMidWith({})`.

**x86-64.** `compileMid` legalizes with `{ overflow: 'branches' }` for x64; `CompileOptions.overflowBranches: false`
turns this off, which is how the measurement compares the two. Selection makes a value op `ovf` (`{ o, w, imm? }`)
for each predicate, emitted as the operation and `seto` should a use other than a branch survive. A branch on an `ovf`
always fuses it (like a compare: the operands dominate the branch, so it can compute the flag again, and dce removes
the `ovf`), into a new terminator `bro` (`{ o: 'add' | 'sub' | 'mul', w: 32, imm? }`), emitted as:

```
add: mov r11d, x ; add  r11d, y ; jo then
sub: cmp x, y    ;                jo then
mul: mov r11d, x ; imul r11d, y ; jo then
```

`r11` is the emitter's reserved scratch register in the g class (x64/target.ts), so the terminator writes no allocated
register (`brinb` already uses it the same way). A constant right operand is an immediate (`add r11d, 1`,
`cmp x, 1`, `imul r11d, x, 3`); a constant left operand of `add` or `mul` is swapped to the right. The sum itself is the ordinary `i32.add` (selected as `lea` or `add`) that the tjs lowering emits beside the
predicate.

**AArch64** keeps expanding at first; its selection (`adds wzr, x, y; b.vs`, and `smull` with a compare for `mul`) is
a follow-up of the same shape.

**tjs lowering** (apps/js/src/lower.ts): a check `overflow` on `checked_int32_add`, `_sub` or `_mul` becomes
`br(i32.<op>_overflow x, y) → bail`, after the plain op for the result (the multiplication's result is now `i32.mul`,
not the wrapped `i64.mul`).

### Principles

- **The predicate and the arithmetic are separate values.** Every mid pass handles them as it handles any pure i32
  op, so no pass has to learn about tuples from something other than calls.
- **Expanded by default.** A backend gets the ops only by asking, and only in the shape it can select.

### Alternatives

- **The tjs document's §8.2: one op with two results** (the wrapped result and the overflow bit), read through
  `proj`. In mid today a tuple comes only from a call. The inliner throws on a tuple used other than by `proj` from a
  call (`inline: a tuple call used other than by proj`). The backends' `proj` selection assumes call results in
  memory, and GVN and DCE would all have to learn a tuple-valued arithmetic op. With two values, the same machine code
  comes out (the x86-64 selection fuses the predicate into the branch, and the arithmetic is its own instruction), and
  nothing else has to change. The cost is that a target computes the addition twice: in `sum`'s loop,
  `lea ecx, [rax + rdx]` for the value and `mov r11d, eax; add r11d, edx; jno` for the branch: four instructions
  where the ideal `add; jo` is two, and where the expanded sign test took seven (`lea`, `xor`, `mov`, `xor`, `and`,
  `cmp`, `jge`).
- **Fusing the sum into the branch.** No x86-64 machine terminator defines a value. A terminator that defines the sum
  on its fall-through edge would need the allocator to support definitions on terminators.

### Measurement (task 6's definition of done)

Measure `sum` on uu's reserved CPU, through the repository's benchmark protocol. A shared object exports
`bench_run(n)` (a C function linked with the compiled module), which calls the compiled `sum(65536)` n times; 65536 is
the largest argument whose sum, 65536 × 65535 / 2, fits in int32. It is compiled natively with `overflowBranches` on and
off, from one tree, and timed with apps/wasm's `bench-native` driver under `tools/uu/timed.sh` (scripts/05). Report the
time per call and per loop iteration, and convert to cycles with the clock that the run records.

### Tests

- mid: the evals at the boundaries (±2³¹, −1 × −2³¹, 0); `legalizeMid` expands them, and the expansion computes the
  evals' values on a grid; `{ overflow: 'branches' }` keeps exactly the branch-only uses.
- backend: x64 assembly for a `br(i32.add_overflow)` contains `jo`, and the native result agrees with the
  interpreter on a grid including the boundaries (apps/js's tjs and native tests already run every integer function
  of the corpus natively, on x86-64 and AArch64).
- apps/js: a corpus program (corpus/overflow.js) with a checked add, sub and mul in each operand form (two registers,
  a constant on the right, on the left), run natively against the interpreter at the edges of int32; its x86-64 code
  has one `jo` or `jno` per function, and none with `overflowBranches: false`. All existing differential tests still
  pass.

## Implementation plan

1. `SsaBuilder.adopt`, its test; apps/js migrated (commit 1).
2. `COLD`; layout in three backends; the inliner; rtq's `deferred`; tests (commit 2).
3. Overflow ops, `legalizeMidWith`, x64 `bro`, the tjs lowering, tests (commit 3); the measurement on uu (commit 4,
   results in the ticket).
4. Gate: `test` while working, `checkpoint` on the final tree; the PR description and the vault report updated.

## References

- The tjs document §8.2 and §10.2 task 6, and the rtq document §6 ("Deferred paths") and §11 (sources/ctk-js-handoff/docs).
- PR #37; this ticket's diary, Steps 10 and 13.
