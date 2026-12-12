---
Title: Specializing an interpreter in mid
Ticket: CTK-045
Status: active
Topics:
    - compiler
    - mid
    - specialization
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/c/include/ctk/specialize.h
      Note: the intrinsics for C
    - Path: repo://apps/c/test/specialize.test.ts
      Note: the toy and tagged toy tests
    - Path: repo://apps/c/test/specialize/tagged.c
      Note: the tagged toy
    - Path: repo://apps/c/test/specialize/toy.c
      Note: the toy interpreter
    - Path: repo://packages/mid/src/opt/simplify.ts
      Note: folds by facts, onFact
    - Path: repo://packages/mid/src/spec/check.ts
      Note: per-copy check and fact validation
    - Path: repo://packages/mid/src/spec/specialize.ts
      Note: 'the pass: specializeMid, phases, materialization'
    - Path: repo://packages/mid/src/values.ts
      Note: value facts, VALUE_FACTS, rangeOf, decideByFacts
ExternalSources: []
Summary: 'A mid pass that specializes an annotated interpreter on constant bytecode at a call site: the API (intrinsics, specializeMid, value facts, refine), the algorithm, its termination, scalar replacement of the private memory, facts keyed to SSA values, and the per-copy check.'
LastUpdated: 2026-12-12T00:20:00-05:00
WhatFor: The design of CTK-045's pass, and the contract CTK-JS-020 builds QuickJS on.
WhenToUse: Before changing packages/mid/src/spec/, the value facts, or the ctk_* intrinsics; before annotating another interpreter.
---

# Specializing an interpreter in mid

This document designs a pass of mid, the toolkit's shared SSA IR, that turns an interpreter into a compiler. Given a
function of mid that interprets a bytecode, and a call of it whose bytecode argument is a constant, the pass replaces
the call by the interpreter's work for that bytecode with everything that depends only on the bytecode already done.
The result is the bytecode program compiled to mid: this is the first Futamura projection. The design also adds
facts keyed to SSA values to mid, which let the optimizer remove checks the specialized code still makes, and a
check of every specialized copy against the interpreter it came from.

The reader should finish with three things: what the pass computes and why it terminates, how the interpreter's
operand stack becomes SSA values, and how a fact attached to a value removes a type check and an overflow check
without being able to outlive the value it describes.

The explainer the coordinator wrote for the user is in `sources/01-explainer-compiling-by-specializing-an-interpreter.html`.
It walks the toy interpreter used here step by step; this document does not repeat its tutorial, it fixes the
decisions.

## 0. The contract, first

CTK-JS-020 applies this pass to QuickJS while this ticket builds it, so the interface comes before the explanation.
Everything below is what the spike implements unless it is marked *design only*.

### 0.1 The intrinsics, in C

An interpreter written in C includes `<ctk/specialize.h>` (in `apps/c/include/`), which defines three macros. Each
expands to a ctk-c builtin. Under any other compiler the header defines them as nothing, so an annotated interpreter
still builds with clang or gcc.

| C | ctk-c builtin | mid op | What it declares |
|---|---|---|---|
| `ctk_specialize_on(x)` | `__builtin_ctk_specialize_on(x)` | `spec.key x` | The specialization key: one specialized copy of the code that follows per value of `x`. `x` must be a constant whenever the marker is reached during specialization. |
| `ctk_assume_constant(p, n)` | `__builtin_ctk_assume_constant(p, n)` | `spec.const p, n` | From here on the `n` bytes at `p` do not change. Loads from them at constant addresses fold to the bytes the module's data holds there. |
| `ctk_assume_private(p, n)` | `__builtin_ctk_assume_private(p, n)` | `spec.private p, n` | The `n` bytes at `p` are reached only through `p` in this function, even if the address escapes. The pass keeps them as SSA values. Storing that address itself to memory is still refused (R6, section 9.6). |

The three mid ops take integer or pointer operands, have no result, carry `effect: 'write'` (so no pass removes or
moves them), and evaluate to nothing. They exist only between ctk-c's lowering and the specializer:
`specializeMid` removes every marker from every function when it finishes, whether it specialized anything or not.
A normal build therefore optimizes the interpreter exactly as it did before the annotations.

A frame slot (`stack.slot`) whose address does not escape is private without any annotation. `ctk_assume_private` is
for memory the pass cannot prove private, such as QuickJS's `stack_buf`, whose address `JS_CallInternal` stores into
its stack frame record (`sf->cur_sp`) for the garbage collector.

### 0.2 The entry point, in mid

```ts
specializeMid(ir: ModuleOf<MidIR>, opts: SpecializeOptions): SpecializeReport
```

The pass looks for direct calls `call f(a0, …)` where `f` contains a `spec.key` marker, the calling function contains
none, and at least one argument is a constant (`i32.const`, `global.addr`, or a `ptr.fromint` of a constant). Each
such call is replaced, in its caller, by the specialized body: the caller's block is split at the call, the
specialized blocks are inserted, and every `ret` of the specialized code jumps to the block that continues after the
call, exactly as the inliner (`opt/inline.ts`) wires a copy. A specialization that fails (a key that is not constant,
too many copies, memory the pass cannot keep abstract) leaves the call as it was and is reported, never a wrong
result.

Specializing at the call site, rather than making a new function, avoids adding a function to the module's index
space and keeps the result next to the arguments it was specialized for. An embedder that wants one compiled
function per bytecode writes one small function per bytecode that calls the interpreter with that bytecode's static
address; that function then *is* the compiled function. For QuickJS this is a generated stub per JavaScript function.

| Option | Meaning |
|---|---|
| `data` | The module's data segments (`WasmModule['datas']`): where constant loads read their bytes. |
| `enabled` | `false`: only remove the markers (ctk-c's `-fno-specialize`). Default `true`. |
| `maxCopies` | The most nodes the pass may create for one call (default 20 000); beyond it the call is left alone. |
| `split` | The most copies of one interpreter block per context that differ in their constants (default 8; section 3.4). |
| `log` | Where reasons for leaving a call alone are reported. |
| `on` | Per interpreter name, the parameters to specialize on; the others count as dynamic even where a call passes a constant (a wrapper's `NULL`). Default: every constant argument. |
| `inline` | Inline small and `always_inline` callees into each interpreter first (default true; section 3.7). |

`checkCopies(module, specialization, wasm, opts)` and `checkFacts(refines)` (`spec/check.ts`) are the checks of
section 6; ctk-c's `CompileOptions.onSpecialized(report, ir, wasm)` hands them what they need, right after the pass,
and `CompileOptions.onFact` reports each fold that read a fact.

`SpecializeReport` has two lists. `refused` names each call left alone (caller, callee, reason). `specialized` has, per
call, the key values reached (`keys`), the leaders, the nodes (each with its key, entry state and emitted block), the
`refine` values made, the regions, and the number of materializations. The per-copy check (section 6) reads it.

ctk-c runs `specializeMid` after lowering and before `optimizeMid`, on every program; `-fno-specialize` turns it off.

### 0.3 Facts keyed to SSA values

```ts
interface ValueFacts {
  range?: { lo: bigint; hi: bigint };        // signed bounds of an i32 or i64 value
  from?: { cond: Value; edge: number };      // the branch condition and edge it came from, for section 6.3
  bits?: { zero: bigint; one: bigint };      // bits known to be 0, bits known to be 1   (design only in the spike)
  object?: { sym: string; how: 'proven' | 'guarded' };  // the value is the address of static object `sym` (design only)
  noescape?: true;                           // a pointer value: nothing else holds this address   (design only)
}
VALUE_FACTS: tk.attr<ValueFacts>('mid.value-facts')     // the side table; no `follows`
refine(x): the op `refine`, one operand, result = x; it names x on one path so a fact can attach to that name
factsOf(v): ValueFacts | undefined
```

A fact describes one SSA value and lives in a side table keyed by that value. When a pass deletes the value, the
entry is gone with it; when a pass replaces the value by another, the entry is not carried over (the table has no
`follows: 'replace'`). A clone of a function copies the entries to the cloned values, which compute the same thing
under the same conditions. A fact that holds only on one edge is attached to a `refine` value placed on that edge.
The `tag` of a JavaScript value is not a separate kind: where the tag is its own word (the toy, QuickJS's
two-word `JSValue`) it is a `range` fact of width zero on that word; where it is packed into a NaN-boxed `i64`
(QuickJS on 32-bit targets) it is a `bits` fact on the high half. `captured` is `noescape`.

## 1. Where the pass sits

```text
 C (an annotated interpreter, and a stub per bytecode)
   │  ctk-c: front end, sema, link
   ▼
   │  lower/            __builtin_ctk_* become spec.key / spec.const / spec.private
   ▼
 mid ─┬─ specializeMid  (packages/mid/src/spec/specialize.ts)   calls with constant bytecode replaced
      │                 by the specialized body; every marker removed; refine values and facts attached
      ├─ optimizeMid    simplify (folds with facts), inline, gvn, licm, …
      └─ backends       legalizeMid drops refine (it is the identity), then x86-64, AArch64, RV32, Wasm
```

The pass lives in `packages/mid/src/spec/` because it is not an optimization of the kind `opt/` holds: it changes
what a call computes into a different, longer computation, it reads the module's data, and it needs the whole module.
The facts are in `packages/mid/src/values.ts`, beside `facts.ts`, whose facts are attributes of ops (`nsw`, `nuw`,
`inbounds`, …). The two kinds stay separate: an op fact says something about the operation (it does not wrap), a
value fact something about the value (it lies in a range), and only the second can be stated about a value on one
path.

## 2. The toy, and what the pass must produce

The toy interpreter has an operand stack `stack[16]` with index `sp`, and three locals. This is the explainer's version,
with eight opcodes; the file in the repository (`apps/c/test/specialize/toy.c`) later gained a ninth opcode (`NEG`), a
helper function and a loop that clears the stack, for sections 3.4 and 3.7:

```c
int run(const Ins *code, int n) {
  int stack[16], locals[3] = { n, 0, 0 };
  int sp = 0, pc = 0;
  for (;;) {
    ctk_specialize_on(pc);
    ctk_assume_constant(code, CODE_MAX * sizeof(Ins));
    Ins in = code[pc];
    switch (in.op) {
    case CONST:  stack[sp++] = in.arg;          pc++; break;
    case LOADL:  stack[sp++] = locals[in.arg];  pc++; break;
    case STOREL: locals[in.arg] = stack[--sp];  pc++; break;
    case ADD:    sp--; stack[sp-1] += stack[sp]; pc++; break;
    case LT:     sp--; stack[sp-1] = stack[sp-1] < stack[sp]; pc++; break;
    case JZ:     pc = stack[--sp] ? pc + 1 : in.arg; break;
    case JMP:    pc = in.arg; break;
    case RET:    return stack[sp-1];
    }
  }
}
static const Ins SUM[] = { /* the 19 instructions of sum(n) */ };
int sum(int n) { return run(SUM, n); }
```

ctk-c lowers `run` to a loop whose header block has two parameters, `pc` and `sp`; `stack`, `locals` and `in` are
frame slots. The explainer gives the SSA that the specialized `sum` must have after mid's optimizer:

```text
B0:  jump B4(0, 0)
B4:  s4 = phi [B0: 0], [B8: s1]
     i4 = phi [B0: 0], [B8: i1]
     v1 = lt_s i4, n
     br_if v1, B8, B17
B8:  s1 = add s4, i4
     i1 = add i4, 1
     br B4
B17: ret s4
```

The test of step 1 compares shape, not bytes: one loop, two block parameters, one compare, two adds, no load, no
store, no switch.

## 3. The algorithm

### 3.1 Abstract values

The pass evaluates the interpreter's mid on an abstract state. An abstract value is one of:

| Kind | Meaning | Example |
|---|---|---|
| `const(c, t)` | a constant of mid type `t` | `pc = 4`, the opcode `LOADL`, `sp = 1` |
| `ptr(r, off)` | an address `off` bytes into private region `r` | `&stack[1]` = `ptr(stack, 4)` |
| `dyn(x)` | a value only known at run time; `x` is the value of the emitted code that holds it | `n`, `s + i` |
| `frame` | the interpreter's `frame.enter` handle, while no slot of it is materialized | |

A *region* is one private block of memory: a frame slot whose address does not escape, or one that
`ctk_assume_private` declares. The abstract state holds, for each region, a list of entries `(offset, width, value)`
that do not overlap; a store replaces the entries it overlaps, a load of an entry of the same offset and width reads
its value, a load of constant bytes assembles them. Memory not in a region is the program's: loads from it are
emitted, unless the address is a constant inside a range `spec.const` declared on the path, in which case the bytes
come from the module's data.

An operation with constant operands is evaluated by its own `eval`, the one `module.run` uses, so the pass never
restates an op's semantics. An operation with a `dyn` operand is emitted, with `const` operands emitted as constants.
An operation that produces POISON or traps on constant operands is emitted as it is, so the program traps at run time
where the interpreter would have.

### 3.2 Two phases

The pass runs in two phases over a graph of *nodes*. A node is a pair (interpreter block, context) plus the
abstract state on entry; the context is the value of the most recent `spec.key` marker on the path, so a node is "this
block of the interpreter, while interpreting the instruction at pc *k*".

**Phase 1** computes the nodes and their entry states. It is a worklist algorithm: take a node, evaluate its block on
its state, and for each successor edge compute the state the edge carries and the node it enters (section 3.4). Join
that state into the target's; if the target's state changed, queue the target again. `dyn` values in phase 1 are
tokens without code. The lattice per slot is `const(c)` or `ptr(r, off)` below `dyn`, so a state can change only by
turning slots into `dyn`, a finite number of times.

**Phase 2** emits code. Each node reached in phase 1's final graph becomes one block, with one block parameter per
`dyn` slot of its entry state (the live interpreter values in order of their ids, then the region entries in order of
region and offset). Evaluating the block again on the final state emits the dynamic operations; each edge passes, for
each `dyn` slot of the target, the value this path holds there, materializing a constant where this path knows one.

In pseudocode, for one call `interp(c₁, …, d₁, …)` whose constant arguments are `c` and dynamic ones `d`
(`spec/specialize.ts`: `specializeCall`, `Spec.explore`, `Spec.emit`):

```text
specializeCall(call):
  inline small and always_inline callees into interp          # R0, once per interpreter
  leaders ← keyGraph(explore(call, split = off at markers))   # probe: key values reached from ≥ 2 key values
  nodes   ← explore(call, split, leaders)                      # phase 1
  if a key was not constant, or |nodes| > maxCopies: refuse(call, reason); return
  emit(nodes) into the caller; the call's result ← the value its `ret` copies pass   # phase 2

explore(call, split, leaders):
  entry ← node(interp.entry, ctx = none, state = arguments ∪ empty regions)
  work ← [entry]
  while work not empty:
    n ← pop(work)
    for each edge (B', state') of evaluate(n.block, n.state):     # folds const ops, loads from
      ctx' ← key value if B' holds spec.key, else n.ctx            # constant data, region accesses;
      t ← find(B', ctx', shape(state'))                            # refines state' on branch edges
          ?? (copies(B', ctx') < limit(ctx', B', leaders) ? new node : the general node of (B', ctx'))
      if join(t.state, state') changed t.state: push(work, t)
  return the nodes

emit(nodes):
  for n in reverse postorder:
    block(n) ← params for n's dyn values (none if one edge enters n)
    evaluate(n.block, n.state) again, emitting each dyn op; each edge passes the target's dyn values
```

`limit` is `split` inside a key value, 1 at a leader, and unbounded before the first marker (section 3.4).

Splitting the computation this way means phase 2 never has to revise a block it already emitted, which is what makes
a one-pass specializer complicated: when a loop's back edge reaches its header, the header's state becomes more
general, and every block after it would have to be emitted again. Phase 1 settles all of that on states without code.

### 3.3 Merges are block parameters, then trivial ones go

Every `dyn` *value* of a node's entry state becomes a parameter, even when every edge into the node passes the same
value; slots that hold one value share one parameter (section 3.6). A node that exactly one edge enters gets no
parameters at all: its one predecessor dominates it, so it uses that edge's values directly, and the nodes are filled
in reverse postorder so the predecessor is emitted first. That matters for facts: a condition computed on the way into
such a node stays the value it was, not a parameter that hides its definition. mid's `simplify` already removes "block parameters every edge gives the same value"; that is Braun et al.'s
removal of trivial phis, and running it after the pass gives the explainer's SSA. The pass does not try to avoid the
parameters itself: phase 2 would need to know all of a node's incoming edges before emitting it, which is the
revision problem again.

### 3.4 The specialization key, splitting, and termination

The key is what makes the pass finish. Without it, the walk would follow the interpreter's own loop forever: every
iteration is a new path. With it, all paths that reach the marker block with the same key value enter the same node,
and its state is the join of theirs. The bytecode program's loop becomes a loop of nodes: `JMP 4` reaches the node
(loop header, pc = 4) that exists already, and the edge goes there.

Before the first marker (the interpreter's prologue) there is no key, and a loop there with a constant trip count
(QuickJS clears `arg_buf`, `var_buf` and `var_refs` with such loops; the toy clears its stack) must unroll completely,
or its counter would join into a dynamic value and the next address into a region would not be constant. So the
prologue splits without the `split` limit; `maxCopies` still bounds it.

The number of nodes is bounded as follows. For each key value *k* and interpreter block *B*, there are at most
`split + 1` nodes (below). Key values are the constants the marker sees; for an interpreter that keys on `pc` and
reads its instructions from a declared constant range, they are the pcs the bytecode can reach, a finite set. Each
node's state changes at most once per slot. So phase 1 ends after a number of steps bounded by
(key values × blocks × (split + 1) × slots). A key value that is not a constant at the marker, or more than
`maxCopies` nodes, stops the specialization of that call: the call is left alone and the reason reported.

*Splitting.* Joining every path at every block loses what one path knows. In the toy with tagged values (section 5),
the `LT` handler has an integer path, which pushes a value whose tag is the constant INT, and a slow path, which pushes
whatever the runtime returned. If both paths join before the `JZ` that follows, the tag `JZ` tests is a block
parameter, and the test stays. So inside one key value the pass keeps paths apart when their constants differ: at a
block, a path whose state has the same constants (the same *shape*: the same `const` and `ptr` slots, the same `dyn`
positions) as an existing node of that (block, key) enters it; a path with a new shape gets a node of its own, up to
`split` of them; further paths join one general node of that (block, key).

At the marker, splitting is allowed only for key values that are not *leaders*. A leader is a key value reached from
two or more key values, or the first one: a loop header or a jump target of the bytecode. Joining there is what keeps
the bytecode's loop a loop. Splitting at a leader would make one copy of the header with `i = 0`, then one with
`i = 1`, up to `split` copies of the loop: an accidental unrolling. The leaders are found by a first run of phase 1
that joins at every marker (and still splits inside a key value), which gives the graph of key values.

### 3.5 Branch conditions refine the state

When the pass emits a branch on a `dyn` condition, each successor edge knows one more thing. Three kinds are used:

- *Equalities.* If the condition is `eqz x`, `eq x, c` or `ne x, c` with `c` a constant, then on the edge where
  `x = c` every slot holding `x`'s token (or, in phase 2, the emitted value) becomes `const(c)`. This happens in both
  phases, since it changes shapes. A tag tested equal to INT is then a constant on that path, and the next handler's
  tag test on the same value folds during specialization.
- *Zero and not zero.* On the edge a branch takes when its condition is zero, the condition's value becomes
  `const(0)`; on the other, the value is marked *non-zero*. A later test of the same value against zero then folds
  during specialization. In the tagged toy this removes an infeasible path: `slow_lt` ran because `i`'s tag was not
  INT, and a second test of that tag in the next handler can no longer take the integer path.
- *Orders.* If the condition is a signed comparison of two `i32` values `x`, `y`, the edge on which it
  holds bounds both: `x < y` gives `x ≤ MAX−1` and `y ≥ MIN+1`, and a constant `y` gives `x ≤ y−1` directly. Phase 2
  puts a block on that edge with `x' = refine x`, attaches the range to `x'` (section 4), and replaces `x` by `x'` in
  the state the edge carries. Shapes do not change, so phase 1 ignores orders. Unsigned comparisons attach no fact yet.

### 3.6 Which slots hold the same value

A local copied onto the operand stack (`LOADL`) is one value in two slots; a branch on the stack copy proves the
same thing about the local. The shape therefore numbers `dyn` slots by value (two slots with the same token are part
of the shape), a node's fresh state maps each old token to one new token, and a join gives two slots one token when
they hold one value on both sides. Without this, each node entry made every slot a value of its own, and the tagged
toy kept testing `i`'s tag after the `LT` handler had tested its copy.

### 3.7 Calls, frames and what stays memory

A call in the interpreter is emitted as a call. When an argument is the address of a region (`ptr(r, off)`), the
region must exist in memory for the call, so the pass *materializes* it on that path: a `frame.enter` and a
`stack.slot` of the region's size, a store of each entry the state knows (constants and dynamic values), the call with
the slot's address plus `off`, then a load of each of those entries back as a new dynamic value (the callee may have
written any of them), and `frame.leave`. The region stays abstract before and after the call. The toy's `NEG` handler
(`neg_at(&stack[sp-1])`) exercises it; QuickJS's slow paths (`js_add_slow(ctx, sp)`) are the same shape. The frame
slot lives only for the call, which is right for a callee that does not keep the address. A region that holds an
address is refused at such a call, and so is a *store* of a region's address into memory (`sf->cur_sp = sp`): that
needs a home slot for the region for the whole function (section 9.6, R6). Only the entries the state knows are written
and read back: bytes of the region the callee writes for the first time stay unknown, and a later load of them refuses
the specialization rather than reading a wrong value. Every materialization is counted in the
report (`materialized`).

Calls a region's address reaches therefore do not make a slot escape: the privacy analysis accepts call arguments,
as it accepts loads, stores, bulk ops and block parameters.

Before any of this, `specializeMid` inlines small and `always_inline` callees into each interpreter (the module's
inliner, limited to the interpreters as callers: `InlineOptions.callers`), so an interpreter's helpers (the toy's
`arg_of(&in)`, QuickJS's `get_u16(pc)`) are code the pass evaluates rather than calls it must emit.

`frame.enter`, and `frame.leave` of it, are emitted only if some slot of the frame is not a region. A `ret` becomes a
jump to the block after the call, with the returned values.

### 3.8 Abstract private memory, compared with scalar replacement afterwards

Two designs turn the interpreter's operand stack into SSA values. The one built keeps private memory *abstract during
specialization*: a region is a list of entries, a store at `ptr(r, off)` replaces an entry, a load reads it, and the
entries that are dynamic become block parameters in phase 2. The other would emit the stack as a real frame slot with
real loads and stores, and leave the promotion to a scalar-replacement pass (SROA, mem2reg) in `optimizeMid`.

The second needs every address into the stack to be a constant offset *after* specialization, which it is, but mid has
no such pass for frame slots yet, and a general one must prove what the specializer already knows: the specializer
computes every address as `ptr(r, off)` with a constant `off`, so it knows which accesses touch which entry without any
alias analysis. Keeping the entries abstract also lets the specializer *fold* through the stack: a tag pushed as
`const(INT)` by one handler is read as `const(INT)` by the next, and its test folds during specialization, which
scalar replacement after the fact would leave to a later `simplify` across block parameters. The cost is
materialization (section 3.7): where the region's address leaves the abstract world (a call that takes it), the pass
must write the region out and read it back, which SROA would get by leaving the slot in memory. A general slot
promotion remains a useful pass for every front end; this one does not depend on it.

## 4. Facts keyed to SSA values

### 4.1 Why attach facts to values

A check that the specializer cannot fold may still be unnecessary because of something true on the path: the
operand is an integer because the previous branch tested it, the counter is below `n` because the loop condition
said so. mid already folds checks on constants; facts let it fold them on values whose exact value is unknown but
whose properties are known.

The fact must say which value it is about. If it named a position (the third value of block B8), a pass that moves,
merges or deletes values would leave it describing whatever ends up at that position; a stale fact can then delete a
check that was needed. Attached to the SSA value itself, in a table keyed by the value, it cannot describe anything
else: if the value goes, so does the fact. A pass that replaces `v` by `w` drops `v`'s facts; `w` has only the facts
someone attached to `w`. Losing a fact costs only speed.

### 4.2 Where facts live and how passes treat them

| Event | What happens to the facts |
|---|---|
| a pass erases `v` | gone (the table holds `v` weakly; nothing reads it any more) |
| `v.replaceWith(w)` | `v`'s facts do not move to `w` (`VALUE_FACTS` has no `follows`) |
| a clone copies `v` | the copy gets `v`'s facts (the toolkit copies side tables): the copy computes the same value |
| a lowering, `legalizeMid` | `refine` becomes its operand; the facts are gone, which is correct after optimization |
| gvn merges two `refine x` | the dominated one is replaced by the dominating one, whose facts hold wherever the dominated one's uses are; the dominated one's facts are dropped |

`refine x` has `effect: 'trap'`, the effect the trapping numeric ops have: dce keeps it and licm does not hoist it,
because its fact holds only where it stands. `simplify` erases a `refine` nothing uses. gvn may merge two refines of
one value (it merges trapping ops with the same operands), which only drops facts.

Facts on values other than `refine` are allowed (a front end may know that a value loaded from a table is in a
range), and hold everywhere the value is used, since every use is dominated by the definition.

### 4.3 How folding uses them

`simplify` gets one more rule set. `rangeOf(v)` computes a signed range for an `i32` or `i64` value from: its facts; a
constant; `i64.extend_i32_s` / `_u` and `i32.wrap_i64` of a value with a range; `add` and `sub` of two values with
ranges (the exact interval, if it does not wrap); `and` with a constant mask. It looks at most a few values deep and
does not cross block parameters. With it:

- a comparison `lt_s`, `le_s`, `gt_s`, `ge_s`, `eq`, `ne` (and `eqz`) whose answer the two ranges decide folds to that
  answer;
- `i64.extend_i32_s (i32.wrap_i64 r)` folds to `r` when `r`'s range fits in an `i32` (the overflow test
  `(int)r != r` of QuickJS's `OP_add`);
- `i32.add_overflow` and friends fold to 0 when the ranges exclude overflow.

Every fold that read a fact reports it (`OptOptions.onFact`), so a test can list the facts that removed checks.

### 4.4 Worked example: the loop counter

The tagged toy (section 5) keeps a value as two words, a tag (`INT = 0`, `FLT = 1`) and a payload. `LT` tests both
tags, compares the payloads on the integer path and calls `slow_lt` otherwise; `ADD` tests both tags, adds in 64 bits
and checks that the sum fits, and calls `slow_add` otherwise. In `while (i < n) { s = s + i; i = i + 1; }`:

```text
B4:  it, ip, st, sp_, nt, np = params                 ; the locals: tag and payload of i, s, n
     c1 = i32.eqz it                                  ; LT: is i an integer?
     br c1, B4a, B4slow
B4a: c2 = i32.eqz nt                                  ; on this edge it = 0 (equality: a constant in the state)
     br c2, B4b, B4slow
B4b: c  = i32.lt_s ip, np                             ; LT's integer path; it pushes (0, c)
     br c, B8e, B17                                   ; JZ: the tag is the constant 0, so only the payload is tested
B8e: ip' = refine ip      facts: range [MIN, MAX-1]   ; the order: ip < np on this edge
     jump B8(...)
B8:  ...                                              ; ADD s + i: s's tag is unknown, its checks stay
     r   = i64.add (i64.extend_i32_s ip'), 1          ; ADD i + 1: both tags are constants (i: equality, 1: CONST)
     w   = i64.extend_i32_s (i32.wrap_i64 r)
     ovf = i64.ne w, r                                ; rangeOf(r) = [MIN+1, MAX]: w folds to r, ovf to 0
     br ovf, Bslow, Bdone                             ; becomes a jump to Bdone
```

The block listing is a sketch of the path, not compiler output (that is in `sources/02-tagged-ir-3-optimized.txt`). What
remains of `i = i + 1` is an `i64.add` and an `i32.wrap_i64`; mid does not narrow the pair to one 32-bit add. The tag
tests of `i` disappear during
specialization, from an equality; the overflow test disappears in `simplify`, from the range fact on `ip'`.

### 4.5 Constant objects (design only)

The user asked that "functions who exist at build time can also be folded as constants". The fact for it is
`object: { sym, how }`: the value is the address of the static object `sym`. It has two sources:

- *Proven*: the value is loaded from constant memory (a range `spec.const` declared), whose bytes are a relocated
  address of `sym`; or it is a `const` binding's value; or a scan of the module shows nothing stores to the location
  it is loaded from. A proven object fact is in fact a constant (`global.addr sym`), and the specializer uses it as
  one: the abstract value is `const`, and loads from inside `sym` at constant offsets fold when `sym` is constant data.
- *Guarded*: the interpreter compares the value with the expected object's address, and branches. On the success edge
  the specializer emits `x' = refine x` with `object: { sym, how: 'guarded' }` (the same mechanism as the order facts
  of section 3.5, on an equality with a `global.addr`), and the abstract state holds `const(global.addr sym)` for `x`
  on that path. The other edge keeps the generic path.

The consumer is the interpreter's call handler: when the callee is a constant object that is a function with
bytecode the pass may specialize, the handler's dispatch folds to a direct call of that function's stub, and mid's
inliner may then inline it. For QuickJS this is `OP_call` on a closure loaded from a constant global binding, guarded
by an identity check on the `JSFunctionBytecode` pointer.

## 5. The tagged toy (step 2)

Values are pairs `(tag, payload)` of `int`s in two parallel arrays of the stack and locals. Integers have tag 0,
floats tag 1 with the payload a `float`'s bits. The runtime calls `slow_add(at, av, bt, bv)` and `slow_lt(...)`
return the payload and leave the result's tag in a global, so no region's address reaches a call (section 3.7).
`sum(n)` for `n` up to 65 536 stays in integers (65 535 · 65 536 / 2 = 2 147 450 880); above, `s` overflows into floats,
so the slow path is exercised by the native runs (`n` = 65 537 and 100 000).

## 6. Checking each copy

### 6.1 What is checked

Every piece of specialized code has an exact reference. The copy for context *k* (a node at the marker block, and the
nodes and edge blocks it reaches before it reaches the next marker node or returns) must compute what the
interpreter computes when it runs one turn of its dispatch loop from the marker with `pc = k` and the state the node's
entry assumes. The check runs both on the same inputs and compares the results:

1. Make a concrete state from the node's abstract entry state: each `const` slot its constant; each `dyn` slot a
   generated value, the same one given to the copy's block parameter; each region at a scratch address with its
   entries written there; constant memory from the module's data.
2. Run the interpreter's mid from the marker block on that state, with the toolkit's evaluation (each op's `eval`
   and `control`), until it reaches the marker block again or returns.
3. Run the specialized blocks from the node's block on the parameters, with the same evaluation, until an edge leaves
   the copy or it returns.
4. Compare: the same exit (return, or the marker with the same key value as the target node's); every slot of the
   target node's entry state equal to the interpreter's value or memory at that slot (a `const` slot to its constant,
   a `dyn` slot to the edge argument); the same calls with the same arguments, the same trap or none.

A mismatch names the key value, the node and the slot. Two refinements make the comparison exact rather than strict:
where the interpreter's run is undefined (a `UBError`, such as C's signed overflow on the `nsw` add of `ADD`), any
behaviour of the copy is right, and a POISON value of the interpreter matches any value of the copy; and a value the
copy's entry state marks non-zero is never generated as zero. The check runs on the specializer's output before the
optimizer, because after it the copies are no longer separate; the optimizer's own correctness is the toolkit's
existing differential tests and the end-to-end run.

### 6.2 Inputs: exhaustive on boundaries, then random; no SMT solver

The toolkit has no runtime dependencies, and an SMT solver (z3 through a WebAssembly build, or a process) would be
the first. The spike therefore does not prove copies equal; it tests them. For each copy, the generated inputs are
the product of a boundary set per `dyn` slot (values around 0, MIN and MAX of its type; tags get no set of their own)
when the product has at most 4 096 states, then 256 random states. For handlers of integer arithmetic
and control flow this exercises every branch of the toy's handlers; it is not a proof.

*What the check does not cover.* A direct call of a function in the module is run on both sides and compared. A call of an
import, or a `call_indirect`, cannot run inside the check: both sides stop there with the same error, which counts as
agreement, so whatever follows such a call in that copy is not compared. The toys have neither; QuickJS has both.

An SMT check is a later, optional tool: the copy and the handler are both mid, so a translation of mid's integer ops to
SMT-LIB bit-vector terms (one function per op, as `numeric.ts` has one eval per op) lets a script outside the
toolkit's runtime (in `tools/`) ask z3 whether they differ. It belongs in a ticket of its own.

### 6.3 Validating the facts that removed checks

Each range fact on a `refine` can be validated in two ways. The spike's tests use the first on both toys:

- *Its derivation.* A `refine` the specializer made records the condition and edge it came from. The validator
  samples values of the condition's operands (the boundary set and random values), keeps those for which the
  condition takes that edge, evaluating the condition with mid's own evals, and checks that the claimed range holds
  for each. This shares no code with the derivation.
- *Its use at run time.* `assertFacts(fn)` makes a copy of a function in which each value with a fact is followed by
  a test of the fact that branches to `unreachable` when it fails, so a false fact traps. So far only a unit test
  (`packages/mid/test/values.test.ts`) uses it; the toys have not been run with it.

## 7. Compatibility

Breaks are allowed when they make the design cleaner ("we can break any backwards compatibility that would make the
design more elegant", the user), with no shims. This design needs few:

- mid gains the ops `spec.key`, `spec.const`, `spec.private` and `refine`. Every consumer of mid that switches on op
  names sees new names: `legalizeMid` replaces `refine` by its operand, and markers never survive `specializeMid`.
  `serial.ts` writes any op by name, so mid text carries them.
- `OptOptions` gains `onFact`, `InlineOptions` gains `callers`. `simplify`'s new folds fire only where a fact exists.
- `removeRedundantParams` now also merges two block parameters that every edge gives the same value. This applies to every
  program, not only specialized ones, and is the reason the gate ran the C corpora and real-world programs (section 10).
- ctk-c runs `specializeMid` on every program (a scan for markers when there are none) and gains `-fno-specialize`.

## 8. Alternatives considered

| Alternative | Why not |
|---|---|
| A front end that translates QuickJS bytecode to mid, one rule per opcode | It restates QuickJS's ~250 handlers and drifts from them; it serves QuickJS only. The specializer reuses the handlers ctk-c already compiles, and serves Lua and MicroPython with annotations. |
| One-pass online specialization (weval's structure) | Emitting while states still change forces re-emission of blocks after a loop header generalizes. Two phases (states without code, then code) are simpler to get right, at the cost of evaluating each block twice. |
| Phis only where incoming values differ | Requires knowing every incoming edge before emitting a block. Parameters everywhere plus `simplify`'s trivial-parameter removal gives the same result. |
| Scalar replacement after specialization, by a general SROA/mem2reg pass on frame slots | mid has no such pass; writing one for arbitrary slots is a larger job, and the specializer already knows every address as `ptr(r, off)`. The design keeps memory abstract during specialization instead, and a general slot promotion stays a separate improvement for all front ends. |
| Facts as op attributes, like `nsw` | An attribute belongs to the op, not to a value on one path; it cannot say "on this edge, `i < n`". A side table keyed by value plus `refine` says both. |
| Facts keyed by position (block, index), as a section in a file | Positions shift when passes run; a stale fact deletes a needed check. |
| `refine` without an effect | licm would hoist it out of the branch that proves its fact. |
| Specializing into a new function | Needs a new function index, a type, and the module description updated; a call-site specialization needs none, and a stub function per bytecode gives the same result when one is wanted. |
| Key on (pc, stack depth) always | Not needed when the depth is a function of the pc, which the pass checks: a depth that differs between paths makes `sp` a `dyn` slot, and the first address computed from it stops the specialization with that pc named. |
| An SMT solver as a dependency | The toolkit has none and runs under QuickJS on an ESP32-P4; a test-based check in TypeScript, plus an optional external proof script later. |

## 9. What the spike shows, and what QuickJS will need

### 9.1 Step 1: the toy

ctk-c compiles `apps/c/test/specialize/toy.c`; `specializeMid` replaces the call in `sum` (85 nodes, 19 key values,
one leader: pc 4; 62 nodes before the toy gained its stack-clearing loop). mid's optimizer leaves the explainer's SSA.
The pass made two refines on the `i < n` edge; the one of `n` was unused and is gone:

```text
fn sum(%0) {
  entry:
    %14 = i32.const 0
    jump run.loop4.k4.n34(%14, %14)
  run.loop4.k4.n34:                  ; pc 4, the loop header: i, s
    %7 = arg
    %10 = arg
    %19 = i32.lt_s %7, %0
    br %19, run.case13.k7.n144.e1(), entry.spec()
  entry.spec:
    ret %10
  run.case13.k7.n144.e1:             ; the edge of JZ at pc 7 where i < n
    %20 = refine %7                  ; fact: range [MIN, MAX-1]
    %22 = i32.add %10, %20, nsw=true
    %23 = i32.const 1
    %24 = i32.add %20, %23, nsw=true
    jump run.loop4.k4.n34(%24, %22)
}
```

`legalizeMid` replaces the refine by `%7`. `negsum`, the same loop followed by `NEG`, takes 88 nodes and 20 key values,
with one materialization: 16 stores, the call of `neg_at`, one load. Both run with the interpreter's outputs on mid's
interpreter (the test) and natively, hosted on wasi-libc (`scripts/04-native-and-callgrind.sh`). All copies pass the
per-copy check: 19 for `sum` (29 984 states) and 20 for `negsum` (30 240 states). The check can fail: the test turns one
add of the specialized code into a subtraction, and the check names the copy. The IR before, right after and at the end
is in `sources/02-*`, the check's output in `sources/03-*`; `scripts/06-record-ir-and-checks.sh` regenerates them.

### 9.2 Step 2: the tagged toy and the facts

`apps/c/test/specialize/tagged.c` specializes in 170 nodes into 42 copies, all of which pass (53 792 states). The integer path of
the optimized loop is: the tag test of `i` (the loop header joins the integer and float paths, so it stays), `i < n`,
a refine of `i` on the edge, the tag test of `s`, `s + i` with its overflow test, and `i + 1` as `i64.add (extend_s i'), 1`
with no tag test and no overflow test. The tag tests of `i` in `ADD i + 1` fold during specialization (equalities);
the overflow test folds in `simplify` from the range fact `[MIN, MAX−1]` on `i'`, and `simplify`
reports the fold with the refine it read. `checkFacts` validates both refines on 4 154 samples that take their edge.
Outputs are equal with and without the specializer, natively, including the overflow into floats
(`sum(65537) = 2147516416.0 (float)`).

### 9.3 Instruction counts

callgrind on the laptop, native x86-64, hosted; `N` runs of `sum(60000)`, 6 000 050 loop iterations at N = 100;
per iteration = (count at N = 100 − count at N = 0) / 6 000 050:

| | interpreted (`-fno-specialize`) | specialized | ratio |
|---|---|---|---|
| toy | 213.0 | 4.0 | 53× |
| tagged toy | 337.0 | 19.0 | 17.7× |

The optimized IR of the toy's loop has a compare, a branch and two adds, which matches 4 instructions. The tagged toy's
loop has two tag tests, the compare, the overflow test of `s + i` with its 64-bit arithmetic, and four loop values; the
19 were counted, not attributed instruction by instruction. These are counts, not times, and they are counts for toys whose handlers are a few instructions; an interpreter
whose handlers call the runtime gains less (section 8 of the explainer).

### 9.4 What the spike changed in the design

- Joining at every block lost the constants that branches inside one handler produce (`JZ`'s `pc`): paths split inside
  a key value, and join only at leaders. Leaders are found by a first run.
- Copies made for an earlier state of a context used the split budget: interior nodes are keyed by the version of
  their context's state.
- A local and its copy on the stack must stay one value (section 3.6), and a node one edge enters takes that edge's
  values (section 3.3); both were needed before any fact reached the counter's add.
- `simplify` gained two general rules: two block parameters every edge gives the same value are one; a parameter that
  is a value on some edges and a refine of it on others is the value.

### 9.5 Assessment: going on to QuickJS's `JS_CallInternal`

**Go, for the integer subset.** Three things come first: bytecode as static data (item 1), no private address stored to
memory (item 2), and tags the pass can follow (item 3). The mechanism works end to end on an interpreter
compiled by ctk-c, terminates by construction, passed the per-copy check on every copy, and the facts channel removes the checks it was
built to remove. The toys say little about speed on QuickJS, whose handlers mostly call its runtime; the first
QuickJS measurement (callgrind per bytecode instruction, interpreted against specialized) is the number that decides
how far to go. The obstacles, in the order CTK-JS-020 will meet them:

1. **Bytecode that is not static data.** QuickJS's `JSFunctionBytecode` and its `byte_code_buf` are built on the heap
   by the parser or `JS_ReadObject`, and atom operands are remapped to the running runtime's atoms. The pass folds
   only loads from data the module holds. CTK-JS-020 needs a build-time snapshot: run QuickJS's compiler at build
   time and emit each function's bytecode, header and constant pool as static C data with atoms fixed (weval gets the
   same effect from Wizer's snapshot of an initialized Wasm instance), plus a stub per function that calls
   `JS_CallInternal` with that address.
2. **`sp` escapes.** `JS_CallInternal` stores `sp` into its frame record (`sf->cur_sp`) and passes `sp` to every slow
   path (`js_add_slow(ctx, sp)` and dozens more). The pass now materializes a region around a call that takes its
   address (§3.7, built after CTK-JS-020's guide asked for it: R5), and still refuses the store into `sf` (R6), which
   needs a home slot for the region for the whole function.
3. **NaN-boxed values.** On wasm32 QuickJS packs a `JSValue` into a `uint64_t` (`JS_NAN_BOXING`); the tag test is
   `(int)(v >> 32) == JS_TAG_INT`, a test of a value derived from the slot, not of the slot. The equality refinement
   then makes the derived value constant and teaches nothing about the slot. Either the pass gains known-bits facts
   (`bits` in `ValueFacts`, design only so far: the high half of `v` known on that edge) or CTK-JS-020 builds the
   specialized QuickJS with the two-word `JSValue` (the toy's representation, which works today).
4. **Computed gotos.** With `DIRECT_DISPATCH`, dispatch is `goto *dispatch_table[opcode]`. ctk-c lowers labels as
   values to a switch over label indices; the table is static, so `ctk_assume_constant(dispatch_table, …)` makes the
   load constant and the switch folds. Starting with the switch form (`DIRECT_DISPATCH 0`) removes the question.
5. **`goto exception`.** The handler walks the operand stack down to a catch marker. With `sp` constant per pc and
   the markers pushed by `OP_catch` constant, the walk unrolls during specialization; but every other slot's tag is
   dynamic, so each slot below adds a test unless a fact says no ordinary value has the catch tag. Expect code size
   per throwing instruction; consider an annotation that gives the pass each pc's catch target.
6. **Frame setup.** The prologue's loops that fill `var_buf` and `var_refs` up to constant counts now unroll (R11,
   §3.4). The copy of `argc` arguments into `arg_buf` has a dynamic trip count: an address into a region the pass
   cannot keep constant. Either key the stub on `argc` (a stub per arity, the simplest) or materialize `arg_buf` on
   that path.
7. **Generators and async functions** resume at a saved `pc`: the key is dynamic at entry but one of the known resume
   points. The pass needs a way to say so (a dispatch on the resume pc over the yield points of the bytecode), or
   such functions stay interpreted at first.
8. **Calls between JavaScript functions** go back into `JS_CallInternal` with a callee known only at run time: they
   stay calls of the interpreter. The constant-object facts (section 4.5) turn a call of a known function into a
   direct call of its stub; without them, compiled code calls interpreted code.
9. **Size.** `JS_CallInternal` is large; every bytecode instruction becomes a copy of its handler's specialized body
   (with `split` copies of blocks where paths differ). The report's node counts and the emitted block counts per
   function are the numbers to watch; `maxCopies` bounds them.

**What CTK-JS-020 needs from this pass, to line the tickets up** (section 9.6 maps its R0–R11): (1) materialization
of regions at calls (item 2: built, §3.7) and at stores of a region's address (R6: not yet); (2) a pointer-valued key (`pc` is a `const uint8_t *`:
supported, a constant pointer is a key value) and `ctk_assume_private` on an `alloca`d buffer (a dynamic
address is meant to become a region); (3) known-bits facts if NaN boxing stays (item 3); (4) constant-object facts, proven and
guarded (section 4.5), for calls; (5) a resume-point key for generators (item 7). The pointer-valued key and the call half
of (1) work here; `alloca` buffers need CTK-JS-020's fix (section 9.6); the rest is not built.

### 9.6 CTK-JS-020's requirements R0–R11

CTK-JS-020's guide (§5.7, on its branch) lists what it needs from this pass. "Meets" below means: built here and exercised
by the toys. Running the pass on QuickJS itself, on its own branch, CTK-JS-020 then found four gaps the toys had not
shown, and fixed them there (commit 0253e0c). Those fixes are **not** in this ticket's pull request:

- R0: the inliner kept its limit of 4 000 values per caller, and QuickJS's interpreter is larger, so no helper was inlined.
- R4: `spec.private` on `alloca` memory made a new region at every evaluation of its node, so phase 2 looked for a region
  phase 1 had not recorded, and specialization failed with an internal error.
- Two addresses into one region could not be compared or subtracted (`while (sp > stack_buf)`).
- A value stored as `f64` and loaded as `i64` (the NaN-boxing union) was refused.

With them, its commit 3c075bd reports `sum(1000000)` in QuickJS at 497.7 M instructions interpreted and 198.9 M
specialized, a factor of 2.5. That is CTK-JS-020's measurement, not one made here.

Where each requirement stands in this ticket's code:

| # | need | status | how, or why not |
|---|---|---|---|
| R0 | helpers inlined before specialization | meets on the toy; **not for QuickJS's size** (fixed in CTK-JS-020) | `specializeMid` runs the inliner on the interpreters first (`opts.inline`, `InlineOptions.callers`); the toy's `arg_of(&in)` is inlined, then folded |
| R1 | the intrinsics and `<ctk/specialize.h>` | meets | §0.1 |
| R2 | a call site with the `global.addr` of a constant image | meets | §0.2; the toys |
| R3 | `spec.const` over a static struct, loads through constant pointers read from it | meets | a load from a declared range is a constant, a constant pointer's loads fold too; exercised by the toys' `code` only |
| R4 | `spec.private` over `alloca` memory | **does not meet** (fixed in CTK-JS-020) | written, but no toy uses `alloca`, and QuickJS showed it broken (above) |
| R5 | materialization at a call that takes a region's address | **meets** | §3.7: a frame slot for the call, entries written before and read back after; the toy's `NEG` |
| R6 | a store of a region's address into memory | will meet | needs a home slot for the region for the whole function, entries written back before every call and read back after; the spike refuses the store. CTK-JS-020 avoids the need for now: its patch keeps the pointers out of the frame record |
| R7 | tag facts on NaN-boxed `i64`s | will meet, or avoid | `bits` facts (§0.3), plus an equality refinement through `wrap(shr_u(v, 32))`; or build the specialized QuickJS with the two-word `JSValue`, which works today |
| R8 | `call_indirect` with a constant index becomes a direct call | will meet | the specializer reads the table's element segments (as it reads data) and emits `call`; small, not built |
| R9 | budgets and a report | meets in part | `maxCopies`, `split`; the report has nodes, key values, leaders, refusals with reasons, refines and `materialized` per call; per-call emitted block counts come from `nodes` |
| R10 | a differential per-copy check on handlers that call the runtime | meets in part | `checkCopies` runs the module's own functions on both sides and compares the calls, but nothing after an import or a `call_indirect` (§6.2); an argument that is a region's address matches the copy's frame slot when the region's bytes at the call are the same |
| R11 | constant-trip loops in the prologue unrolled | **meets** | §3.4: no split limit before the first marker; the toy's prologue clears its 16-word stack |

The constant-object facts (§4.5) and a resume-point key for generators (§9.5 item 7) are the two pieces CTK-JS-020's
later phases need that no row above covers.

## 10. Tests and the gate

The tests that cover the pass are ordinary workspace tests, so the repository's gate configuration selects them
without a ticket script (no `gate/` folder in this ticket, nothing linked):

| test | what it checks | time |
|---|---|---|
| `packages/mid/test/values.test.ts` | facts fold the overflow test and are reported; no fact, no fold; facts do not follow `replaceWith`; `rangeOf` through refine and extends; `assertFacts` traps; `legalizeMid` drops refine; duplicate parameters merge | under 1 s |
| `apps/c/test/specialize.test.ts` | the toy: outputs equal to `-fno-specialize`, the shape of `sum`, `negsum`'s one materialization, every copy checked; a mutated copy is named by the check; the tagged toy: outputs, refines, facts validated, `onFact` folds, one 64-bit equality left | about 20 s |

Both run with `TK_CHECKS` off and on inside `npm test` of their workspace. Native outputs and instruction counts come
from the ticket's `scripts/04-native-and-callgrind.sh` (laptop, reported, not gated).

The user asked for minimal testing ("minimize testing to what is exactly necessary"), so there is one verdict, on the final
code, native only. `scripts/07-gate-checkpoint.sh` sends it:

| request | commit | result |
|---|---|---|
| r4332 | 5273eb7 | cancelled after 32 s: CTK-JS-020's requirements were about to change the pass |
| r4412 | 8d9c67d | the whole checkpoint, cancelled after 52 min to narrow it; 1 092 of 3 999 items had run, none failed |
| **r4512** | fcc0ed4 | **PASS** after 30.7 min, narrowed: 2 939 required items, 2 812 passed, 127 known failures the suites allow |

r4512 covers the tests and type-checks of `packages/mid` and `apps/c`, the spec suite and the benchmarks' checksums on
x86-64 and AArch64, and on x86-64 c-testsuite (219 passed, 1 known failure), torture (1 518 passed, 126 known failures),
libc-test, Doom, Lua, SQLite and zstd. Commits after fcc0ed4 change only this ticket's folder.

It leaves out suites the change does reach and the full plan would run: the tests of `packages/backend`, `apps/wasm`,
`apps/js` and `apps/workbench`, the JS package ladder, the JS benchmarks and the collector's stress tests. The part of the
change that can affect them is the merging of duplicate block parameters (section 7). They run in the `pr` or `integrate`
verdict, or not before the merge if neither is sent.
