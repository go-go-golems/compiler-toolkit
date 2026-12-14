---
Title: JVM implementation diary
Ticket: CTK-JVM-002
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
LastUpdated: 2026-12-13T17:25:16.09909134-05:00
WhatFor: ""
WhenToUse: ""
---

# JVM implementation diary

## Step 1. Select the first implementation profile

The coordinator closed the research ticket in `24c0891`. Starting at `bbaa365` I created CTK-JVM-002 for the two JVM workspace implementations. The coordinator owns the root lockfile, gate registration and commits.

### Prompt Context

**User prompts, verbatim**

> also another one to add a JVM frontend _and_ a JVM backend.

> which tickets can we start ? all three? we only wrote design docs, right?

The coordinator proposed assigning one implementation ticket to each agent. The user replied as follows.

> ok

The standing instruction is quoted here.

> create a ticket and store scripts and experiments and design / analysis docs in the tickets. commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)

### What I did

Created the docmgr ticket, design, log and four tasks. Prepared `packages/jvm` and `apps/jvm` manifests with standard source-based type checks, clean ES2022 checks and both toolkit test modes. Revisited the gate guide and playbook and reviewed `MidControl`, `SsaBuilder`, `ProgramBuilder`, Wasm locals and the existing backend package.

### Why

The target must accept an independent Mid program. The importer must also be useful without any Java runtime on the compiler host. The two clients share a class-file encoding contract. The JDK is needed only for the independent conformance test.

### What worked

The existing `packages/*` and `apps/*` workspace globs cover both packages. The previous study verified the local OpenJDK 21 tools on the actual fixture and identified both the SSA and class-file boundaries.

### What didn't work

A first search `rg 'b.call|call\\(' packages/mid/test/program.test.ts packages/mid/src/ir.ts` included a nonexistent test file and printed `rg: packages/mid/test/program.test.ts: No such file or directory (os error 2)`. Searching `packages/mid/test` instead found several existing uses of direct Mid calls.

### What I learned

`MidControl` can register externally named labels with an attached `SsaBuilder`. Open labels allow a loop header to be bound before its backedge exists. An explicit entry prologue is needed when bytecode can jump to PC 0.

### What was tricky to build

The research emitter assumed one argument, one word per edge and pure expression trees. The new target needs stable storage for arbitrary cross-block uses, including the incoming arguments of a loop carried in a different order.

### What warrants a second pair of eyes

The JDK differential must remain separate from ordinary workspace tests. The coordinator will launch the requests and communicate the actual receipts.

### What should be done in the future

Build the bounded class codec, then the target and importer. Exercise both independently and together.

### Code review instructions

Start at the two package manifests and the [design](../design-doc/01-compile-java-21-integer-methods-through-mid-and-back.md). Check the initial profile against the previous ticket's measured limitations.

### Technical details

The workspaces are `@go-go-golems/ctk-jvm` and `@go-go-golems/ctk-jvm-frontend`. Both use `ctk-source` and direct public Mid and toolkit imports.

## Step 2. Implement the class model, target and scalar importer

The workspace registration and ticket scaffold landed in `9178503`. I implemented the source and ordinary tests in both workspaces and handed their test requests to the coordinator.

### Prompt Context

See [Step 1](#step-1-select-the-first-implementation-profile) for the request. The shared ticket covers both directions of the translation.

### What I did

Added `classfile.ts` for big-endian access, Java modified UTF-8, static method and constant pool references, descriptors and Code attributes. Added `code.ts` for local slots, operand stack depth, conditional expansion, wide branch patching and verification frame emission. The package entry point compiles a Mid program by function index. The frontend decodes JVM instructions once, determines the reachable blocks and entry types, and builds Mid with explicit stack parameters and local-variable SSA. Six target tests and five importer tests cover the two APIs.

### Why

The research emitter evaluated arithmetic trees recursively. The production emitter visits operations in order, preserving shared computations and direct calls. Loading all arguments before writing edge destinations gives simultaneous assignment even in a cyclic loop transfer. Encoding `goto_w` for block transfers avoids repeating layout when branches widen.

### What worked

Existing `MidControl` labels accept explicit stack parameters alongside `SsaBuilder` locals. The builder already maintains its edge lists. The importer calls `edgesOut` after conditional terminators emitted directly through `b.br`. `ProgramBuilder` supplies every method index before any function body is built, so a caller can precede its callee in the file.

### What didn't work

The source search `rg -n 'values\\(|terminator|params|entry' packages/toolkit/src/block.ts` printed `rg: packages/toolkit/src/block.ts: IO error for operation on packages/toolkit/src/block.ts: No such file or directory (os error 2)`. Block values and parameters are in `packages/toolkit/src/function.ts`. I checked how `writeMid` enumerates parameters, values and terminators before using those interfaces.

### What I learned

A full frame for every branch would repeat the entire local array. Initializing all non-parameter slots in a prologue means that the first explicit frame can declare those slots once. Later frames use the same local types and either an empty stack or one integer. The cost is additional emitted instructions in the prologue.

### What was tricky to build

An arbitrary JVM local can be unreadable until assigned on every predecessor. The frontend intersects definite-initialization bit sets and checks loads and increments against those sets before creating variables. This prevents the Mid builder's default zero from silently repairing an invalid input.

### What warrants a second pair of eyes

The static integer profile reads verified inputs and checks the subset that it uses. It does not claim to verify arbitrary class files. The branch target and stack map implementation must be checked independently by OpenJDK.

### What should be done in the future

Review the two ordinary gate results and run the companion OpenJDK comparison. Measure method size, local counts and the number of compared values.

### Code review instructions

Review the class-file package, then `Code.choose` and the target's edge-copy loop. In `apps/jvm/src/decode.ts` inspect the local-intersection worklist before reading `translate` in the frontend entry point.

### Technical details

Requested `test/packages/jvm,typecheck/packages/jvm` and `test/apps/jvm,typecheck/apps/jvm` from the coordinator. The JVM-specific suite follows separately.

## Step 3. Correct the class encoding and validate against OpenJDK

The coordinator committed the working compiler sources and tests in `436efd0`. I added the separate Java 21 gate, retained the output and wrote the workspace usage guides and the implementation report.

### Prompt Context

See [Step 1](#step-1-select-the-first-implementation-profile). Running independent examples through both directions is essential to the original JVM request.

### What I did

The coordinator ran `npm run -s gate -- test --here --base bbaa365 --suites test/packages/jvm,typecheck/packages/jvm,test/apps/common-lisp,typecheck/apps/common-lisp`. After the corrections the combined run also included `test/apps/jvm,typecheck/apps/jvm,test/apps/scheme,typecheck/apps/scheme`. I added [the differential driver](../scripts/01-openjdk.mjs) and [the JVM suite](../gate/73-jvm.ts). The coordinator linked this ticket's gate and ran `npm run -s gate -- test --here --base bbaa365 --suites jvm/openjdk`.

### Why

Ordinary tests can exercise the entire compiler path without an installed JVM. OpenJDK gives an independent verifier, linker and execution engine. A Mid-built function exchanging arguments on a loop backedge exercises simultaneous assignment independently of javac's translation.

### What worked

[The second workspace run](../../CTK-ROADMAP-001--composable-compilers-and-elixir/sources/language-second.txt) passed both JVM type checks and 11 tests per toolkit mode. [The first JVM run](../sources/jdk.txt) passed on tree `ce470aefbde0b99b`. Job `c4bc59-j2` [recorded](../sources/openjdk-run.txt) OpenJDK 21.0.13.1, five imported methods and one independent method. The script checked 15 base inputs against four computations in each mode. Reimporting both emitted classes also agreed.

### What didn't work

[The first workspace run](../../CTK-ROADMAP-001--composable-compilers-and-elixir/sources/language-first.txt) showed four of six tests passing per mode. Job `79a56e-j3` reported `Error: truncated JVM data at 220` and `Error: truncated JVM data at 134`. Both originated in the final attributes count of `readClass`. The writer omitted the class-level zero after the methods. I added the missing `u2(0)`. Job `79a56e-j5` reported `src/code.ts(71,11): error TS2367: This comparison appears to be unintentional because the types '0' and '1' have no overlap.` The compiler retained a narrowed height across callbacks. I put the check in `expectHeight` so each comparison reads the current height.

### What I learned

The five method bodies grew from 65 to 286 bytes. The zero-argument constant function alone grew from three to nine. A five-byte unconditional transfer to its immediately adjacent successor plus one extra byte for `ldc_w` accounts for that difference. The [report](../design-doc/01-compile-java-21-integer-methods-through-mid-and-back.md) separates code size, local counts and stack usage.

### What was tricky to build

For the planted fault I first considered subtraction. That changes the decrement controlling `swap` and could cause a very long execution. Before any test submission I switched to a type-compatible XOR-to-OR mutation by applying `sed -i "s/v.kind === 'i32.sub' ? 0x60/v.kind === 'i32.xor' ? 0x80/" packages/jvm/src/index.ts` to the temporary line. The resulting misselection was `if (op) c.op(v.kind === 'i32.xor' ? 0x80 : op, -1);`. The coordinator ran `npm run -s gate -- test --here --base bbaa365 --suites test/apps/jvm,jvm/openjdk`. On [tree ce38d979935fc780](../sources/jdk-fault.txt), [the unit comparison](../sources/7970a6-j2.txt) reported `+   -1` and `-   69999`. [The JDK comparison](../sources/7970a6-j3.txt) printed `AssertionError [ERR_ASSERTION]: mix JVM -4` followed by `+ 69985` and `- 1610682722`. Both caught the intentional bug.

### What warrants a second pair of eyes

The emitted class requires verified input, the declared integer profile and enough class-file space for the current conservative prologue. The tests cover local x64 OpenJDK only. No execution speed measurement is claimed.

### What should be done in the future

Remove jumps to adjacent successors, measure the effect of stack scheduling and register a JDK fingerprint before making the JVM comparison a shared CI requirement.

### Code review instructions

Read the workspace READMEs and review the report's `swap` transfer against `edge` in the backend. Compare the retained successful and faulty JVM transcripts. I restored the original opcode line and ran `git diff --exit-code 436efd0 -- packages/jvm/src apps/jvm/src` with no differences. The coordinator reran `npm run -s gate -- test --here --base bbaa365 --suites test/apps/jvm,test/packages/jvm,typecheck/apps/jvm,typecheck/packages/jvm,jvm/openjdk`. [All nine gate items passed](../sources/jdk-repaired.txt) on tree `10698e10d95c5591` in eight seconds. The coordinator removed `73-jvm.local.ts`.

### Technical details

[Job 2f5eb3-j4](../sources/2f5eb3-j4.txt) measured `import.test.ts` at 918 and 928 ms. [Job 2f5eb3-j5](../sources/2f5eb3-j5.txt) measured `classfile.test.ts` at 381 and 289 ms and `backend.test.ts` at 829 and 684 ms with checks off and on respectively. These are local test costs. The driver creates and cleans a temporary directory. The retained logs have trailing whitespace stripped.

## Step 4. Add a pinned OpenJDK compiler comparison

The original implementation report and differential test were committed in `16fc40f`. The coordinator asked for broader upstream coverage on top of that completed work.

### Prompt Context

**User prompt, verbatim**

> ok, can we pull in some coverage tests? what are the test suites for each language that people commonly use?

### What I did

I reviewed the [OpenJDK regression harness FAQ](https://github.com/openjdk/jtreg/blob/master/src/share/doc/javatest/regtest/faq.md) and the test directory for HotSpot C2 integer optimizations. The [manifest](../scripts/jtreg.json) pins ten Java files by revision and SHA-256 and lists the methods omitted within the extracted profile. Each source header declares GPL version 2 only. The gate fetches the originals into the third-party cache and verifies the hashes again before generating any temporary Java files. The workspace contains no upstream Java source.

### Why

The arithmetic expressions exercise shift distances, multiplication by constants, bitwise identities and algebraic reordering. Their static integer signatures are compatible with the existing importer once the instance-method test harness is separated from the computation. This gives the comparison a real upstream source without depending on HotSpot's own compiler IR or jtreg libraries.

### What worked

The coordinator linked `73-jvm.ts` and ran `npm run -s gate -- test --here --base bbaa365 --suites jvm/jtreg`. [The first gate](../sources/jtreg.txt) passed on tree `988d27b85d0aa4b6` in six seconds. Both toolkit modes executed the selected methods. The first extraction matched 114 bodies across the ten sources.

### What didn't work

An initial `curl -fsSL 'https://api.github.com/repos/openjdk/jdk/commits?path=test/hotspot/jtreg/compiler/c2/irTests/AddINodeIdealizationTests.java&per_page=1'` inside the network-restricted sandbox printed `curl: (6) Could not resolve host: api.github.com`. The authorized network retry returned revision `f563cf09856563245a02ed11a56265597d214b24`. A review of the declarations found that `combineConstants` in the multiplication test has no space before its opening brace and was missed by the first selector.

### What I learned

The OpenJDK classes combine scalar algebra with C2-specific compiler assertions, harness state and sometimes library calls. The scalar methods can be extracted unchanged while adapting their enclosing class and method flags. The resulting run tests numerical behavior. It cannot establish that C2 itself performed particular optimizer rewrites.

### What was tricky to build

The temporary driver invokes every selected method on the original Java wrapper and its CTK-generated counterpart. Matching method names alone would miss a malformed class. Java compiles the driver against the generated classes and verifies them at execution. The script separately evaluates the imported graph and the graph obtained from reading emitted bytecode back through the frontend.

### What warrants a second pair of eyes

The source extraction is tied to the ten pinned files. Changing the revision requires reviewing each method list and each digest. The test vectors reuse deterministic cases and supplement the upstream random calls with shift boundaries. Inputs repeat when a method accepts fewer than four arguments.

### What should be done in the future

Extend the importer to cover additional operations only after their semantics are settled. Keep library-dependent cases out of the current arithmetic count.

### Code review instructions

Compare [the pin file](../scripts/jtreg.json), [the fetcher](../scripts/02-fetch.mjs) and [the comparison script](../scripts/03-jtreg.mjs). The gate configuration declares both a data pin and the ticket files as inputs. No new npm dependency is required.

### Technical details

The fetcher reuses `thirdParty` from the Wasm spec fetcher for the configured cache root. The tests receive that root through the gate's `{thirdParty}` argument placeholder. The generated source wrappers retain the relevant original header and are removed with all class files after each run.

I changed the selector to accept optional spaces before the opening brace and raised the multiplication requirement from 12 to 13. The coordinator repeated the same gate invocation and removed only `73-jvm.local.ts`. The [final result](../sources/jtreg-expanded.txt) passed on tree `67ed926ede62427e` in six seconds. The [first transcript](../sources/jtreg-initial-run.txt), job `095ab2-j2`, showed 1,482 rows per mode. The [final transcript](../sources/jtreg-expanded-run.txt), job `3d6c9c-j2`, includes `combineConstants` and shows 1,495 rows for 115 methods and 13 vectors per mode. I checked the final task, updated the changelog and reran `docmgr doctor --ticket CTK-JVM-002 --stale-after 30` and `git diff --check` successfully.

## Step 5. Check JVM entry backedges and make the two OpenJDK comparisons durable

Review on #100 found a valid Mid CFG that could not be emitted. It also identified that future worktrees would need to opt into the JDK comparisons. I moved both comparisons into the shared gate and fixed the emitter. This completes the review corrections for the current profile.

### Prompt Context

The request to consolidate reviews and prioritize the main project is recorded in the roadmap diary and [the Elixir diary](../../CTK-ELIXIR-002--native-elixir-compilation/log/01-design-diary.md). The two findings are [gate registration](https://github.com/go-go-golems/compiler-toolkit/pull/100#discussion_r4906750560) and [entry backedges](https://github.com/go-go-golems/compiler-toolkit/pull/100#discussion_r4906750562).

### What I did

I constructed a function with a computed zero condition, an untaken edge to its own entry and a return of its input. I placed the target after initialization using the existing Code.mark for any entry with a predecessor. I moved the scripts to apps/jvm/conformance, moved the configuration to .gate.d/73-jvm.ts, added jvm/* to the shared test and checkpoint takes and declared the pin manifest in GATE_READS.

### Why

A legal branch target needs a bytecode offset and verifier frame even when a particular execution never takes the branch. Every new checkout also needs to know that the class files should pass OpenJDK verification.

### What worked

Java and javac reported 21.0.13.1. The [first run](../sources/review-jvm.txt) passed 7 backend and 5 frontend tests per mode. OpenJDK checked the emitted retry method with the other four methods on 15 inputs, and the jtreg comparison again checked 1,495 rows per mode.

### What didn't work

`npm run -s gate -- test --here --base bbaa365 --suites test/apps/elixir,test/packages/jvm` originally failed with `missing JVM branch destination` in both modes. `CTK_THIRD_PARTY=/tmp/ctk-arch-workbench-data npm run -s gate -- test --here --base bbaa365 --suites jvm/openjdk,jvm/jtreg,test/apps/jvm,typecheck/apps/jvm,test/packages/jvm,typecheck/packages/jvm,test/tools/gate,typecheck/tools/gate` then reported `ConfigError: 73-jvm.ts: dataPins: ENOENT: no such file or directory` for the enforced gate workspace's apps/jvm/conformance/jtreg.json. I added the missing GATE_READS path, allowing historical roots without the new workspace to omit the pin. The [second run](../sources/review-shared.txt) passed 39 of 40 items with `the plans differ from fixtures/plans.json in 2 places` for test/tools/gate and check/ticket-references. I regenerated with `npm run -s -w tools/gate plans:update` without local links, yielding 19 cases and 154 families.

### What I learned

The class verifier can check an otherwise nonterminating branch without taking it. The emitted frame describes the locals after the prologue. A backedge must not rerun the prologue.

### What was tricky to build

The planner itself reads configuration data inside its enforced test. An input for a differential suite may also have to be an input to the planner.

### What warrants a second pair of eyes

Inspect the new TEST_TAKES entry and consider the JDK prerequisite on scheduler hosts. The declared suite runs on x64. The ticket-local link has been removed.

### What should be done in the future

Keep further JVM language expansion deferred in favor of the main compiler work and Scheme.

### Code review instructions

Start with packages/jvm/test/backend.test.ts and the single change in packages/jvm/src/index.ts. Check the independent Java driver, then .gate.d/73-jvm.ts and the two changed tool input lists.

### Technical details

The earlier scripts and gate links in the diary describe historical paths. The current entry points are [the driver](../../../../../../apps/jvm/conformance/01-openjdk.mjs), [manifest](../../../../../../apps/jvm/conformance/jtreg.json), [fetcher](../../../../../../apps/jvm/conformance/02-fetch.mjs), [comparison](../../../../../../apps/jvm/conformance/03-jtreg.mjs) and [gate](../../../../../../.gate.d/73-jvm.ts).

## Step 6. Provide OpenJDK on clean gate workers

The coverage PR merged while the two OpenJDK comparisons were queued. I reattached the interrupted clients with `npm run -s gate -- wait r5385` and investigated the first reports.

### Prompt Context

“merge optimistically, since those will all run again anyway, and we want to move on.”

### What I did

Fetched the Adoptium metadata for Eclipse Temurin 21.0.13.1+2 Linux x64. Added a digest-pinned, atomic third-party fetch for both JVM comparisons and updated the plan fixture.

### Why

The prior local checks relied on installed tools. The remote host required a declared toolchain input.

### What worked

`CTK_THIRD_PARTY=/tmp/ctk-arch-workbench-data npm run -s gate -- test --here --base 1a6f87b --suites jvm/openjdk,jvm/jtreg,test/apps/jvm,typecheck/apps/jvm` passed all five items including 5 tests per checks mode and both JVM oracles. The first run successfully handled simultaneous fetches.

### What didn't work

`npm run -s gate -- log r5385 jvm/jtreg@x64` reported `spawnSync javac ENOENT`. `npm run -s gate -- log r5385 jvm/openjdk@x64` reported `spawnSync java ENOENT`.

### What I learned

The scheduler can provision the JDK through g.fetch and fingerprint it via g.dataPins, the same model used by Node 22.

### What was tricky to build

The source archive helper for libc removes symlinks and shares one partial filename. For the binary JDK, I followed the Node installer’s separate staging directories and rename step instead.

### What warrants a second pair of eyes

Review the SHA-256 from the [release API](https://api.adoptium.net/v3/assets/latest/21/hotspot?architecture=x64&image_type=jdk&os=linux&vendor=eclipse). Both launchers are checked before use.

### What should be done in the future

Watch r5538 and r5544 on uu. The latter includes the C fixture repair.

### Code review instructions

Read apps/jvm/conformance/04-jdk.mjs and .gate.d/73-jvm.ts, then inspect sources/jdk-local.txt.

### Technical details

`npm run -s gate -- test --base 1a6f87b --suites jvm/openjdk,jvm/jtreg --no-supersede` submitted r5538. R5544 used `npm run -s gate -- checkpoint --base 1a6f87b --suites test/apps/c,typecheck/apps/c,test/tools/gate,typecheck/tools/gate,test/apps/jvm,typecheck/apps/jvm,jvm/jtreg,jvm/openjdk --no-supersede`. Neither result is inferred from the successful local run.
