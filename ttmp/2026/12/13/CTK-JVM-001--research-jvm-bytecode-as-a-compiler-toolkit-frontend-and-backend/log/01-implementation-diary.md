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
RelatedFiles: []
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
