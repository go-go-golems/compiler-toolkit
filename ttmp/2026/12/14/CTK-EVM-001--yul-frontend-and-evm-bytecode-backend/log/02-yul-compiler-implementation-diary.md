---
Title: Yul compiler implementation diary
Ticket: CTK-EVM-001
Status: active
Topics:
    - tooling
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/evm/src/index.ts
      Note: Demand graph and sealed pipelines
    - Path: repo://apps/evm/src/ir.ts
      Note: Word operations and block argument construction
    - Path: repo://apps/evm/src/layout.ts
      Note: Symbolic jumps and data layout
    - Path: repo://apps/evm/src/stack.ts
      Note: Stack layouts and internal calls
    - Path: repo://apps/evm/test/compiler.test.ts
      Note: Frontend and bounds checks
    - Path: repo://apps/evm/test/execution.test.ts
      Note: Executable bytecode checks
ExternalSources: []
Summary: Frontend, word SSA, optimization, stack layout and focused validation.
LastUpdated: 2026-12-14T15:09:48.897534532-05:00
WhatFor: Review implementation decisions and reproduce focused tests.
WhenToUse: When editing apps/evm.
---

# Yul compiler implementation diary

## Step 1 — Reuse the toolkit's SSA builder

I am implementing the independent Yul compiler in this checkout. The coordinator owns reference compilation and execution, external qualification, and the report. The first check covered a potential issue with arbitrary-precision switch keys and the toolkit's optimizer.

### Prompt Context

Verbatim user request, also recorded by the coordinator in Step 1 of the integration diary.

> ok, install, create a docmgr ticket + design doc for adding yul + evm support, and the necessary work / additional IRs / compiler stuff. Create  a detailed analysis / design / implementation guide that is for a new intern, explaining all the parts of the system needed to understand what it is, with prose paragraphs and bullet point sand pseudocode and diagrams and api references and file references. It should be very clear and technical. Store in the ticket and the nupload to remarkable.
>
>
> Then, implement in a new agent at an appropriate time (if you need to refactor thiings or so). when done,  write a detailed project report for the obsidian vault as a deep dive technical analysis blog post using a textbook writing style (no analogies, see skill).
>  Commit and push the bsidian vault when done (go-go-parc vault).

I interpret the delegated implementation as a self-contained compiler clients can inspect and extend. The reference compiler should never be needed by a client.

### What I did

Read the design, repository guidance, toolkit manual and API review guide, and Gate chapters 1 and 8 and the feature playbook. Added the private workspace and used `npm install --offline --ignore-scripts --no-audit --no-fund`. A temporary test built a switch on a 256-bit argument, wrote an SSA variable, cloned the module, ran fold, dce, verifySSA, and checked liveness and both outcomes.

### Why

`tk.std.ssaBuilder` and `tk.std.liveness` already operate on block arguments. Reimplementing either would add local state and a second dataflow algorithm. The compiler needs its own word definitions, frontend, stack scheduling and relocation.

### What worked

Node v24.18.0, npm 11.16.0, tmux 3.4 and docmgr doc add were available. The offline install added one package. The focused command below passed at b77a4fa39488f4bf, one test in each mode and one typecheck. A switch key of 2^255 selected the folded value 3. Zero selected the initial 0.

### What didn't work

No failures in the probe.

### What I learned

The current toolkit exports sealed block SSA despite the historical README roadmap. BigInt cases work through the edges fragment. Keep cases and parameters in that representation.

### What was tricky to build

The predecessor list must be complete at seal time. The loop header remains open until the post block supplies its backedge.

### What warrants a second pair of eyes

Check loop exits, case joins, right-to-left effects, multi-result calls and return address placement.

### What should be done in the future

Replace the temporary probe with tests against the actual compiler and update Gate's measured test minimum.

### Code review instructions

Inspect `packages/toolkit/src/std/ssa.ts`, `liveness.ts`, and `frag.ts`. The focused command runs inside tmux in the checkout.

### Technical details

```sh
CTK_THIRD_PARTY=/tmp/ctk-evm-001-tools npm run -s gate -- test --here --base ac318f2 --suites test/apps/evm,typecheck/apps/evm
```

## Step 2 — Check strict Yul before lowering it

I implemented a token stream, recursive parser and separate name and arity checker. One test table exercises word arithmetic and three more cover lexical identities and diagnostics. This is a frontend checkpoint. It does not claim bytecode correctness.

### Prompt Context

See Step 1. The relevant code commit for the workspace and evaluators is 469f2f4.

### What I did

Read both generated Counter sources. Compared control, declaration and object handling with [the Yul grammar](https://docs.soliditylang.org/en/latest/yul.html) and [the EVM opcode list](https://ethereum.org/developers/docs/evm/opcodes/). Added the Cancun builtin table, a syntax tree carrying source positions, lexical lookup and reference maps. Replaced the temporary probe with the initial application tests.

### Why

Binding identity is needed for separate scopes using the same source name and for functions with forward references. A table keyed by tokens keeps syntax cached by the graph free of later writes. One word evaluator per pure operation supplies the constant folder.

### What worked

The Step 1 Gate command passed at bca9ea4639ce8821, four tests in each mode and the typecheck. Arithmetic samples include large modular intermediates, signed division and maximum shifts. Tests also cover malformed tokens, oversized literals, forbidden captures, result counts, duplicate switch cases and invalid transfers.

### What didn't work

The original `git add -- apps/evm .gate.d/10-suites-packages.ts package-lock.json ttmp/2026/12/14/CTK-EVM-001--yul-frontend-and-evm-bytecode-backend/log/02-yul-compiler-implementation-diary.md` returned `fatal: Unable to create '/home/manuel/code/wesen/go-go-golems/compiler-toolkit/.git/index.lock': Read-only file system`. The following path-limited commit reported `error: pathspec 'apps/evm' did not match any file(s) known to git`. Repeating the two commands with escalation succeeded.

### What I learned

Solidity's generated code includes comments at expression boundaries, empty metadata and numeric memoryguard calls. No private memory will be used by the stack scheduler, so memoryguard yields its literal operand.

### What was tricky to build

A for-loop shares its initialization scope with all later parts, while only the loop body accepts break and continue. A nested function needs access to outer functions while captures of outer variables must fail. Each variable records its owning function.

### What warrants a second pair of eyes

Review the binding tables and the resolution of object-local paths. Byte strings are left-aligned in a word, while values of numeric literals occupy its low bits.

### What should be done in the future

Check actual emitted stack layouts and execute compiled examples. Validate the parser nesting bound on supported Node versions.

### Code review instructions

Start in `apps/evm/src/parse.ts`, `check.ts`, then read the table cases in `test/compiler.test.ts`. Repeat the focused command in Step 1.

### Technical details

The lexer keeps one token of lookahead. At most 64 significant hex digits or 78 decimal digits reach BigInt, with a final 256-bit range check. Literal names used by the linker can be longer than a word.

## Step 3 — Emit executable contracts

I completed the path from checked declarations through actual machine bytes. The two compiler definitions share a frontend, run optional transformations on isolated module copies and use a common stack scheduler and assembler. Tests now exercise the emitted code and CLI in both modes.

### Prompt Context

See Step 1. The frontend code commit is 1ebbdf3.

### What I did

Added per-object toolkit modules with `tk.frag.edges`. Lowered each function independently using `tk.std.ssaBuilder` for declarations, loop-carried values, assignment and join parameters. Added an editable optimization pipeline, mandatory SSA and word validation, a liveness-driven stack backend and symbolic layout. Added the lazy graph API, CLI and an instruction subset for testing selected bytecode on hosts without Geth.

### Why

Block-argument SSA exposes assignments to ordinary toolkit passes. The stack scheduler uses `tk.std.liveness` for values that span whole blocks, plus local last-use positions. A callee stores its continuation on the stack. This preserves caller memory and avoids duplicating functions at each call site. Fixed-width PUSH2 references determine section sizes before addresses are known.

### What worked

The Step 1 command passed at d98b9f5c58b6cd3b after three seconds, 15 tests in both modes plus one typecheck. The tests cover multi-result return order with a dead projection, observable argument evaluation, large switch keys, parallel edge assignments, nested loops, recursion, nested data paths, deployment and CLI use. The coordinator reported 588 agreements in its first independent differential run.

### What didn't work

The Step 1 command at 0f95b1e27bc05462 passed the five tests in both modes but typecheck failed. Gate log 81e532-j3 reported `src/ir.ts(70,31): error TS2345`, including `Type 'AnyValue' is not assignable to type 'EdgesValue'.` Annotating the expression and argument vectors as `ValueOf<typeof ir>[]` keeps their fragment members.

On e3533c2b1ee9b65e the same command passed the six tests in both modes but reported `src/stack.ts(48,6): error TS2322: Type 'symbol | AnyValue' is not assignable to type 'Slot'.` The same diagnostic at column 20 referred to the other destination of a destructuring swap. A temporary of type Slot preserves the unique marker types.

### What I learned

An edge needs both arguments bound to the destination's parameters and other SSA values live across the transfer. In the latter set, two paths can carry different input positions into the same stack slot. A permutation of word identities handles this correctly, including repetitions.

### What was tricky to build

The call result tuple occupies as many physical slots as declared results even if DCE deletes projections. Slots for unused projections must still be popped. The scheduler checks the projections used at a call and preserves the position of every result. Conditional transfers use their own shuffle sequences. Their saved pre-transfer stack excludes the consumed condition or selector.

### What warrants a second pair of eyes

Review the identity permutation, how the switch selector survives successive tests, and the static stack bound calculation. Runtime recursion depth still depends on the actual input and the VM.

### What should be done in the future

Probe the limits, check that a deliberate backend fault is detected, write the public usage guide and hand the final tree to the coordinator for independent verification.

### Code review instructions

Follow `src/index.ts` through `ir.ts`, `stack.ts` and `layout.ts` in apps/evm. Read `test/execution.test.ts` for how the focused suite executes emitted instructions with a bounded budget. The coordinator's differential harness is the full VM check.

### Technical details

Code calls use `[caller prefix, reversed arguments, continuation]` at entry and leave `[caller prefix, declared results]` after return. There are no private guest memory offsets. All named objects have an independent address origin, and the listing uses absolute byte offsets in the finished artifact.

## Step 4 — Exercise negative, boundary and upstream cases

I added compile-time operation signatures from the Cancun catalogue and made the formatter run only on demand. I also added checks for internal call signatures and projections. These changes accompany targeted regressions from the coordinator's upstream comparison.

### Prompt Context

See Step 1. The compiler, CLI and first executable tests are in c11a360.

### What I did

Probed `tk.fragment().define` with a typed `evm.add` operation. Once this passed, applied the mechanism to the catalogue. Added positive and negative type checks, plan guard timing, hostile constant and call edits, liveness at DUP16 and beyond SWAP16, bounds for complete objects, nested syntax and static call depth. Verified the image and deployment limits independently against [EIP-170](https://eips.ethereum.org/EIPS/eip-170) and [EIP-3860](https://eips.ethereum.org/EIPS/eip-3860).

Read the relevant cases in the coordinator's pinned Solidity v0.9.0 Yul corpus. Added tests for bad dot placement, reserved instruction names, unbalanced Unicode direction overrides inside comments, a function declared inside the post block of a loop nested in an outer initialization block, and differently encoded references to one data section.

### Why

A single catalogue already determines the operand counts at runtime. Deriving builder arities from the same entries makes misuse a TypeScript error too. The assembler's relocation limit determines the largest standalone experiment it can express. The deployment limits apply to different artifacts and the compiler has no reliable way to infer the intended use of each object.

### What worked

Every run here used the command in Step 1. Temporary probe f596478ef75723e3 passed the fragment signature and nesting tests. Tree 36bc8d204106b29f passed 21 tests in each mode plus typecheck. The full set on tree 9e4c8adfd49868a2 passed 27 tests in each mode plus typecheck in four seconds locally. Job 4bbe18-j2 reported these per-file durations in milliseconds.

| Test file | Checks off | Checks on |
| --- | ---: | ---: |
| compiler.test.ts | 980.353334 | 2641.982109 |
| execution.test.ts | 1094.377264 | 2543.327505 |

### What didn't work

I deliberately changed SUB's opcode from 0x03 to 0x01 with `sed -i "s/'sub', pure(0x03/'sub', pure(0x01/" apps/evm/src/builtins.ts`. The Step 1 command failed on tree 1b7c722649d282eb. Both checks modes reported 13 passed, 2 failed. The argument order test reported `9n !== 5n` and recursion reported `AssertionError [ERR_ASSERTION]: exceeded fixture instruction budget`. Typecheck still passed. I restored 0x03 immediately and checked the file diff was empty.

The first upstream comparison identified frontend mismatches including `yulSyntaxTests/dot_trailing_function.yul`, `yulSyntaxTests/function_defined_in_init_nested_1.yul` and `yulOptimizerTests/disambiguator/string_as_hex_and_hex_as_string.yul`. The coordinator records the external command and complete results in its own log. The failures involved acceptance and rejection, and each has a focused regression.

### What I learned

Exactly 256 combined nested levels were sufficient to exercise the complete parser, binding and lowering path for separate object, block and call shapes. The next level raises a source diagnostic before descending. A simple chain of 1,023 nested calls fits on the EVM stack. One additional call overflows at the jump target push. The static bound sums caller prefixes on acyclic paths. Repeated recursive backedges must not be counted as independent nested frames when their actual dynamic depth depends on inputs.

### What was tricky to build

A loop context is owned by the innermost loop. A post block of an inner loop may contain function declarations even when the complete inner loop occurs in an outer initialization. Hex-encoded names accepted as data references must decode to the same bytes as quoted and escaped names. Object and data declarations retain the quoted-name syntax.

### What warrants a second pair of eyes

Review the compiler's typed builder signatures and the instructions attached to the lazy listing. At the resource boundary, the compiler supports bounded syntax, conventional Cancun stack manipulations and PUSH2 symbolic references. Fully dynamic recursion and forwarded gas remain execution constraints.

### What should be done in the future

The coordinator owns the final upstream, differential and cross-architecture requests. Extend beyond the current domain only with explicit handling for code linking, immutable patch sites or safe memory reservation.

### Code review instructions

Read the three callers and domain limits in apps/evm/README.md. Reproduce the scoped checks using the Step 1 command. The Gate workspace line tracks one test per declared behavior and the two checks modes for x64 and arm64.

### Technical details

A maximal 65,535-byte image, consisting of STOP and 65,534 data bytes, assembles. Adding one byte fails. A live value at depth 16 can be duplicated. Demanding DUP17 or SWAP17 produces a source-located error. The bytecode path performs no textual listing formatting.

## Step 5 — Hand off the verified workspace

The compiler and tests are committed at 352fb2d, following c11a360, 1ebbdf3 and 469f2f4. The coordinator reports that the syntax section of the repeated upstream run has 101 cases accepted by both compilers, 218 rejected by both and seven exclusions. See Step 4 for the focused Gate command and measured outcomes. I closed all nine completed local Gate sessions and handed the final native checkpoint to the coordinator.

The final public caller is `evm.compiler(source, evm.standard).get('bytecode')`. The baseline and edited variants use the identical compilation and validation path. No shared toolkit code changed.
