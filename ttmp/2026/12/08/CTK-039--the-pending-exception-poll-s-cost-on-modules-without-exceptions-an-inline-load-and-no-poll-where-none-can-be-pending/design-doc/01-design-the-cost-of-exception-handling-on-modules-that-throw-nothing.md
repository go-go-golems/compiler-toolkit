---
Title: 'Design: the cost of exception handling on modules that throw nothing'
Ticket: CTK-039
Status: active
Topics:
    - backend
    - performance
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "A module whose imports cannot throw tests for a pending exception only where its own throws can reach; the embedder says so at compile time, the runtime checks it at link time."
LastUpdated: 2026-12-08T18:01:21.023677314-05:00
WhatFor: ""
WhenToUse: ""
---

# Design: the cost of exception handling on modules that throw nothing

## Summary

CTK-032 lowers Wasm exceptions to control flow: after a call that can end with an exception pending, the caller tests
for one (the *poll*) and branches to its handler. Natively the poll is a call into the runtime. Which calls get one is
decided without knowing what the module will be linked to, so every `call_indirect` and every call that can reach an
import is polled, in every module, whether it uses exceptions or not. In the benchmarks' WASI programs, which throw
nothing, that is 100 million runtime calls per MicroPython run and a 1.53× slowdown.

The change: **the embedder states, when it compiles a module, that the module's imports cannot throw**
(`importsThrow: false`). The translation then polls only where the module's own `throw`, `throw_ref` or `rethrow` can
reach, so a module that has none gets no poll at all, and its code is what it was before CTK-032. The statement is
recorded in the compiled module, and **the native runtime refuses to link such a module to any function that is not a
host function**, the only functions that cannot throw. A broken statement is a link error, never a lost exception. The
default stays as it is (imports may throw), so the spec suites and any multi-module linking keep every poll.

A second, smaller cost came with the same pull request: its last commit (b9110ee) compiles tools/bench's `ours`
MicroPython builds with the manifest's GC root stores, which micropython-nothrow, a program that never collects, does
not need. **micropython-nothrow drops `-fgc-roots`** (for both compilers: the flag moves from the project to the two
programs that collect). §6 has the measurements behind both changes.

## 1. The problem, measured

The timed comparison (tools/bench on uu's reserved CPU, 5 rounds, r1379 on 9f3b7f5 against r1454 on CTK-032's final
tree): `ours` (clang's Wasm compiled by apps/wasm) 1.038 geometric mean over 39 workloads; clang, the control, 1.009;
micropython-nothrow 1.53, wikisort 1.34, chibicc 1.19, picojpeg 1.12. None of these modules has a tag or a throw
(`scripts/02-count-polls.ts`), and the kernels have no poll at all (their code is unchanged byte for byte).

The polls a run executes, counted by an `LD_PRELOAD` interposer of `ctkw_exn_pending` (`scripts/03-count-pending.c`,
one untimed `bench.ts check` run on the laptop), against the time each workload lost:

| workload | polls per run | time lost | per poll |
|---|---:|---:|---:|
| micropython-nothrow | 101,887,829 | 470 ms | 4.6 ns |
| chibicc | 18,243,561 | 87 ms | 4.8 ns |
| picojpeg | 16,573,391 | 81 ms | 4.9 ns |
| wikisort | 7,203,610 | 24 ms | 3.3 ns |
| coremark, zbench, huffbench | 268, 148, 5 | noise | |

The same cost per poll in four unrelated programs is the signature of one cause. A poll costs that much because it is
a call through the PLT into a shared library that reads a `__thread` variable (general-dynamic TLS), and because, as a
call, it clobbers every caller-saved register: the result of the call it follows, and anything else live across it,
must sit in a callee-saved register or a stack slot.

The experiment that removes the polls from modules without exception handling (an uncommitted change, timed against
9f3b7f5 and main on the same selection, close in time) is in §6.

## 2. Principles

1. **A module pays for exceptions only where one can be pending.** A module that cannot see an exception (it throws
   none and nothing it calls can throw one) runs the code it ran before exceptions existed.
2. **Never skip a test where an exception can arrive.** What the compiler cannot see, what the module will be linked
   to, is stated by whoever can see it, the embedder, and checked by the runtime when it links. A wrong statement fails
   the instantiation; it never loses an exception.
3. **The default is the general case.** Without a statement, imports may throw (the spec suites, several modules
   linked together); the statement is an embedder's opt-in.
4. **One statement, one check.** A module-wide statement with a check the runtime can make exactly, rather than a
   per-import description whose mistakes nothing would catch.

## 3. Which calls are polled

`translate.ts`'s `throwingFunctions` walks the call graph backwards from the functions that can start an exception.
The seeds become:

| seed | `importsThrow` (default) | `importsThrow: false` |
|---|---|---|
| every imported function | yes | no: a host function cannot throw |
| a function with `throw`, `throw_ref` or `rethrow` | yes | yes |
| a function with `call_indirect` or `return_call_indirect` | yes | only if *indirect calls can throw* |

and a `call_indirect` is followed by a poll exactly when indirect calls can throw. With `importsThrow: false` they can
when the module has a throw of its own (any function in its tables might reach it; a precise answer would iterate, a
refinement left for when a module that throws is timed), or when **a function reference can enter the module from
outside**: a table or a global of reference type that is imported or exported, an imported function that returns a
reference, an exported function that takes one. Through any of those, another module's function can land in a table of
this one, and the runtime cannot check a table's future contents at link time. The benchmarks' WASI programs import
only functions and export only memory, `_start` and (MicroPython) the `i32` global `__stack_pointer`
(`scripts/04-interface.ts`), so none of this applies to them.

A function that is not a seed and calls no seed is not marked, its calls are not polled and they keep no `eh`
attribute. For a module that throws nothing, under `importsThrow: false`, nothing is marked: no poll, no dispatch, no
`uncaught` block.

Tail calls need nothing new: a `return_call` to an import is not a seed when imports cannot throw, and a
`return_call_indirect` is a seed exactly as `call_indirect` is.

## 4. The interfaces

**apps/wasm, translation.** `translate(m, features, opts)` and the interpreter's `compile(bytes, features, opts)` take
`TranslateOptions` in place of their positional `unwind` boolean:

```ts
export interface TranslateOptions {
  /** false: the target has no exception handling or tail calls (RV32, the structurizer); a module using them is refused */
  unwind?: boolean;
  /** false: no import of the module can throw (natively, the runtime links only host functions to it) */
  importsThrow?: boolean;
}
```

`compileWasm(bytes, opts)` and `compileToSo(input, so, libDir, opts)` take `WasmCompileOptions`, the backend's
`CompileOptions` with `importsThrow`. The translation records the statement in the module's meta.

**packages/mid.** `ModuleMeta.importsThrow?: boolean` (absent: imports may throw): what the translation assumed, for the
backend to record.

**packages/backend.** `compileMid` passes `meta.importsThrow` to the emitter; the descriptor's `features` word gets bit
2, *imports must not throw*. The descriptor is shared by x86-64 and AArch64. `ABI_VERSION` goes from 3 to 4: a module
with bit 2 needs a runtime that enforces it.

**The native runtime.** `ctkw_instantiate` refuses a module with bit 2 whose function import is not a host function
(`ctkw_func.inst` is null for a host's function object, set for compiled code's): a link error naming the import. A
function the host re-exports through another instance is still the host's object, and links. Host functions cannot
throw: a host function is C code with no instance context, and an exception is made only by compiled code
(`ctkw_exn_new` takes the instance's context and one of its tags); a host that calls back into Wasm goes through
`ctkw_call`, which saves, clears and restores the pending exception around the call.

**Who makes the statement.** The places that compile a Wasm binary for ctk-c's WASI host, which links only its own C
functions: apps/c's `compileNative` (bytes) and the real-world ladder's `nativeModule` (both of its paths, with and
without GC root stores), so the ladder's reference builds and tools/bench's `ours` programs; and tools/bench's kernel
builds (their driver instantiates them with no imports). The spec runners, the CLI and the interpreter make none.

## 5. Alternatives

- **The poll as an inline load** (PR #35's first proposal): `mov rax, [rip + pending@GOTTPOFF]; mov rax, fs:[rax];
  test; jne` on x86-64, the `tpidr_el0` sequence on AArch64, with the runtime's variable exported in the initial-exec
  model. It would make every poll cheap, modules that throw included, but not free: a load, a test and a branch after
  every polled call, and the block split. At even half a nanosecond a poll, micropython-nothrow would keep 50 ms of its
  470, about 6 %, outside noise; the goal needs no poll at all where none is needed. It adds a TLS-model assumption to
  two backends (static TLS for libctkwasm.so, true for the hosts that link it at startup, not for every embedder). No
  timed workload throws except `micropython/micropython`, which has no number before CTK-032 to compare with. Left for
  when a module that throws is what needs to be fast.
- **Decide from the module alone** (no statement): a module with no import and no table import or export cannot see a
  foreign exception. True, but every WASI program imports functions; it would cover the kernels, which have no polls
  anyway.
- **Recognize WASI by its import module name.** The compiler would assume something about hosts by naming convention,
  and nothing would check it.
- **Refuse, at link time, a raising import for any module without throws** (no statement; the translation would drop
  polls whenever the module throws nothing). The runtime cannot tell a function that throws from one that does not, so
  it would refuse every compiled function: the spec suites link modules to each other's functions, and their counts
  would drop.
- **Per-import statements** (`nounwind` on chosen imports). More precise, and more to get wrong; no embedder needs it.
- **Propagation by unwinding** (setjmp at handlers, longjmp at throws, or unwind tables): no poll anywhere, but a
  redesign of CTK-032's lowering, not a fix of its cost.
- **Keep micropython-nothrow's root stores** and report its 11 % as the price of b9110ee's rule. The rule stays either
  way; the stores protect nothing in a program that never collects, and before CTK-032 `ours` did not pay them.
- **Drop the root stores from tools/bench's builds only.** That is the divergence between runners b9110ee removed.

## 6. Evidence that it is enough

Three timed runs on §1's selection (`--builds clang,ours --rounds 5`), back to back on uu's reserved CPU: r1538 on
9f3b7f5, r1543 on main (7f56903), r1545 on main with an uncommitted change that drops every poll from a module that
uses no exception handling (what `importsThrow: false` does to these modules). Ratios of medians against 9f3b7f5:

| workload | clang (control) | `ours` main | `ours` without polls |
|---|---:|---:|---:|
| micropython-nothrow | 1.008 / 1.005 | 1.673 | 1.113 |
| wikisort | 1.006 / 1.006 | 1.342 | 1.031 (spread 6 %) |
| chibicc | 1.001 / 1.020 | 1.204 | 1.020 |
| picojpeg | 0.995 / 0.998 | 1.117 | 1.004 |
| huffbench | 1.002 / 1.002 | 1.052 | 1.002 |
| zbench | 1.004 / 0.999 | 1.008 | 1.000 |
| coremark | 1.000 / 1.001 | 0.974 | 1.007 |
| geometric mean | 1.002 / 1.004 | 1.176 | 1.025 |

(clang's two numbers: the main run's and the experiment's, each against the base run.)

Without polls everything is back within noise except micropython-nothrow, 11 % slower. The cause is not a poll: main
differs from r1454's tree (where micropython-nothrow was 1.53, against 1.67 here) by b9110ee, which compiles
tools/bench's `ours` programs through `referenceModule`, so `ours` MicroPython gets the manifest's
`-fgc-roots=gc_collect` root stores (b9110ee fixed `micropython/micropython` on `ours`, whose collector freed live
objects without them: the trap in r1454). Before, `ours` micropython-nothrow had none; ctkc's had them.

micropython-nothrow never collects: MPY_NO_COLLECT turns automatic collection off (`gc_auto_collect_enabled = 0`, so an
allocation that fails raises MemoryError instead of collecting: the port's main.c), and its two runs, `hello.py` and
the perfbench, never call `gc.collect()`. Its root stores keep nothing alive, in either build. So the flag moves from
the project to `micropython` and `micropython-gcstress`, the programs that collect; `referenceModule` and b9110ee's
rule (every runner compiles the reference as its manifest says) stay. ctkc's micropython-nothrow loses its root stores
too: the two builds keep doing the same work, and ctkc's number on that workload moves (faster; not timed: the final
run measured clang and `ours` only, the user's decision).

**The final measurement** (r1661 on 9f3b7f5 against r1672 on the branch, all 40 workloads, 5 rounds): `ours` 0.998
over 39 workloads, clang 0.998 over 40; micropython-nothrow 0.988, wikisort 0.975, chibicc 1.013, picojpeg 0.996,
huffbench 1.003, doom 0.998. The one workload outside ±3 %, nettle-sha256 at 1.056, compiles to the same text on both
trees. For these programs `ours` emits, function for function, the code it emitted before CTK-032.

## 7. What this does not change

- Modules that throw (clang's setjmp/longjmp lowering, the EH spec scripts) keep their polls, and each is still a
  runtime call. With `importsThrow: false` they lose those that only imports could have needed.
- `micropython` and `micropython-gcstress` keep their root stores in both builds; they collect.
- In the r1454 timing, `micropython/micropython` on `ours` (the real setjmp build) traps (`wasm trap: unreachable`):
  the missing root stores, which b9110ee fixed on main. It is the one timed workload that throws, with no number on
  9f3b7f5 (`malformed section id` there).
- ctk-c's modules have no polls (its mid is not translated from Wasm) and no statement in their descriptor; they could
  carry one, which would let the runtime check what is already true of them.

## 8. Tests

- Translation: a module without exception handling that imports a function and calls through its table has polls by
  default and none with `importsThrow: false`; with an exported table, only its `call_indirect`s are polled.
- A module with a throw under `importsThrow: false`: calls that reach the throw and its `call_indirect`s are polled,
  calls that reach only imports are not; an exception still propagates through a direct and an indirect call to its
  handler, on the interpreter and natively.
- The runtime: a module compiled with `importsThrow: false` links against a host function, and is refused against a
  function of another compiled instance (the spec host's `register`), with a message naming the import; compiled
  without the statement, the same module links.
- Gates: apps/wasm's and apps/c's tests in both check modes, the spec suites native (`eh 205 (9 skipped)`), the
  real-world ladder and the bench checksums, through `npm run gate -- affected` and, on the final tree, `pr`.
