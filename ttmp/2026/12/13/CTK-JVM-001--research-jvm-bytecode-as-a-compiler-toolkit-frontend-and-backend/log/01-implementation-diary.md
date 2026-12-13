---
Title: Implementation diary
Ticket: CTK-JVM-001
Status: active
Topics:
    - backend
    - tooling
DocType: log
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://ttmp/2026/12/13/CTK-JVM-001--research-jvm-bytecode-as-a-compiler-toolkit-frontend-and-backend/scripts/01-import.mjs
      Note: Trusted class reader and checked Mid construction
    - Path: repo://ttmp/2026/12/13/CTK-JVM-001--research-jvm-bytecode-as-a-compiler-toolkit-frontend-and-backend/scripts/02-emit.mjs
      Note: Class file emitter and stack maps
    - Path: repo://ttmp/2026/12/13/CTK-JVM-001--research-jvm-bytecode-as-a-compiler-toolkit-frontend-and-backend/scripts/03-roundtrip.mjs
      Note: Behavioral comparison against OpenJDK
    - Path: repo://ttmp/2026/12/13/CTK-JVM-001--research-jvm-bytecode-as-a-compiler-toolkit-frontend-and-backend/sources/resident-run.txt
      Note: Observed disassembly and execution
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-13T17:06:28.322559135-05:00
WhatFor: ""
WhenToUse: ""
---

# Implementation diary

## Step 1. Identify the two directions and select an observable join

I created this ticket at local revision `a4ece2a`. A class method with a conditional expression exposes an operand-stack merge while retaining an unambiguous reference result. A separately constructed Mid function will check the backend's independence from the imported file.

### Prompt Context

**User prompts, verbatim**

> Do you think we can stasrt an agent to research how to port scheme to ctk, and how to port common lisp. Two in depth documnts, textbook authoring style, references, experiments, etc...

> create a ticket and store scripts and experiments and design / analysis docs in the tickets. commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)

> also another one to add a JVM frontend _and_ a JVM backend.

I interpreted the last request as applying the same research process to both directions of JVM integration, including runnable experiments under this ticket. The parent coordinates commits for this shared checkout.

### What I did

Used `docmgr ticket create --ticket CTK-JVM-001 --title 'Research JVM bytecode as a compiler-toolkit frontend and backend' --topics backend,tooling`, added the design and log with `docmgr doc add`, and related the Mid builder, control and numeric sources and the Wasm translator. Read the gate guide and feature-test playbook. Examined the toolkit guide on parameterized edges, `ProgramBuilder`, `MidControl` and the Mid numeric evaluation table. The first local search found no previous JVM design under the project's Markdown files.

### Why

A Java parser would address a larger source-language problem. The class file is the interface common to both projects. A static integer function keeps method lookup and object lifetimes out of the first comparison. An explicit join exercises the relationship between an incoming operand stack, a Mid block parameter and the output stack map.

### What worked

`java --version` and `javac --version` both reported OpenJDK 21.0.13.1. `command -v java javac javap docmgr tmux` found all five tools. Oracle's Java 21 JVM specification chapters 2, 4, 5 and 6 loaded, as did the Java 24 class file API documentation. The [design](../design-doc/01-from-jvm-bytecode-to-mid-and-back-to-verified-class-files.md) links the primary references at each claim.

### What didn't work

The initial source lookup `rg -n '^export' apps/wasm/src/{read,translate,validation,translate/*}.ts` printed `zsh:1: no matches found: apps/wasm/src/translate/*.ts`. Listing the directory showed `binary.ts`, `validate.ts` and `translate.ts` as sibling files. Searching those succeeded. Opening `https://openjdk.org/jeps/484` returned “Internal Error” in the web tool. I used the official Oracle API reference for the shipped library.

### What I learned

Mid already has typed block parameters, signed arithmetic and a verifier. The remaining question is how a JVM implementation expresses edge values and the corresponding type states. JDK 21 also predates the standardized Java 24 class file API.

### What was tricky to build

The input and output artifact share a format but require independent proofs. A byte-for-byte match would reject legal instruction selection. I selected behavioral comparisons and the JVM verifier instead.

### What warrants a second pair of eyes

Inspect the exact bytecode accepted by the ticket fixture. A future importer must bound class file reads and validate instruction targets before trusting code from outside the repository.

### What should be done in the future

Run the class-to-Mid and Mid-to-class experiments through the dedicated local gate, retain disassembly and observations, and review the architecture against the results.

### Code review instructions

Read the opening `score` example in the design, then `packages/mid/src/control.ts` and `packages/mid/src/program.ts`. Compare `typedParams` in `packages/mid/src/ir.ts` with the semantics of `block.to` in the toolkit guide.

### Technical details

The selected class version is 65.0, corresponding to ordinary Java 21 classes. The JVM method descriptor `(I)I` maps to one Mid `i32` parameter and one `i32` result. No test verdict is claimed at this checkpoint.

## Step 2. Compile the two methods and expose a semantic mismatch

The parent committed the research setup as `26bfc59`. I built a fixture-specific Java 21 class reader, a Mid translator, a small JVM class emitter and a differential runner. The first unmodified experiment passed. Replacing target subtraction with addition in a temporary fault run made the differential comparison fail even though Java accepted the type-correct program. I restored subtraction immediately.

### Prompt Context

See [Step 1](#step-1-identify-the-two-directions-and-select-an-observable-join). This step checks both directions against a real verifier. It includes an independently built Mid method and a signed division example outside the supported arithmetic subset.

### What I did

- `scripts/01-import.mjs` reads the trusted fixture with bounded input slices. It discovers instruction boundaries, turns forward control flow into block edges, and assigns typed parameters to nonempty incoming stacks. Both programs pass through `tk.std.verifySSA` and `verifyMid`.
- `scripts/02-emit.mjs` emits a fresh class from Mid. It builds its own constant pool and code array, assigns operand stack depths at block entries, resolves signed branch offsets and generates a full frame at every non-entry block.
- `scripts/03-roundtrip.mjs` runs javac on the fixture, translates it, independently builds `x*x - x` in Mid, emits both classes, and shows the disassembly and actual results. A separately compiled runner calls all three classes under `java -Xverify:all`. The JVM and JS harness compare integers exactly.
- I linked `gate/73-jvm.ts` using `npm run -s gate -- link ttmp/2026/12/13/CTK-JVM-001--research-jvm-bytecode-as-a-compiler-toolkit-frontend-and-backend/gate`. The gate command was `npm run -s gate -- test --here --base a4ece2a --suites jvm/roundtrip` in tmux. The ticket-local gate runs both toolkit modes.

### Why

Only input programs for which every operation is pure and total are safe for the current recursive expression emitter. The independent polynomial needs no class input and its expected mathematical result is reduced with `BigInt.asIntN(32, …)`. The arithmetic fault asks whether the oracle detects a valid but incorrect emitted method.

### What worked

The first gate completed in nine seconds on tree `61443944d39b3e10`, job `ac294c-j2`. Both modes reported `PASS 15 inputs per method`. The inputs straddle the sign and carry boundaries of the actual formulas, including the first wrapped products and extreme int values. The input method occupied 16 code bytes. The first emitted version occupied 25 code bytes with full frames at offsets 8, 14 and 20. The independent JVM method occupied six code bytes. See [first transcript](../sources/first-run.txt) and [verdict](../sources/first.txt).

### What didn't work

The expected semantic counterexample is `Integer.MIN_VALUE / -1`. Java returned −2147483648, while `i32.div_s` reported `integer overflow`. This was asserted by the runner, not treated as an implementation failure.

I planted an emitter fault with `sed -i "s/'i32.sub', 0x64/'i32.sub', 0x60/" ttmp/2026/12/13/CTK-JVM-001--research-jvm-bytecode-as-a-compiler-toolkit-frontend-and-backend/scripts/02-emit.mjs`, repeated the same gate command, and saw `AssertionError [ERR_ASSERTION]: Expected values to be strictly equal:` followed by `6 !== -6` at `03-roundtrip.mjs:63:12`. The [failure excerpt](../sources/fault-excerpt.txt) and [verdict](../sources/fault.txt) show tree `a083935735cda1f3`. I reversed the substitution and checked the target opcode was `0x64`. The failing mutation is absent from the repository scripts.

### What I learned

The JVM verifier establishes type consistency. It cannot distinguish two valid integer operations with different numerical meanings. The signed division counterexample shows that a JVM frontend needs explicit semantic lowering even for some common integer operations.

### What was tricky to build

The JVM specifies a branch displacement relative to the branch opcode. The stack map frame deltas use the offset of the previous frame plus one. Both require final code layout. The branch arms appear in opposite order in Mid and javac output, so copying frame offsets from the input would be incorrect.

### What warrants a second pair of eyes

The reader is a trusted-fixture reader. It does not validate a complete Java class. Emission assumes the scalar expression grammar. Recursive evaluation of shared values can duplicate work. Cross-block values other than the parameter and a single edge argument need a more general allocation strategy.

### What should be done in the future

Measure a small layout change using the same gate and the restored arithmetic opcode. Compare code size and use a fresh class verification run. Document the constraints that would make this approach suitable for more methods.

### Code review instructions

Check the input disassembly, the serialized join parameter in `Imported` and the three full-frame offsets. In the fault run, compare the first divergent emitted value with the still-correct input Java and Mid columns.

### Technical details

Observed JDK and javac version 21.0.13.1. Runtime-generated Java sources and classes are confined to a temporary job directory and cleaned up in a finally block. The persisted transcript removes trailing whitespace from the gate log. The gate uses a ticket-only dependency on `packages/mid` and prints the JDK version because the repository does not track a Java toolchain in its standard fingerprint list.

## Step 3. Keep one incoming value on the operand stack

The baseline was committed as `a144c8f`. Its emitted join started by storing the incoming integer into local 1, then immediately loaded that local again. I changed the scheduler for pure integer expressions and added a counterexample where the argument has two uses.

### Prompt Context

See [Step 1](#step-1-identify-the-two-directions-and-select-an-observable-join). This experiment measures the cost of a translation choice on class files that the JVM actually verifies.

### What I did

Added `firstAndOnlyUse` in `02-emit.mjs`. For a return block, it walks the leftmost expression path, checking that each computed node and the incoming argument have exactly one use. When the argument can stay on the operand stack it emits no local transfer. Added a Mid-built square function whose sole block parameter is used twice, and checked the result against `Math.imul`. Reran `npm run -s gate -- test --here --base a4ece2a --suites jvm/roundtrip` after the intentional fault was removed, and unlinked only `73-jvm.local.ts`.

### Why

A stack value that is already the next operand needs no transfer. When a shared arithmetic node would be emitted twice, one SSA use of the parameter alone would be insufficient evidence. The extra test protects the fallback to a local. The emitter intentionally retains its original branch layout.

### What worked

[The final gate](../sources/resident.txt) passed on tree `52e9b0712cd5375f`, job `40dc75-j2`, in 13 seconds including Java tool startup and compilation in both modes. Each mode checked 15 inputs for each of three generated classes. The imported method went from 25 to 23 code bytes and two to one locals, with `max_stack` unchanged at two. Its class file shrank from 182 bytes to 180. The square method retained a store and two local loads, verified and produced the expected wrapped square. Its code occupies nine bytes.

### What didn't work

No new failure. A follow-up source search that included `packages/toolkit/src/values.ts` printed `rg: packages/toolkit/src/values.ts: No such file or directory (os error 2)`. The toolkit's use-list implementation is in singular `value.ts`. The earlier intentional subtraction failure remains in Step 2.

### What I learned

The frame at PC 20 is unchanged. It describes the state on entry, which is the same before both versions of the join. Capturing code bytes independently from whole class size matters because javac also emitted a constructor.

### What was tricky to build

A use count applies to the SSA graph. The recursive emitter can duplicate evaluation of a shared subexpression. The proof walks only single-use nodes and follows the operand evaluated first. Any other use order or a repeated use currently goes through a local.

### What warrants a second pair of eyes

The measured reduction applies to this fixture. A target for arbitrary effects needs dominance, liveness and legal scheduling. The emitter is internal to the experiment and assumes the checked fixture shapes. A future production emitter should reject unhandled effects during operation selection.

### What should be done in the future

Use the evidence to distinguish the arithmetic-only contract from support for method calls, exceptions and a JVM heap. Summarize the staged implementation and verification choices.

### Code review instructions

Compare [baseline](../sources/first-run.txt) with [revised execution](../sources/resident-run.txt), especially the instructions beginning at PC 20 of `Imported`. Compare `Shared` to see the two reloads. Both transcripts include the serialized Mid value numbers and javap output.

### Technical details

The gate report is an exit-code suite. Each of the two node invocations internally checks every result with strict equality and invokes `java -Xverify:all` on all classes. Wall time is a local gate observation only. No throughput measurement was performed.

## Step 4. Review the evidence and propose the production boundaries

The coordinator committed the single-use scheduling change and repeated-use case as `92ab989`. I finished [the design and analysis](../design-doc/01-from-jvm-bytecode-to-mid-and-back-to-verified-class-files.md) and checked the package boundaries against the existing implementation. This step changes documentation only.

### Prompt Context

See [Step 1](#step-1-identify-the-two-directions-and-select-an-observable-join). The two directions require one account of the shared representation and separately checkable evidence for each translation.

### What I did

Traced input PC 13 through a Mid block parameter to output PC 20. Reconstructed the explicit frame deltas from the final disassembly. Read the current common edge-copy code and Wasm stackification, Mid local SSA, GC root handling, exception tags and workbench backend entry points. Checked the relevant Java 21 specification passages and Java 24 class-file API documentation. Marked every larger capability as a proposal. Linked the runner, scripts and observations from the ticket index.

### Why

The production plan needs to identify where another frontend can reuse the target, where another backend can consume imported Mid, and where language semantics require new operations. Keeping the class model shared between the two codecs avoids repeating descriptor and instruction definitions. The actual experiment uses a smaller, trusted fixture reader and emitter directly in the ticket.

### What worked

All relative file links resolved and the Markdown code fences were paired. `docmgr task check --ticket CTK-JVM-001 --id mitb` marked the final task complete. `docmgr doctor --ticket CTK-JVM-001 --stale-after 30` reported `All checks passed`. The gate link check `test ! -L .gate.d/73-jvm.local.ts` succeeded. The original, fault and revised results remain under `sources/`. No generated class or temporary gate link is needed to read the analysis.

### What didn't work

A wildcard check `ls .gate.d/*73-jvm* 2>/dev/null || true` printed `zsh:1: no matches found: .gate.d/*73-jvm*`. I checked the literal link name instead. The first `git diff --check -- ttmp/2026/12/13/CTK-JVM-001--research-jvm-bytecode-as-a-compiler-toolkit-frontend-and-backend` reported `ttmp/2026/12/13/CTK-JVM-001--research-jvm-bytecode-as-a-compiler-toolkit-frontend-and-backend/design-doc/01-from-jvm-bytecode-to-mid-and-back-to-verified-class-files.md:422: new blank line at EOF.` I removed the extra blank line and repeated the check.

### What I learned

A short method isolates three different questions. The incoming stack type determines whether the class verifies. The SSA edge argument determines which value the program uses. A change to the arithmetic opcode can preserve the first property while violating the second. The division example shows why even correct instruction selection starts with checking the meaning of both operations.

### What was tricky to build

**Reader review.** The original progression needed a clearer distinction between a stack argument at a join and a changing local at a loop header. The added `sumTo` example uses an empty stack and two loop-carried locals. The independent expression listing explains the backend before the more involved join. I also identified the extra jumps and constant that explain the size difference from javac.

**Technical corrections.** I removed an imprecise operation count, counted `n` as one of the two evolving locals in `sumTo` and added the entry-prologue case for a branch back to bytecode PC 0. The review of `packages/mid/src/ssa.ts` confirmed the requirement to adopt externally created blocks before incoming edges and report outgoing edges before sealing. These details concern the proposed loop implementation.

### What warrants a second pair of eyes

The measured case is deliberately narrow. The first production implementation needs independent verifier dataflow, scheduling restrictions for effectful operations, checks on arbitrary inputs, and explicit runtime decisions for division, object identity and exceptions. The type-state and runtime sections explain the observable cases that should drive that review.

### What should be done in the future

Begin with the class-file model and a scalar JVM target. Implement the verifier and importer for static integer methods and run them through both a native CTK target and the JVM. Add the comparison view after the stage artifacts and source locations have a stable contract.

### Code review instructions

Read Sections 2 and 4 alongside [the emitted and imported listings](../sources/resident-run.txt). Compare [the deliberate failure](../sources/fault-excerpt.txt) with the arithmetic example in Section 5. Sections 6 and 7 distinguish semantic mismatches from missing infrastructure. Section 8 identifies ownership and milestones.

### Technical details

This research used OpenJDK 21.0.13.1 on the local x64 gate and toolkit source imports. The Java 24 class-file API is a documented alternative and was not executed. The experiment did not attempt native execution, a speed comparison, arbitrary class verification or a production package export. The coordinator owns final commits and publication.
