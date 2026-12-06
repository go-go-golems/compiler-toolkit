---
Title: How wazero's amd64 code differs from native
Ticket: CTK-006
Status: active
Topics:
    - compiler
    - typescript
    - wasm
DocType: reference
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/wasm/bench/README.md
      Note: The benchmark suite and the first baseline that this reading explains
    - Path: repo://apps/wasm/bench/results/2026-12-05-f.json
      Note: The measured times quoted here (jacobi2d, matmul, fib)
    - Path: repo://ttmp/2026/12/05/CTK-006--apps-wasm-a-webassembly-compiler-on-the-toolkit-x86-64-first-measured-against-wazero/scripts/03-wazero-disasm.sh
      Note: Reproduces the disassemblies (wazero built with -tags perfmap, no source change)
    - Path: repo://ttmp/2026/12/05/CTK-006--apps-wasm-a-webassembly-compiler-on-the-toolkit-x86-64-first-measured-against-wazero/scripts/03-wazero-disasm/main.go
      Note: The probe that copies wazero's generated code out of its own memory
ExternalSources: []
Summary: Answers design section 7's open question. wazero v1.9.0's optimizing compiler emits an explicit bounds check for every linear-memory access (no guard region), removed only for repeated accesses through the same base value within straight-line code. It also reloads the memory base and length at every loop header, passes and spills two context pointers, checks the stack in every prologue, keeps a frame pointer, and runs no LICM, GVN or constant folding. Evidence from its source and from the machine code it generates for fib, jacobi2d and matmul.
LastUpdated: 2026-12-05T21:30:00-05:00
WhatFor: Knowing which of wazero's costs our compiler avoids by design (the guard region) and which it must beat with better code generation.
WhenToUse: When reading the benchmark table, attributing a gap to wazero, or choosing what the x86-64 backend must do first.
---

# How wazero's amd64 code differs from native

## The answer in brief

**Bounds checks.** wazero v1.9.0's optimizing compiler (wazevo) does **not** use a guard region. It emits an
**explicit bounds check for every load and store** to linear memory. It compares the zero-extended address plus the
access's end offset with the memory's current length, and on failure jumps to an inline stub that leaves the generated
code with `ExitCodeMemoryOutOfBounds`. A check is omitted only when an earlier access through the *same SSA base
value* already proved a bound at least as large. That proof carries through straight-line code and single-predecessor
chains, and across merges where every predecessor proved it. Checks are never hoisted out of loops. On the fast path,
each check is a compare and a *taken* conditional branch over the stub.

**What else wazero's code pays for that native code does not:**

1. The memory base and length are reloaded from the module context at every loop header and after every call.
2. Every function receives two context pointers (execution context in `rax`, module context in `rbx`) that live as
   ordinary values. They are spilled and reloaded, and every bounds check copies the execution context into a
   temporary.
3. Every prologue sets up `rbp` as a frame pointer (so `rbp` is never allocatable) and checks the stack bound against
   the execution context, again with a taken branch.
4. Its SSA optimizer does no loop-invariant code motion, value numbering, constant folding or strength reduction. So
   constants are rematerialized inside loops, a remainder by a constant becomes a `div` with a zero check, and some
   loop branches are not fused with their compare.
5. Its register allocator spills loop-carried values that native code keeps in registers.

The memory design (the bounds checks) is a large share of the gap on memory-heavy loops, but not all of it: in
jacobi2d's inner loop, 25 of about 67 executed instructions and 5 of 7 taken branches are bounds-check code.

## Why the question matters

Design section 7 asks whether wazero keeps explicit bounds checks on amd64 or uses a guard region. Our x86-64 design
reserves 8 GiB of address space so that compiled code needs no checks (design section 3.4). If wazero also used a guard
region, beating it would be purely a matter of code generation. It does not, so part of our expected advantage comes
from the memory design. The benchmark table should be read with that in mind. The section "What this means for our
compiler" proposes how to measure the split.

## 1. Bounds checks: explicit, per access

All paths are under `~/go/pkg/mod/github.com/tetratelabs/wazero@v1.9.0/internal/engine/wazevo/`.

- **Where the check is made.** `frontend/lower.go`, `memOpSetup` (lines 3620–3682), is called for every load and
  store. It builds:

  ```text
  ceil      = constOffset + operationSizeInBytes
  ext       = uextend(baseAddr, 32 -> 64)
  memLen    = getMemoryLenValue()                  // see section 2
  oob       = icmp ult memLen, ext + ceil
  ExitIfTrueWithCode(execCtx, oob, ExitCodeMemoryOutOfBounds)
  address   = memBase + ext
  recordKnownSafeBound(baseAddr, ceil, address)
  ```

- **When it is skipped.** At the top of `memOpSetup`: if `getKnownSafeBound(baseAddr)` is valid and
  `ceil <= known.bound`, no check is emitted. Bounds are recorded per SSA value ID (`frontend/frontend.go`,
  `recordKnownSafeBound`, line 430). They are inherited from a single predecessor, and at a merge only the
  intersection of all predecessors' bounds survives (`initializeCurrentBlockKnownBounds`, line 501). A loop header's
  back-edge predecessor is not lowered when the header is, so nothing survives into a loop iteration. The cache is
  keyed by the base *value*: `a[i]` and `a[i+1]`, computed by separate `i32.add`s, are different values and are each
  checked. In matmul, the load and store of `C[i][j]` share one check, but the load of `B[k][j]` has its own.
- **How it is lowered on amd64.** `backend/isa/amd64/machine.go`, `lowerExitIfTrueWithCode` (line 1580):
  1. it copies the execution context to a temporary (`copyToTmp`, line 2315);
  2. it emits the compare;
  3. it emits a `jcc` with the *inverted* condition to a continuation label;
  4. it emits the exit stub inline.

  The stub, from `lowerExitWithCode` (line 1656), `allocateExitInstructions` (line 1636) and the `exitSequence`
  encoding (`instr_encoding.go`, line 1193), stores `rsp`, `rbp`, the exit code and a return address into the execution
  context, reloads Go's `rbp`/`rsp`, and `ret`s to Go. That is nine instructions (38 bytes) after every checked
  access. The in-bounds path is the taken branch.
- **Why there is no guard region.** wazero is a pure-Go runtime: linear memory is a Go `[]byte` (`MemoryInstance.Buffer`),
  whose base and length `putLocalMemory` (`module_engine.go`, line 226) writes into the module context. wazero
  installs no signal handler: no `os/signal` and no fault handling anywhere in the module. The only mention of
  signals is a warning in `config.go` about the Go runtime's own handler. A fault in generated code could not become
  a Wasm trap, so checks are the only option.

## 2. The memory base and length are reloaded in every loop iteration

`getMemoryBaseValue` and `getMemoryLenValue` (`frontend/lower.go`, lines 3825 and 3856) cache the base and length in
SSA variables. They find a cached value only along a *linear path*: `FindValueInLinearPath` (`ssa/builder.go`,
line 458) follows sealed single-predecessor blocks and gives up at a merge. A loop header is a merge (entry and back
edge), so the first access in each iteration loads both again from the module context. After every call,
`reloadAfterCall` (line 3741) reloads them, because the callee may have grown memory, and reloads every mutable
global. Nothing hoists these loads later: the SSA passes (`ssa/pass.go`, `RunPasses`, lines 15–76) are dead-block
elimination, redundant-phi elimination, nop elimination, dead-code elimination, block layout and loop and dominator
analysis. A TODO there lists "Copy-propagation. Constant folding. Common subexpression elimination. Arithmetic
simplifications." as not implemented.

Globals live in the module context too (`getWasmGlobalValue`, line 3791). clang's `__stack_pointer` is a mutable
global, so a C function with a stack frame reads and writes it through memory, and every call reloads it.

## 3. Two context pointers in every function

Each function's entry block gets two extra parameters, the execution context and the module context
(`frontend/frontend.go`, lines 266–267). The amd64 ABI is Go's internal register order (`backend/isa/amd64/abi.go`:
`intArgResultRegs = rax, rbx, rcx, rdi, rsi, r8, r9, r10, r11`), so the contexts arrive in `rax` and `rbx` and the
first Wasm argument in `rcx`. They are not pinned: the register allocator treats them as values, so they are spilled
and reloaded under pressure. The callee-saved registers are `rdx`, `r12`–`r15` and `xmm8`–`xmm15` (`abi.go`,
`regInfo`); a function that uses `rdx` saves it in its prologue.

## 4. Prologues: a frame pointer and a stack check

`setupPrologue` (`backend/isa/amd64/machine_pro_epi_logue.go`, line 14) always emits `push rbp; mov rbp, rsp`
(`setupRBPRSP`, line 293); `rbp` is not in the allocatable set. Then `insertStackBoundsCheck`
(`abi_go_call.go`, lines 383–440):

```text
sub  $frame, %rsp
cmp  0x28(%rax), %rsp        ; the stack bottom, in the execution context
ja   ok                      ; taken when there is room
add  $frame, %rsp            ; slow path: ask Go to grow the stack
push %r15 ; mov $frame, %r15 ; mov %r15, 0x40(%rax) ; pop %r15
call *0x50(%rax)
jmp  cont
ok:  add $frame, %rsp
cont:
```

It is always on: `DisableStackCheck` (`backend/machine.go`, line 34) is called only by tests. Wasm runs on a stack
that wazero allocates and grows itself, so it needs the check. `RuntimeConfig.WithCloseOnContextDone(true)` sets
`ensureTermination` (`config.go`, line 264), which adds an indirect call at every loop header (`frontend/lower.go`,
line 1356). The bench harness does not set it, so the baseline does not pay for it.

## 5. Calls

A direct Wasm call is a plain `call rel32` (`lowerCall`, `backend/isa/amd64/machine.go`, line 1886), with arguments
in the registers above. What makes a call more expensive than native's is everything around it:

- the callee's frame pointer and stack check;
- the contexts passed in `rax`/`rbx` and re-established after the call;
- the memory base, length and mutable globals reloaded after it.

The host calls a Wasm function through an entry preamble once per `Call`, which does not matter for 0.5 s calls.

## 6. What the optimizer and the register allocator leave behind

wazevo relies on the producer, here clang `-O2`, to have optimized the Wasm already. What it adds is instruction
selection: addressing modes (`lowerToAddressMode`, `lower_mem.go`, line 24) and compare-and-branch fusion
(`LowerConditionalBranch`, `machine.go`, lines 392–423). It also has a register allocator modeled on the Go
compiler's (`backend/regalloc/regalloc.go`, whose header cites `cmd/compile/internal/ssa/regalloc.go`). Observed in
the generated code:

- **Constants are rematerialized in loops.** jacobi2d's `0.2` is `movabs $0x3fc999999999999a, %rdx; movq %rdx,
  %xmm2` in every iteration; native keeps it in `xmm0`.
- **No strength reduction.** clang emits `i32.rem_u` by 17 for matmul's initialization. wazero stores 17 to a stack
  slot, reloads it, tests it for zero (the trap check for division), and executes `div`.
- **Unfused loop branches.** The loops examined end in `cmp; setne; movzbq; test; jne` instead of `cmp; jne`.
  `LowerConditionalBranch` fuses an `icmp` only when `MatchInstrOneOf` accepts it (same instruction group, fewer than
  two uses; `backend/compiler.go`, lines 313–325). Why it does not here was not confirmed: that needs wazero's SSA
  printer, which is a source change.
- **Two taken branches per loop iteration.** The `jne` goes to a separate block that reloads spilled values and
  `jmp`s back to the header.
- **Spills in hot loops.** jacobi2d's back edge reloads four values from the stack every iteration, among them the
  module context, which a bounds check's temporary had overwritten in `rbx`. fib spills the two contexts at entry and
  reloads them before each recursive call, into 8-byte slots at 4-byte-aligned offsets (`0x4(%rsp)`, `0xc(%rsp)`).
- **No auto-vectorization**, as expected of a Wasm compiler; native's SSE2 loops account for the difference between
  the native and native-novec columns.

## 7. The evidence: jacobi2d's inner loop, three ways

The stencil `B[i][j] = 0.2 * (A[i][j] + A[i][j-1] + A[i][j+1] + A[i+1][j] + A[i-1][j])`, as compiled.

**clang's wasm** (the input to wazero): each access is a constant `i32.add` on the loop's offset, then `f64.load 0`.
clang 18 does not fold an `i32.add` into the unsigned `offset` immediate unless it can prove that it does not wrap.
The value loaded at `j+1` is carried into the next iteration in a local:

```text
local.get 7; local.get 6; i32.add; local.tee 5; i32.const 2102280; i32.add      ;; &B[i][j]
local.get 9; local.get 5; i32.const 5120; i32.add; f64.load 0; f64.add
local.get 5; i32.const 5136; i32.add; f64.load 0; local.tee 9; f64.add
local.get 5; i32.const 9224; i32.add; f64.load 0; f64.add
local.get 5; i32.const 1032; i32.add; f64.load 0; f64.add
f64.const 0x1.999999999999ap-3; f64.mul; f64.store 0
local.get 6; i32.const 8; i32.add; local.tee 6; i32.const 4080; i32.ne; br_if 0
```

**Native, no vectorization** (clang `-O2 -fno-vectorize -fno-slp-vectorize`): 10 instructions, one taken branch:

```text
1340: addsd  -0x18(%rbx,%r15,8),%xmm1
      movsd  -0x8(%rbx,%r15,8),%xmm2
      addsd  %xmm2,%xmm1
      addsd  0xff0(%rbx,%r15,8),%xmm1
      addsd  -0x1010(%rbx,%r15,8),%xmm1
      mulsd  %xmm0,%xmm1                ; 0.2 lives in xmm0
      movsd  %xmm1,0xff0(%r11,%r15,8)
      movapd %xmm2,%xmm1
      inc    %r15
      jne    1340
```

**wazero** (abridged; 114 instructions in the loop's blocks, of which 45 are the five inline exit stubs). Per
iteration it executes about 67 instructions with seven taken branches:

```text
L13:  mov  %r10,%r12 ; add %r9d,%r12d ; mov %r12,%r13 ; add $0x201408,%r13d     ; addresses
      mov  %r12,%r14 ; add $0x1400,%r14d ; mov %r14d,%r14d
      mov  0x10(%rbx),%eax                ; memory length, reloaded every iteration
      mov  %r14,%rcx ; add $0x8,%rcx      ; address + 8
      mov  %r15,%rdx                      ; copy of the execution context
      cmp  %rcx,%rax ; jae ok1            ; bounds check 1 of 5 (taken)
      <9-instruction exit stub>
ok1:  mov  0x8(%rbx),%rcx                 ; memory base, reloaded every iteration
      movsd (%rcx,%r14,1),%xmm1 ; addsd %xmm1,%xmm0
      ...                                 ; three more loads, each checked the same way
      movabs $0x3fc999999999999a,%rdx ; movq %rdx,%xmm2 ; mulsd %xmm2,%xmm0
      ...                                 ; the store, checked
      add  $0x8,%r9d ; cmp $0xff0,%r9d ; setne %al ; movzbq %al,%rax ; test %eax,%eax
      jne  L36
L36:  movsd %xmm1,%xmm0
      mov  0x8(%rsp),%eax ; mov 0x1c(%rsp),%ecx ; mov 0x24(%rsp),%edx ; mov 0xc(%rsp),%rbx   ; spill reloads
      jmp  L13
```

| | instructions per point | taken branches per point | time per point (baseline) |
|---|--:|--:|--:|
| native, vectorized (SSE2: two `mulpd`, 4 points per iteration) | — | — | 0.53 ns |
| native-novec | 10 | 1 | 0.99 ns |
| wazero compiler | about 67 | 7 | 5.55 ns |

The times are the baseline's medians divided by the 2250 × 2 × 510² points: 616, 1164 and 6500 ms.

Of wazero's 67 instructions, 25 are bounds checks (address + 8, the context copy, the compare and the branch, five
times), 2 reload the memory base and length, 2 rematerialize the constant, 5 zero-extend addresses, and 4 reload
spills. Native-novec does the same arithmetic in 10. The other benchmarks show the same picture in proportion to how
much of their time is memory access in loops. It is widest on jacobi2d (10.6× native) and matmul (5.9×), and
narrowest on xorshift64 (0.99×), whose loop touches no memory, and mandelbrot (1.18×), which loads nothing in its
inner loop. fib shows the call costs: 2.33× in the first baseline, about 2.0× on a calm machine (its time under wazero
is the most sensitive to other load; see the bench README). Its accumulator loop, the same shape clang gives native, is 17
instructions per iteration in wazero against native's 6:

```text
wazero fib prologue:  push %rbp ; mov %rsp,%rbp ; sub $0x60,%rsp ; cmp 0x28(%rax),%rsp ; ja ok ; ... ok: add $0x60,%rsp
                      push %rdx ; sub $0x20,%rsp ; mov %rax,0x4(%rsp) ; mov %rbx,0xc(%rsp)
native fib prologue:  push %rbp ; push %rbx ; push %rax
```

## What this means for our compiler

- **The guard region removes the checks outright** (design section 3.4). On jacobi2d that is 25 of 67 instructions
  and 5 of 7 taken branches. It also removes the memory *length* from the generated code: only the base remains, and
  the design pins it in a callee-saved register (section 3.3), which also removes the per-iteration base reload.
- **The rest is code generation**, and each item above names a pass the design already plans:
  - LICM, for context loads and constants;
  - constant hoisting, or rematerialization outside loops;
  - `cmp`/`jcc` fusion;
  - loop layout with one taken branch per iteration;
  - address folding: a wrapping `i32.add` of a constant still needs a 32-bit `lea` or `add` to wrap before the
    access, unless range analysis proves no overflow;
  - strength reduction of division and remainder by constants;
  - a register allocator that keeps loop-carried values and the memory base in registers;
  - for calls, a custom convention with no context arguments, no frame pointer and no per-call stack check (the
    runtime can rely on a guard page below the stack instead).
- **Attributing the gain.** Design section 7 says the table should show how much of the advantage is the memory
  design rather than the code generator. The suite can measure that once phase 2 exists. Let the x86-64 backend emit
  explicit bounds checks as an option, which the RV32 backend needs anyway, and time both builds as two engines:
  `node apps/wasm/bench/run.ts --extra ours=DIR --extra ours-checked=DIR2`. The ratio between the two columns is the
  memory design's share. wazero cannot be measured without its checks, since it has no option to drop them.

## How this was obtained

- **Source:** wazero v1.9.0 in the Go module cache, read in place and not modified; the paths and line numbers above
  refer to it.
- **Machine code:** `scripts/03-wazero-disasm.sh NAME OUT_DIR` builds `scripts/03-wazero-disasm/` with
  `go build -tags perfmap`. With that build tag, wazero's own `wazevoapi.PerfMapEnabled` is true, and the amd64
  `Encode` (`machine.go`, around line 2113) records each block's address and size in `/tmp/perf-<pid>.map`. The probe
  compiles the module, reads the map, copies each function's bytes from its own memory, and the script disassembles
  them with `objdump -b binary -m i386:x86-64`. It also writes clang's wasm (`llvm-objdump -d`) and native code
  (`objdump -d`) for the same benchmark. No wazero source was changed. Addresses differ from run to run.
- **Not available:** `perf record`, since `/proc/sys/kernel/perf_event_paranoid` is 4 on this machine and the task
  changes no system settings. So the instruction counts above are static, read from the listings, not sampled.
- **Times:** `apps/wasm/bench/results/2026-12-05-f.json`, the first baseline. The second,
  `results/2026-12-05-f-2.json`, agrees: jacobi2d 10.9× native, matmul 6.1×, geometric mean 2.21× against 2.16×.
