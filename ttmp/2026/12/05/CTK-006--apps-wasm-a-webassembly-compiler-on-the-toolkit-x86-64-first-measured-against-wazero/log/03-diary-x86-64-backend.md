---
Title: 'Diary: x86-64 backend'
Ticket: CTK-006
Status: active
Topics:
    - compiler
    - typescript
    - wasm
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Phase 2 of CTK-006: the x86-64 backend (machine IR, selection, register allocation, emission), the native runtime, the native spec runner, the benchmarks with ours and ours-checked"
LastUpdated: 2026-12-05T21:25:48.304802118-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: x86-64 backend

The diary of phase 2 of CTK-006 (the x86-64 backend of `apps/wasm`), kept by the backend agent. Steps are in
chronological order. The main agent's diary is `01-diary.md`; phases 0 and 1 have their own.

## Step 1: The task, what exists, and the design of the backend

I read the design doc (sections 3.3, 3.4, 4, 6), the reference on wazero's amd64 code, the app README and the
header of `src/ir.ts`, the bench README (the plug-in contract), the front-end diary (its toolkit findings), the root
`AGENTS.md`, the toolkit README and the guide sections on `tk.frag.edges`, `tk.frag.machine` and `tk.lower`, and the
toolkit's `lower.ts`, `frag.ts` and the block/function parts of `ir.ts`. From those I fixed the backend's design
before writing code; it is recorded below so the later steps can refer to it.

### Prompt Context
**User prompts (verbatim), as relayed by the main agent:**
1. "I want to build a competitive with wazero WASM to riscv32 compiler, using our toolkit. How?"
2. "can we add a x86-64 backend then first, maybe for the wasm compiler. i don't care about compile time so much at
   first but about the speed of the result"
3. "let's plan out a riscv32 backend too, which we can then implement once we are satisfied with our performance"

**Assistant interpretation:** I am the backend agent for phase 2: a machine IR (`tk.ir` with `tk.frag.machine`,
GPR and XMM virtual registers), selection with `tk.lower`, a register allocator that handles tied operands, fixed
registers and call clobbers, edges as parallel copies with critical edges split, block layout, GNU `as` output linked
by `cc`; a C runtime (8 GiB guard region, signal-based traps, globals, tables, segments, imports); the spec suite run
natively; every benchmark under `--extra ours=DIR` and a checked build `ours-checked`; and the RV32-driven
requirements: target-independent machinery apart from x86-64, bounds checks as an IR legalization with `eval`, the
runtime ABI written down, the compiler core free of node-only APIs.
**Inferred user intent:** A first native code generator that is correct by the whole spec suite and measured on the
benchmarks, shaped so that phase 3 (performance) and phase 4 (RV32) build on it rather than around it.
**Commit (code):** N/A (no code yet)

### What I did
- Read the documents listed above; checked the tools: `cc` (gcc 13.3), GNU as 2.42, node v24.18.0, the spec data in
  `$(go env GOMODCACHE)`, and the CPU flags (`sse4_1`, `popcnt`, `abm` for `lzcnt`, `bmi1` for `tzcnt`).
- Created this diary with `docmgr doc add --ticket CTK-006 --doc-type log --title "Diary: x86-64 backend"`.

### Why
- The toolkit is thin where a backend needs most (no register allocator, no liveness, `tk.lower` carries over only
  the `cfg` terminators): the design has to say what lives in the app, and where.

### What worked
- N/A (reading only).

### What didn't work
- N/A

### What I learned
- `tk.lower` lowers blocks in reverse postorder and carries over only `br`/`cbr`/`ret` of `tk.frag.cfg`; an IR on
  `tk.frag.edges` needs cases for `arg`, `jump`, `br`, `switch`, `ret`. A block's parameters are its leading `arg`
  values, so lowering each `arg` with `b.params(b.current, 1)` keeps their order.
- `module.run` interprets `arg` values from the edge, so a machine IR on `edges` could be run too if its ops had
  `eval`; I do not give the x64 ops `eval` in this phase (see Technical details).

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- The design decisions below, before they are built on.

### What should be done in the future
- N/A

### Code review instructions
- N/A

### Technical details
The design, as fixed before coding:

- **Layout of the code.** `src/backend/common/`: liveness on register nodes, the register allocator (iterated
  register coalescing, George and Appel 1996, parametric over register classes, precoloured nodes, tied operands and
  clobbers given as data), critical-edge splitting, parallel-copy sequentialization, block layout, the frame
  skeleton. `src/backend/x64/`: the machine IR, selection (`tk.lower`), the target description for the allocator,
  emission of GNU `as` text. `src/backend/legalize.ts`: IR-to-IR passes on the wasm IR (the bounds-check op).
  `src/native/`: everything that runs `cc` or processes (node-only). The compiler core returns strings.
- **Machine IR.** SSA with block parameters (`tk.frag.edges` + `tk.frag.machine`): one value is one virtual register
  of class `g` (GPR) or `x` (XMM). Fixed registers are values *precoloured* in `tk.regs` (a copy into `rdi` before a
  call, the call's result in `rax`); selection copies them into fresh values right away, so precoloured values live
  for one instruction. A two-address op gets a copy of its first operand, unioned with its result into one node.
  Flags never live across machine ops: compare-and-branch, compare-and-set and compare-and-move are single ops.
- **Register allocation.** Iterated register coalescing on nodes (precoloured registers, and unions of values),
  with the block parameters' edge copies as coalescing candidates; spilling rewrites the machine IR with reload and
  store values and starts again. After allocation every edge's copies are a parallel copy, sequentialized at
  emission (at the end of a single-successor predecessor, else at the start of a single-predecessor successor;
  critical edges with arguments are split before allocation).
- **Registers.** `r15` holds the linear memory's base (pinned); `r11` and `xmm15` are scratch for emitted sequences;
  `rsp` is the stack pointer. 12 GPRs and 15 XMMs are allocatable.
- **Calling convention inside the module:** SysV x86-64 (arguments in `rdi, rsi, rdx, rcx, r8, r9` and `xmm0–7`,
  then the stack; `rbx, rbp, r12–r15` callee-saved), plus: `r15` must hold the callee's memory base, and a function
  with more than one result takes a hidden first argument, a pointer to 8-byte result slots. Calls to imports and
  indirect calls go through a function object `{code, membase, type id}`: the caller loads `r15` from it, calls, and
  reloads its own `r15`. A host function is a plain SysV C function in such an object.
- **Instance data** is static data of the module's shared object, addressed RIP-relative: one shared object is one
  instance (the spec runner copies a `.so` to load a module twice). Defined globals live there; imported globals,
  memories, tables and functions are pointers there. A descriptor symbol tells the runtime all of it.
- **Runtime.** `runtime.c`, built as a shared library that module objects link against (one signal handler and one
  table of canonical signature ids per process): 8 GiB `PROT_NONE` reservations, `mprotect` on grow, a
  `SIGSEGV`/`SIGFPE`/`SIGBUS` handler on an alternate stack that turns a fault in compiled code into a trap
  (`siglongjmp`), explicit traps through `ctkw_trap(code)`; instantiation from the descriptor; exports as entries that
  take an array of 8-byte slots, so a host can call any signature.
- **Bounds checks:** a legalization pass on the wasm IR inserts `mem.check(addr) {offset, bytes}` before each access;
  its `eval` traps as the access would, so the interpreter runs the legalized IR and the spec suite checks the pass.
- **Why no `eval` on the x64 ops:** the native spec runner is the oracle for selection, allocation and emission
  together; evals for ops with fixed registers and flags would double the selection work for little extra coverage.

## Step 2: A toolkit gap: terminators of the IR's own with edges (`b.branch`)

The x86-64 machine IR needs compare-and-branch terminators (`cmp a, b` + `jcc`) whose two operands and two edges
`tk.frag.edges` cannot build: its `br` has one condition. The IR side already handles any terminator with edges
(`edgeArgc`, `own`, `edges`, `setEdge`, the interpreter), so only a public builder was missing. I added
`b.branch(kind, own, edges, attrs?)` to `tk.frag.edges`, with tests and the guide, as its own commit.

### Prompt Context
**User prompt (verbatim):** see Step 1
**Assistant interpretation:** The brief: a toolkit gap is either worked around in the app or added to the toolkit with
its own test, a types test, a guide update and a separate commit.
**Inferred user intent:** The toolkit grows by what its real users need.
**Commit (code):** 11f48e3 — "toolkit: b.branch(kind, own, edges, attrs?) in tk.frag.edges, a terminator of the IR's own with edges"

### What I did
- `packages/toolkit/src/frag.ts`: `EdgesBuilder.branch` and its implementation (checks that `kind` is a terminator,
  that every edge's block is the function's, then `_make` with `targets` and `edgeArgc`).
- `test/more.test.ts`: a `blt` terminator (own operands, edges, `setEdge`, `module.run`, an attribute, two
  refusals); `test/types.test.ts`: `branch` returns the builder type.
- `docs/guide.md`: a paragraph and example in section 3 (`tk.frag.edges`), and the Builder reference row.

### Why
- Without it the app would call the internal `_make`; RV32's `blt`/`bne` need the same thing.

### What worked
- `cd packages/toolkit && npm test`: `pass 32`, `fail 0` in both modes. The guide's example run under node prints
  `5 "blt %4, %n, head(%4), exit()"`, which is what the guide now shows.

### What didn't work
- My first test expected `%3` for the add; the value ids are `%1` (arg), `%2`, `%3` (consts), `%4` (add):
  `actual: [ '%4', '%n' ], expected: [ '%3', '%n' ]`. Fixed the expectation. I also first wrote a wrong expected
  value for the `neg` case in my head and changed the block to return 100 so the two edges are told apart.

### What I learned
- A terminator prints all its arguments, then its edges (`blt %4, %n, head(%4), exit()`): the default format does
  not separate own operands from edge arguments.

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- `branch` takes `kind: string`, not the IR's op names, because a fragment's builder type is not parametrized by
  the IR.

### What should be done in the future
- `QJS=… npm run test:quickjs` was not run: no QuickJS runner on this machine (the change uses only `map`,
  `flatMap` and spread).

### Code review instructions
- `packages/toolkit/src/frag.ts` (`branch`), the two tests; `cd packages/toolkit && npm test`.

### Technical details
- N/A

## Step 3: The bounds-check op and its legalization, checked by the interpreter

The coordinator relayed that the RV32 legalization branch will reuse the bounds-check op, so I fixed and committed
it first: `mem.check(p) {offset, bytes}` in the wasm IR (`src/ir.ts`), no result, `effect: 'trap'`, and its eval is
the access's own bounds check (`ea`), so it traps with "out of bounds memory access" exactly when the access would.
`src/backend/legalize.ts` has the pass `boundsChecks` (one `mem.check` before every load and store) and a table
`LEGALIZATIONS` the spec runner uses: `npm run spec -- --legalize bounds`.

### Prompt Context
**User prompt (verbatim):** see Step 1
**Assistant interpretation:** Brief: "Bounds checks as an IR-level option … the op has an eval, so the interpreter runs
the legalized IR and the spec suite can check the pass". Coordinator: keep the op's name and semantics stable once
committed.
**Inferred user intent:** One check op shared by x86-64 (`ours-checked`) and RV32, verified by the oracle.

### Evidence and commits
- 57167a1 — "CTK-006 apps/wasm: the mem.check op and the bounds-check legalization, checked by the interpreter".
- `npm run spec -- --legalize bounds`: `v1: 18830 passed, 0 failed, 430 skipped`, `v2: 27343 passed, 0 failed,
  602 skipped … 1 refused with another message` (the known `select:324`), 5.2 s.
- Mutation (`bytes: accessBytes(v.kind) + 1`): `address 238 passed 4 failed`, `memory_trap 170 passed 3 failed`;
  restored.
- `npm test` in `apps/wasm`: `pass 63`, `fail 0`, both modes (new `test/legalize.test.ts`: four scripts legalized,
  and the checks' offsets and widths on a hand-written module).

### Noteworthy decisions or failures
- The op has no result: the access keeps its own operand. Bulk memory ops (`memory.fill/copy/init`) are not
  legalized; the runtime checks them.
- The contract, for the RV32 branch: name `mem.check`; one i32 operand (the address as the access gets it);
  attributes `offset` (the access's u32 offset) and `bytes` (its width); traps iff `u32(p) + offset + bytes >
  memory size`, computed without wrapping.

### Remaining requirements and next action
- Next: the common register allocator, the x64 machine IR and selection for i32 and calls, the runtime.

## Step 4: The backend end to end: i32, control flow and calls run natively

This step is the brief's first ordered milestone: machine IR, selection, register allocation, emission, the C
runtime, the spec host and the native spec engine, and the five simplest scripts passing natively. The layers are as
designed in Step 1: target-independent machinery in `src/backend/common/` (the `Target` description, an iterated
register coalescing allocator parametric over register classes and per-op constraints given as data, liveness,
critical-edge splitting, parallel-copy sequentialization, block and frame layout), the x86-64 parts in
`src/backend/x64/` (`ir.ts` the machine ops as a table, `select.ts` one `tk.lower` case per wasm op, `emit.ts` an
allocated function as Intel-syntax GNU as text, `module.ts` the module's entries, constant pool and descriptor),
`src/backend/abi.ts` the context layout and trap codes, `src/backend/compile.ts` the pipeline (text out, no node
APIs), `src/native/{runtime.c,runtime.h,host.c,build.ts}`, and `src/spec/native.ts`.

`npm run spec:native -- v1 i32 br loop call fac` → `v1: 695 passed, 0 failed, 2 skipped` on the first run of the
engine (the two skips are text-format modules, as on the interpreter).

### Prompt Context
**User prompt (verbatim):** see Step 1
**Assistant interpretation:** Order item 1: "Machine IR and selection for i32 with control flow and calls, the
runtime, and the native spec runner on the simplest scripts (i32, br, loop, call, fac)."
**Inferred user intent:** A working vertical slice before widening to memory, i64 and floats.

### What I did
- Wrote the files listed above; `npm run wasm -- asm <file.wasm> [--stats] [--checked] [--c-exports] [--init name]`
  prints a module's assembler text.
- The host protocol (`host.c` header): `instantiate/register/invoke/get`, names as `x` + hex (an export may be
  named ""), values as u64 bits in hex; one host process per script fed all commands at once; a reply per command;
  a host crash fails the commands left.
- `npm run spec:native` (= `npm run spec -- --native`, also `--checked`, `--jobs N`); outputs under
  `apps/wasm/out/native/` (ignored).

### Why
- One host process per script keeps cross-module linking (`register`) natural: instances live in one process and
  import each other's function objects, tables, memories and globals by pointer.

### What worked
- `fac` compiles to the code one would write: `fac-iter`'s loop is `cmp rdi,0; je; mov rcx,rdi; imul rcx,rax; lea
  rdi,[rdi-1]; mov rax,rcx; jmp` (one copy too many: the multiply's tied operand is coalesced with the wrong
  side; see below), `fac-rec` keeps n in rbx across the call.
- Division traps via the explicit checks (`test esi,esi; je trap2; cmp esi,-1; jne; cmp eax,0x80000000; je trap3`);
  `call`'s runaway recursion becomes "call stack exhausted" from the SIGSEGV handler on the alternate stack.

### What didn't work
- `node --conditions=ctk-source src/cli.ts asm …/fac.0.wasm`:
  `TypeError: op alu: attr 'op' would hide the value member 'op'` — the toolkit reserves value member names as
  attribute names. Renamed the machine ops' attributes: `op`→`o`, `kind`→`ty`, `fn`→`func`, `reg`→`r`.
- `npx tsc`: `Property 'define' does not exist on type 'IR<…>'` (an IR has no `define`; ops are declared in a
  `tk.fragment(...).define(...)` used by the IR) and `This expression is not callable. Type 'Block<any>' has no call
  signatures` (`b.entry(...)` collides with the builder's `entry` block member) — renamed the op `inreg`.
- `tk.std.dce` would erase an unused block parameter, which breaks positional edge arguments: the x64 IR's `arg`
  is extended with `effect: 'param'`.

### What I learned
- Spilling, critical edges and multi-result calls are not exercised by these five scripts; the next scripts are.

### What was tricky to build
- Edge copies: an edge's parallel copy goes at the end of a block with one successor or at the start of a block
  with one predecessor (critical edges are split first); copies to parameters nobody uses are skipped.

### What warrants a second pair of eyes
- The signal handler's classification (`runtime.c` `handler`): a fault address inside a memory reservation with
  the PC in module text → out of bounds; near rsp → stack exhausted; other faults in module text → out of bounds.

### What should be done in the future
- The extra copy in `fac-iter` (tied operand not coalesced with the loop parameter): look at copy coalescing for
  tied defs when tuning.

### Code review instructions
- `cd apps/wasm && npm run spec:native -- v1 i32 br loop call fac`; `npm run wasm -- asm <wasm> --stats`.

### Technical details
- Allocatable: 13 GPRs, xmm0–14; r11 and xmm15 are scratch for emission sequences; r15 holds the memory base.

## Step 5: The whole spec suite passes natively, plain and checked

With the slice working I ran the full suites natively. v1 had one failure, `br_if:477
nested-br_table-value-index(0) = [2], expected [i32:5]`: the function's inner block ends in `switch %6 [],
end2(%3)` — a `br_table` with no labels, which the translator keeps as a switch with only a default — and the edge
copies of a one-successor terminator were only emitted for `jump`. The emitted block was `mov ecx, 1; jmp …` with no
`mov ecx, eax`. Fix: every terminator with one successor does its edge's copies first. After that everything passes.

### Evidence and commits
- `npm run spec:native -- v1` before the fix: `v1: 18829 passed, 1 failed, 430 skipped … 1 refused with another
  message`, `scripts failing: br_if` (28.9 s wall, 8 cores, 4 links at a time).
- After: `npm run spec:native` → `v1: 18830 passed, 0 failed, 430 skipped`, `v2: 27343 passed, 0 failed, 602
  skipped … 2 refused with another message` (43 s); `npm run spec:native -- --checked` the same counts. These are
  the interpreter's counts exactly; the skips are text-format modules.
- Message mismatches (passes with a different text): `elem:353` and `bulk:221` expect "uninitialized element N" (the
  interpreter includes the index; a native trap carries only its code) and the known `select:324`.
- `test/native.test.ts` (nine scripts, ~1.5 s) in `npm test`: `pass 72`, `fail 0`, both modes.
- a01080d — "CTK-006 apps/wasm: native edge copies for one-successor switches; a native subset in npm test".

### Noteworthy decisions or failures
- The brief's order had memory, i64 and floats as a separate step; they were written with the slice and the whole
  suite passed in one go, so steps 2 and 3 collapse into this one.

### Remaining requirements and next action
- Benchmarks: `ours` and `ours-checked` through `bench/run.ts`; the ABI reference doc; README section.

## Step 6: The benchmarks compile: a descriptor relocation, spilled block parameters, and a translator bug

`npm run bench:build` (new: `src/native/bench.ts`) compiles `bench/out/<name>.wasm` into `bench/out/ours/` and
`bench/out/ours-checked/` with the driver's contract (`bench_run`, `bench_init`). Three things stopped it, in order;
after the fixes all thirteen benchmarks give native's checksum at `n_interp` in both builds.

### Prompt Context
**User prompt (verbatim):** see Step 1
**Assistant interpretation:** Order item 4: every benchmark compiles and returns the right checksum, plain and checked.
**Inferred user intent:** Measurable code before tuning.

### What I did
- `bench_init` loaded the descriptor's address with `lea rdi, [rip + ctkw_module_desc]`. Linking failed:
  `relocation R_X86_64_PC32 against symbol 'ctkw_module_desc' can not be used when making a shared object;
  recompile with -fPIC` (a global default-visibility symbol can be interposed). The descriptor now also has a local
  label `.Ldesc` and code refers to that.
- chacha20: `Error: bench_run: no register left for a value that cannot be spilled (%446)`
  (`regalloc.ts` `assignColors`). Cause: spilling a block parameter's arguments reloads each one before the jump,
  so a loop with more live parameters than registers needs them all in registers at once at the back edge. Now a
  spilled parameter lives in its slot: each incoming edge stores its argument there before the predecessor's
  terminator, and its uses reload. Reloads for a parameter's uses are inserted before the stores, so swaps through
  memory keep parallel-copy semantics (I checked both spill orders by hand). Parameters nobody reads are ignored by
  liveness and pairs, and the emitter already skipped them.
- fannkuch: `TkError: select-x64: jump (jump) in next22 uses %151 before it is lowered`. `%151` is not defined
  anywhere in the wasm IR. The new script `scripts/05-verify-ssa.ts` (verifySSA on any module) showed four
  benchmarks with uses of erased values: `fannkuch … jump uses the erased %151` (6 problems), `matmul` (1),
  `nbody` (1), `sieve` (7, e.g. `%80 uses the erased %82`). The spec modules never hit it.

### Why
- The translator bug is in phase 1's code (Braun et al.'s SSA construction in `src/translate.ts`), but it is on
  this branch and blocks the backend, so I fixed it with a regression test.

### What worked
- Diagnosis of the translator bug: removing trivial parameter p re-examines p's users; one of them can be the value
  p was replaced with, which is then removed too. `tryRemoveTrivial(p)` returns that removed value, `readVarRec`
  returns it, and `addOperands` puts it into an edge with `setEdge` (a fresh use of an erased value that no
  `replaceUses` will fix). Fix: `readVar` resolves the recursive read through the forwarding map, as it already did
  for recorded definitions.
- Reproduced with my own small C sieve (clang `--target=wasm32 -O2`, rust-lld), 742 bytes, embedded in
  `test/translate.test.ts`; the test fails without the fix (`✖ a trivial parameter whose replacement is removed as
  well …`) and passes with it.

### What didn't work
- My first reproduction (only the marking loop) did not trigger the bug; the whole sieve with the counting loop and
  the outer `bench_run` loop did. A first link of the C failed with `rust-lld: error: rep.o: undefined symbol:
  memset` (clang turns the init loop into memset); I added a byte-loop memset.

### What I learned
- verifySSA on every translated module in the benchmark build would have caught this at once; the spec runner does
  it, the backend pipeline does not.

### What was tricky to build
- The order of reloads and stores at an edge when parameters are spilled in different rounds (see above).

### What warrants a second pair of eyes
- `spillParam` in `regalloc.ts`: stores before a multi-successor terminator are only allowed when the target has
  that terminator as its only source (critical edges with arguments are split before allocation).

### What should be done in the future
- Run `tk.std.verifySSA` in `compileWasm` behind an option (cheap enough to make it the default in tests).

### Code review instructions
- `src/translate.ts` `readVar`; `src/backend/common/regalloc.ts` `spillNode`/`spillParam`/`registerReads`;
  `npm run bench:build`; the checksum loop in Technical details.

### Technical details
- Checksums at `n_interp`, `bench-native <so> <n> --runs 1 --warmup 0`: all equal to native for ours and
  ours-checked (fib 2415788304, sieve 3900126372, matmul 415240712, nbody 1930846868, mandelbrot 1331864883,
  fannkuch 2446210349, sha256 2246407842, chacha20 2808205119, crc32 2794338781, quicksort 2250878655, xorshift64
  18381138896044025354, jacobi2d 1339933744, binary_trees 1452034711).
- Commits: 8bb7aad (translator), c55ab27 (allocator, bench build, descriptor label, script 05).
- Spec suites after both: interpreter and native unchanged (v1 18830/0/430, v2 27343/0/602).
