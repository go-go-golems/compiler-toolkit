---
Title: setjmp and longjmp in ctk-c
Ticket: CTK-011
Status: active
Topics:
    - compiler
    - c
    - webassembly
    - rv32
    - esp32-p4
DocType: reference
Intent: long-term
Owners: []
RelatedFiles:
    - Path: apps/c/src/codegen.ts
      Note: the may-unwind analysis (ModuleGen.unwindAnalysis), pads, setjmp sites, longjmp, landing
    - Path: apps/c/src/emit.ts
      Note: a call's unwind attribute becomes `global.get 2; br_if pad`; the five sjlj globals
    - Path: apps/c/src/sema.ts
      Note: __builtin_setjmp / __builtin_longjmp
    - Path: apps/c/src/tre.ts
      Note: relabel renames a call's unwind label in the peeled copy
    - Path: apps/c/src/opt.ts
      Note: checkTree checks that a call's pad is open
    - Path: apps/c/libc/include/setjmp.h
      Note: jmp_buf layout, the macros, the documented limits
    - Path: apps/c/libc/src/setjmp.c
      Note: longjmp, _longjmp, siglongjmp, __ctk_longjmp_lost
    - Path: apps/c/test/sjlj.test.ts
      Note: the programs on four engines, refusals, cost checks
ExternalSources:
    - https://github.com/emscripten-core/emscripten/archive/refs/tags/7.0.2.tar.gz
Summary: "How ctk-c implements setjmp/longjmp without any wasm extension: longjmp sets globals and every function returns until the setjmp's frame, which jumps to the setjmp site in its basic-block dispatch."
LastUpdated: 2026-12-06T12:00:00-05:00
WhatFor: "Understanding, reviewing and extending ctk-c's setjmp/longjmp; knowing its costs and limits."
WhenToUse: "Before changing codegen's call lowering, the basic-block scheme, an optimizer pass that moves calls or labels, or the RV32/x86-64 backends' handling of globals."
---

# setjmp and longjmp in ctk-c

## Goal

C's `setjmp` saves "where we are" and `longjmp` returns there from any depth, abandoning the frames in between. Lua
raises every error that way, and many C libraries recover from errors that way. WebAssembly has no way to save or
restore its own call stack, and ctk-c's modules must run unchanged on four engines (apps/wasm's interpreter, its
x86-64 and RV32 backends, and wazero) that implement only WebAssembly 2.0 — no exception handling, no stack
switching. This document describes how ctk-c does it with ordinary instructions, what it costs, and where it stops.

## The mechanism: unwinding by returning

A `longjmp` does not jump. It records where it wants to go in five globals and **returns**. Every function between it
and the `setjmp` sees, right after the call that returned, that an unwinding is under way and returns too. The
function that called `setjmp` recognizes itself as the target and, instead of returning, jumps to the code right
after its `setjmp` call. That function is compiled in the basic-block scheme (a `loop` around a `br_table` on a state
local, ctk-c's lowering for `goto`), so "jump to the code after the setjmp" is "set the state, branch to the loop".

### The globals (only in a module that uses setjmp or longjmp)

| index | name | meaning |
|--:|---|---|
| 0 | `__stack_pointer` | the shadow stack pointer (always present) |
| 1 | `__heap_base` | (always present) |
| 2 | `$jtok` | the unwinding's target: the token of the setjmp's activation; 0 = not unwinding, -1 = no target |
| 3 | `$jsite` | the setjmp site to resume at (a block index in the target's dispatch) |
| 4 | `$jval` | the value setjmp returns the second time (never 0) |
| 5 | `$jsp` | the shadow stack pointer to restore (the value at the setjmp) |
| 6 | `$jctr` | the activation counter: each call of a function containing setjmp takes the next token |

### `jmp_buf`

16 bytes, alignment 4 (`setjmp.h`): `{ token, site, sp, reserved }` — the activation's token, the site's index, the
stack pointer at the setjmp. A `jmp_buf` filled by one activation never matches another: tokens are never reused
(up to 2^32 activations of functions with setjmp).

### setjmp

`setjmp(env)` is the builtin `__builtin_setjmp` (a macro in `setjmp.h`, also for `_setjmp` and `sigsetjmp`). A function
containing one:

- takes a token in its prologue: `$tok = ++$jctr`;
- at the site, stores `$tok`, the site number and `__stack_pointer` into `env`, sets the local `$sjv = 0`, and **ends
  its basic block**; the next block (the landing block) begins with the rest of the statement, which reads `$sjv` as
  the setjmp's value. The first time, control falls through into it with `$sjv = 0`; after a longjmp it is entered
  from the landing code with `$sjv = $jval`.

### longjmp

`longjmp(env, v)` (the library's function, `libc/src/setjmp.c`, is `__builtin_longjmp(env, v)`) sets
`$jsite = env.site`, `$jsp = env.sp`, `$jval = v ? v : 1`, `$jtok = env.token ? env.token : -1`, and branches to its
function's pad, which returns.

### The pad and the landing

Each function with at least one call that may unwind has one **pad**: a block around the body, after which the
unwinding code stands. Each such call is followed by `global.get $jtok; br_if $pad`.

- In a function without setjmp the pad returns (a zero of the result type; the value is never used).
- In a function with setjmp the pad is inside the dispatch loop: if `$jtok == $tok` it **lands**: `$sjv = $jval`,
  `__stack_pointer = $jsp` (this frees what `alloca` and the callee frames took after the setjmp), `$jtok = 0`,
  `state = $jsite`, `br $loop`. Otherwise it returns like any other function.
- In an entry point (an exported function that nothing calls and whose address is not taken: `_start`) the pad
  clears `$jtok`, calls `__ctk_longjmp_lost` (message on stderr, `abort()`, exit 134) and traps: a longjmp reached the
  top without finding its setjmp's frame.

## The may-unwind analysis

Testing the flag after every call would cost every program. ctk-c links the whole program before generating code, so
it knows every call (`ModuleGen.unwindAnalysis`, run once over the reached functions):

1. A function may unwind if it contains a `longjmp` builtin, or makes a direct call to a function that may unwind, or
   makes an indirect call whose wasm signature is the signature of some address-taken function that may unwind.
2. This is a fixpoint over the call graph (recursion included).
3. Only calls to functions that may unwind get the test; a function with no such call gets no pad. A program in which
   nothing reaches a longjmp gets no globals, no tests, no token prologue: its module is the module it was before
   setjmp/longjmp existed. (The 13 benchmarks, the c-testsuite and the GCC torture programs without setjmp were
   checked byte-identical, CTK-011 diary 03 Step 3.)

Host imports (WASI) never call back into the program, so they never unwind. A setjmp without any longjmp in the
program still makes the function use the basic-block scheme and the token (cheap, and rare).

## The code, before and after

```c
#include <setjmp.h>
static jmp_buf b;
static void thrower(int x) { if (x > 3) longjmp(b, x); }
static int middle(int x) { thrower(x); return x + 1; }
int main(int argc, char **argv) {
  int r = setjmp(b);
  if (r) return r;
  return middle(argc);
}
```

`middle` with `thrower` calling `exit` instead (no longjmp anywhere), and as it is (`ctk-c --wat`):

```wat
;; no longjmp in the program               ;; with longjmp
(func $middle (param i32) (result i32)      (func $middle (param i32) (result i32)
  local.get 0                                 block                 ;; the pad
  call $thrower                                 local.get 0
  local.get 0                                   call $thrower
  i32.const 1                                   global.get 2        ;; $jtok
  i32.add                                       br_if 0             ;; unwinding: to the pad
  return)                                       local.get 0
                                                i32.const 1
                                                i32.add
                                                return
                                              end
                                              i32.const 0           ;; the pad: return
                                              return)
```

`main` (the setjmp's function): the prologue `global.get 6; i32.const 1; i32.add; local.tee $tok; global.set 6`; in
block 0 the site `env.token = $tok; env.site = 1; env.sp = global.get 0; $sjv = 0`, falling into block 1 (the
landing block: `r = $sjv; if (r) return r;`), block 2 calls `middle` with the test; after the dispatch loop's blocks:

```wat
global.get 2  local.get $tok  i32.eq
if
  global.get 4  local.set $sjv        ;; setjmp's second value
  global.get 5  global.set 0          ;; the stack pointer at the setjmp
  i32.const 0   global.set 2          ;; no longer unwinding
  global.get 3  local.set $state      ;; the site
  br $loop
end
i32.const 0  return                   ;; not ours: keep unwinding
```

On RV32 (apps/wasm's backend) the test is two instructions after the call: `lw a0, 60(s9)` (the global, through the
context register) and `bnez a0, pad`.

## Where setjmp may stand

C11 7.13.1.1 allows setjmp only as an entire controlling expression of `if`/`switch`/`while`/`do`/`for`, as an operand
of `!` or of a comparison with an integer constant (itself such an expression), or as an expression statement. ctk-c
accepts these and more: setjmp may stand anywhere in a statement **where it is evaluated before everything else** —
`x = setjmp(b);`, `int x = setjmp(b);`, `return setjmp(b);`, `f(setjmp(b))`, `setjmp(b) && f()`, `a[i] = setjmp(b)`
(C leaves the order of the operands of `=` and of a call unspecified, so evaluating setjmp first is allowed). It
refuses, with an error at the setjmp:

- setjmp after something else that must be evaluated first: the right operand of `&&`, `||` or a comma, an arm of
  `?:`, inside a statement expression: "setjmp is not supported here: it must be evaluated before the rest of its
  statement (C11 7.13.1.1), not after `&&`, `||` or a comma, in an arm of `?:` or in a statement expression";
- two setjmp calls in one statement;
- an argument that is not a pointer ("the argument of setjmp must be a jmp_buf (a pointer)").

In a `while` or `for` condition and a `do … while` condition the setjmp is part of the loop's head, so each iteration
calls it again.

## Costs

| program | cost |
|---|---|
| no longjmp reachable | none: the same module as before (byte-identical) |
| a function containing setjmp | the basic-block scheme for that function (`--goto-all`'s code), a token prologue (5 instructions), 3 stores and a local per site, the landing code |
| a call to a function that may unwind | 2 wasm instructions (`global.get 2; br_if`), 2 RV32 instructions (`lw; bnez`) |
| a function with such calls | one pad (a block and a return of zero) |
| a longjmp | 4 loads/selects and 4 global stores, then one return per frame unwound, then the landing |

Measured (`scripts/24-sjlj-overhead.ts`, `callheavy.c`: fib, a tree walk through a function pointer, a small VM whose
instructions are functions; every call that can raise is tested), RV32 on the P4 cycle model, ctk-c -O1:

| build | wasm bytes | flag tests | RV32 code bytes | instret | cycles | vs the exit build |
|---|--:|--:|--:|--:|--:|--:|
| error path exits | 11034 | 0 | 30724 | 5,991,192 | 7,772,031 | |
| error path longjmps | 11672 | 18 | 31652 | 6,494,631 | 8,662,633 | +8.4% instret, +11.5% cycles |
| exits, a pcall per VM run | 11124 | 0 | 31032 | 6,064,651 | 7,857,933 | |
| longjmps, a setjmp per VM run | 11947 | 19 | 32192 | 6,734,099 | 9,017,707 | +11.0% instret, +14.8% cycles |

This program is the worst case: almost all of its time is calls to tiny functions that may raise. The overhead is
proportional to the number of calls to may-unwind functions executed.

## Limits: what C leaves undefined, and what ctk-c does

| situation | C11 | ctk-c |
|---|---|---|
| a non-volatile automatic object of the setjmp's function changed between setjmp and longjmp | indeterminate (7.13.2.1p3) | the latest value (locals are never restored); gcc/clang -O1 often give the old one |
| longjmp to a jmp_buf whose function has returned | undefined | the token matches no live frame: the unwinding reaches `_start`, which prints "longjmp: the jmp_buf's setjmp is not active (its function has returned, or setjmp was never called)" and aborts (exit 134) |
| longjmp to a jmp_buf never filled (all zero) | undefined | the same message and exit 134 (a 0 token becomes -1) |
| `longjmp(env, 0)` | setjmp returns 1 | setjmp returns 1 |
| setjmp in an unsupported position | undefined (outside 7.13.1.1's list) | a compile error, see above |
| longjmp through a host import (a callback from the host) | — | not supported: hosts here never call back |
| `sigsetjmp`/`siglongjmp` | signal mask saved/restored | the mask is ignored (no signals in WASI) |
| 2^32 activations of functions with setjmp | — | the token counter wraps; a stale jmp_buf could then match a new frame |
| a freestanding module's exported function that the program also calls | — | not an entry point: an unwinding with no target returns from it with `$jtok` set |

## How the optimizer respects it

- **The unwinding is control flow in the tree.** The test is part of the call node (`unwind` attribute), and the pad is
  an enclosing labelled block, so the passes that reason about blocks see a branch from every such call.
- **CSE** (`cse.ts`) reuses a value only within one region (a function body, `blk`, `loop` or `if` arm), and nothing
  computed inside a nested region is reused after it. The basic-block scheme nests the blocks so that each basic
  block's code follows the nested block holding its predecessors: nothing computed before a setjmp's landing block
  (which the dispatch enters after a longjmp) is reused in it. A load is never reused across a call (the callee may
  store, then longjmp), and the unwinding branch leaves the region.
- **LICM** (`licm.ts`) hoists only expressions that read locals the loop does not write and can neither trap nor have
  an effect; **SR** (`sr.ts`) rewrites addresses of an induction variable written once by `i = i + c`. Neither moves a
  call, so a loop left from the middle by an unwinding is fine (the hoisted values are dead then).
- **Inlining** (`inline.ts`) takes only straight-line leaf functions: no `call`, `call_indirect`, `global.set` or
  branch. A function that may unwind (it calls, or it sets the globals and branches to its pad) is never inlined; a
  small leaf is inlined into a function with setjmp like anywhere else.
- **TRE** (`tre.ts`) peels the first iteration of a self-recursive function and renames its labels; a call's `unwind`
  label is renamed with them (otherwise the peeled copy's calls would branch to the original's pad, and
  `checkTree` reports "unwinding pad N is not open").
- **checkTree** (`opt.ts`, `--check`) verifies after codegen and after each pass that every call's pad is an open
  label.
- Test `apps/c/test/sjlj/optimizer.c`: values cached in locals across may-unwind calls, loop-invariant expressions in
  loops around calls that longjmp, tail recursion with a longjmp at the bottom, at -O0, -O1 and `--goto-all`.

## Related

- Design: `design-doc/01-plan-real-world-c-programs-the-reproduction-script-setjmp-and-longjmp.md` (phase P2)
- Diary: `log/03-diary-setjmp.md`
- Tests: `apps/c/test/sjlj/*.c`, `apps/c/test/sjlj.test.ts`; Emscripten's tests `scripts/22-emscripten-sjlj.ts`; GCC
  torture's `scripts/23-torture-sjlj.ts`; costs `scripts/24-sjlj-overhead.ts`
