---
Title: Mid diary
Ticket: CTK-CL-016
Status: active
Topics:
    - frontend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/common-lisp/src/world/kernel.ts
      Note: Reusing the interval proof and arithmetic emitter
    - Path: repo://apps/common-lisp/src/world/native-abi.ts
      Note: Operation ownership and activation word offsets
    - Path: repo://apps/common-lisp/src/world/native-mid.ts
      Note: Resumable function, lookup and call lowering
    - Path: repo://apps/common-lisp/test/native-mid.test.ts
      Note: WebAssembly and native frame differential tests
    - Path: repo://packages/mid/src/control.ts
      Note: Branches and block construction
    - Path: repo://ttmp/2026/12/15/CTK-CL-016--general-common-lisp-native-compilation/scripts/31-mid-packets.mjs
      Note: Static memory operation and target code comparison
ExternalSources: []
Summary: Native control, packet, arithmetic and kernel emission for verified Common Lisp functions.
LastUpdated: 2026-12-15T21:30:39-05:00
WhatFor: Explain Mid construction and the independent WebAssembly checks.
WhenToUse: When changing generated code at the activation boundary.
---

# Mid diary

## Step 1: Determine what native code can finish without a callback

I started in the dedicated worktree at `a267fee` and traced the verified instruction schedule into `Machine.step`. A service may run arbitrary user code. The generated path must leave the original evaluated operands available at the point where such a service begins. In particular, there may have been an intervening definition change after the function lookup.

The ticket already contains the refreshed guide and a successful fixed-memory pilot. My part is to lower the verified sites to ordinary Mid, keeping the machine responsible for dynamic effects. I will run the resulting program separately through the WebAssembly emitter so I can inspect every activation lane independently of the host driver.

### Prompt Context

**User prompt (verbatim)**

> ok, the goal is to create an industrial-grade lisp compiler. continue following the roadmap and for whatever tickets ahead of you Create  a detailed analysis / design / implementation guide that is for a new intern, explaining all the parts of the system needed to understand what it is, with prose paragraphs and bullet point sand pseudocode and diagrams and api references and file references. It should be very clear and technical. Store in the ticket and the nupload to remarkable.
>
> As you then go trough the tickets and work (in parallel subagents or serially), before you start a ticket, make sure to flesh out the design document in full with all the gained new knowledge, and then start working on them, commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)
>
> After each ticket is done,  write a detailed project report for the obsidian vault as a deep dive technical analysis blog post using a textbook writing style (no analogies, see skill).
>
> Do add some "retrospective" tickets in there that are used to assess and refactor and tighten up things and take a step back, to stay in line with building a powerful reusable toolkit, using common lisp as a pressure point to make the thing coherent, elegant, reusable, consistent, around a set of sound core components.
>
> Leverage the fact that we can so easily define IRs and compiler passes and different approaches to be bold and not hesitate to run experiments and try different avenues.
>
>  Commit and push the bsidian vault when done (go-go-parc vault).

**Assistant interpretation.** For CTK-CL-016, implement the generated-code side of a live, resumable native compiler for each verified function. Use the established shared Mid plan and existing kernel proof.

**Inferred user intent.** Generate executable control flow for real Lisp functions, including those that allocate, invoke callbacks or handle nonlocal control through machine operations.

### What I did

- Read the intern guide, `native-abi.ts`, `bytecode.ts`, `Machine.step`, arithmetic primitives, `kernel.ts`, Mid's `ProgramBuilder` and `MidControl`, and the Gate guidance.
- Used `docmgr status --summary-only`, `docmgr doc add --ticket CTK-CL-016 --doc-type log --title 'Mid diary'` and renamed the assigned file from 03 to 05 to prevent a collision with the parallel diaries.
- Checked the local package install using `npm install --offline --ignore-scripts`. It added 40 packages, audited 73 and left the tracked manifests unchanged.
- Agreed with the flow and runtime implementers that normal successors of a branch or optional argument come in fallthrough and taken order, entry status uses the signed 64-bit header, and a missing specialization is an ordinary service request.

### Why

The frame contains words, supplied flags and counts, while native memory instructions use byte addresses. One small lowering function should perform this conversion. A generic toolkit interface would need a second use for Lisp multiple-value packets, which the other frontends do not currently share.

### What worked

The existing transport probe `scripts/01-transport.mjs` demonstrates the exact fixed-memory form. The existing scalar kernel tests exercise `instantiateWeb(wasmBinary(...))`. The Run implementer reported signed high-half multiplication on both native hosts in `r7674`.

### What didn't work

- A shell glob in `rg -n "('(/=|1\\+|ZEROP|NOT|NULL|EQ)'|\\bcase '[+*-]')" apps/common-lisp/src/world/{primitive*,number*,numeric*,language*,init*}.ts 2>/dev/null || true` produced `zsh:1: no matches found: apps/common-lisp/src/world/number*.ts`. Searching the source directory with `-g '*.ts'` located `arithmetic.ts` and `primitives.ts`.
- `rg -n 'switch' packages/mid/src/verify.ts packages/backend/src/{wasm,x64,arm64} -g '*.ts' | head -30` printed `rg: packages/backend/src/arm64: No such file or directory (os error 2)`. A search rooted at `packages/backend/src` covered the backend tree.

### What I learned

A world-local symbol identity proves a call site is eligible to specialize, but a changed projected callable invalidates the specialization at execution. An unmodified incoming packet can keep its secondary results in the machine. Projecting to one result still marks the packet modified even when its primary word stays the same.

### What was tricky to build

The x64 emitter indexes a dense jump table. The resume set can omit many PCs. A native dispatcher using `switch` must fill gaps explicitly and must reject upper bits before narrowing a signed 64-bit entry to an i32 switch index.

### What warrants a second pair of eyes

Review the distinction between an unbound lookup, a failed inline guard and an unselected call. Only an attempted call specialization should contribute to the inline miss counter. A kernel attempt has its own status word.

### What should be done in the future

Emit direct instructions, guarded calls and one optional entry kernel. Exercise real transitions on a fresh scratch buffer, including a deliberately stale evaluated function and a rejected guard after assignment.

### Code review instructions

Compare `native-abi.ts` with `machine.ts` from `step` through the bind and control cases. Read the chapter “Ownership of the operations” in the ticket guide and the alignment argument in `scripts/01-transport.mjs`.

### Technical details

A tagged fixnum is twice its integer value. Lisp integer zero is true. NIL is a separate symbol. Each nonempty packet has a primary word and each materialized empty packet needs NIL in its primary lane. The prescribed signed counts are `-1` for a host-owned packet, zero for no values and positive for native results.

## Step 2: Check the dispatch encoding before writing the code generator

I built two small Mid programs from the same five entry labels in a verified schedule. Both programs returned the entry PC or −1 for a rejected entry. They also stored the signed high product of the PC and result. This exercise checked the new combination of a dense switch, block parameters, signed multiplication, aligned fixed offsets and WebAssembly emission before relying on those features in the compiler.

### Prompt Context

**User prompt.** See Step 1.

**Assistant interpretation.** Keep an executable experiment in the ticket and use the result to choose a dispatch strategy.

**Inferred user intent.** Distinguish measured behavior of the toolkit from assumptions about its capabilities.

### What I did

- Added `scripts/30-mid-dispatch.mjs`, `gate/62-mid-dispatch.ts` and the combined Gate verdict and job measurements in `sources/30-dispatch.txt`. Used Node v24.18.0 on x64 at base `a267fee`.
- Submitted `npm run -s gate -- test --here --base a267fee --no-supersede --suites cl/mid-dispatch` from tmux. Local `r1`, tree `52701107becc3521`, passed the single requested suite. The local host omits arm64.
- Removed the temporary link with `npm run -s gate -- unlink 62-mid-dispatch.local.ts`. Fast-forwarded the shared ABI via `git merge --ff-only 582bbd1`.

### Why

A chain of equality tests is the simplest valid dispatcher. A dense switch makes the number of branches independent of which continuation was requested on the native backends. The pilot estimates the size impact on the separate WebAssembly backend.

### What worked

For `(values (+ 1 2) (* 3 4))`, entries 0, 1, 4, 6 and 9, the chain emitted 251 bytes at baseline and 240 with the standard plan. The switch emitted 267 bytes in both plans. All four variants passed all 15 cases, including negative, out-of-range and aliased low-bit PCs. I chose the switch for multiple resume PCs and a single equality for one resume PC. The switch lost on size here. These results do not estimate native execution time.

### What didn't work

- `rg -n 'memory|export function instantiateWeb' packages/run/src/web*.ts` printed `zsh:1: no matches found: packages/run/src/web*.ts`. A directory search resolved `packages/run/src/run/web.ts`.
- The first `npm run -s gate -- plan test --base a267fee --suites cl/mid-dispatch` exited 2 with `error: unable to create temporary file: Read-only file system` and `fatal: updating files failed` in Gate's temporary git index. Running the same command with the worktree's Git metadata writable printed the two-architecture plan.

### What I learned

The WebAssembly emitter legalizes the signed high product on a fresh IR clone. Both the baseline and standard plans preserved full-width rejection, including the input 2³² whose low half would otherwise select the entry at PC zero.

### What was tricky to build

Rejected labels must also terminate in the IR since emitting a trap is outside the native window's domain. The pilot sends every hole and out-of-range value to a shared miss block whose result is −1.

### What warrants a second pair of eyes

The native Run tests own the actual shared-object loader and jump-table relocations. The pilot here verifies the Mid control representation and its WebAssembly results.

### What should be done in the future

Use the shared frame layout for the real compiler and selected call sites.

### Code review instructions

Link `gate/62-mid-dispatch.ts`, rerun the command above and compare `wasmBytes` in the job output, treating size as evidence rather than a test threshold.

### Technical details

The probe checks every instruction index in the input schedule plus −1, 2³² and 2⁶³−1. Each multiplication is compared to the exact signed BigInt product shifted right by 64 bits.

## Step 3: Lower the guarded and ordinary native regions

The program now contains one zero-argument, zero-result export per lambda and a single scratch memory sized from the largest frame. PC-based continuations resume real Mid control flow. Every direct instruction up to the next request runs in the generated function. A failed inline guard transfers the original packet stack and requested PC to the machine.

I reused kernel operation emission in `kernel.ts`. A bounded pure entry guards all original definitions, both signed interval endpoints and the tag bit of each argument. Success establishes required parameter bindings and one result packet at the ordinary final service. Failure records the rejected guard and enters the same ordinary body.

### Prompt Context

**User prompt.** See Step 1.

**Assistant interpretation.** Implement native control and operation semantics over the verified schedule, with a test independent of the machine.

**Inferred user intent.** Keep the optional optimization orthogonal to the choice of runtime.

**Commit (probe).** `28922ab` — Probe native Lisp entry dispatch and high multiplication through Mid and WebAssembly.

### What I did

- Merged the coordinator's flow verifier at `5675a2d` via `git merge --no-edit 5675a2d`. The merge revision is `a290985`.
- Wrote `lowerNative` and `inlineOperator` in `native-mid.ts`, factored `emitKernel`, and added a first WebAssembly differential suite in `native-mid.test.ts`.
- Submitted `npm run -s gate -- test --here --base a267fee --no-supersede --suites cl/native-application,typecheck/apps/common-lisp` in tmux after linking `gate/58-native.ts`.

### Why

Block parameters carry step and fast-call counts across control joins. Contiguous direct instructions contribute one constant delta. This avoids a memory read and store for every counted instruction. The baseline path emits explicit lane accesses for packet and lexical values. Mid can forward loads where its alias proof permits.

### What worked

Local Gate `r1`, tree `bc9b6eb3ded9daba`, passed the app type check and 8 tests per checks mode. See `sources/31-initial.txt`. WebAssembly results under baseline and standard plans matched exact BigInt endpoints, signed high-product checks, stale callees, rejected tags and comparison results. The Run implementer separately confirmed dense dispatch and signed multiplication in native window request `r7677`.

### What didn't work

No failure in this validation. Application-level linkage and compiled source cases are still pending.

### What I learned

A failed point-of-use guard needs the old function packet, the evaluated arguments and the exact step count before the rejected operation. The guard can safely compute wrapping integer expressions speculatively as long as publication is restricted to the proved path.

### What was tricky to build

Multiplication must untag only one operand. Matching the high half of that product against the sign of the low half distinguishes the valid negative endpoint from positive overflow. The test enumerates the cartesian product of both endpoints and neighbours, signed zero-adjacent integers and the integers around each sign of the square-root limit.

### What warrants a second pair of eyes

Review `inline` and the control join at a failed call. For more than two operands, `/=` keeps the service implementation's set-based distinctness algorithm. An adjacent comparison chain would be incorrect and all-pairs code would grow quadratically.

### What should be done in the future

Check ordinary regions, repeated resume points, optional and required parameters and kernel decline against the newly combined compiler.

### Code review instructions

Start at `lowerNative`, follow `emitFunction` from the entry PC through its resume table, blocks and shared request exit. Run the above Gate suite with the temporary link enabled.

### Technical details

One Wasm page is 65,536 bytes and each signed lane is eight bytes. The program allocates exactly the ceiling of total bytes in the widest frame divided by that page size. The Mid verifier and the toolkit's SSA verifier run on both sides of the selected optimization plan.

## Step 4: Exercise source-level frames and establish the store baseline

I replaced the synthetic operator schedules with a source module containing a lambda per operation. The test still controls individual entry words, including the independently evaluated function. The compiler now derives every binding, service point and layout through the same graph that sessions use.

I also measured static memory operations on six Lisp examples before changing packet emission. The standard plan forwarded several loads on each example but removed none of the stores. A five-value constructor still emitted 35 stores across its module.

### Prompt Context

**User prompt.** See Step 1.

**Assistant interpretation.** Exercise the actual compiler and use a reproducible experiment to decide whether packet writes should be delayed.

**Inferred user intent.** Keep the native code small enough for frequent interactive compilation and let shared Mid optimizations do the transformations they already support.

**Commit (code).** `ad8e72e` — Lower resumable Common Lisp functions and guarded arithmetic into verified Mid.

### What I did

- Fast-forwarded to the coordinator's native window integration with `git merge --ff-only 5929e35` and then its compiler graph with `git merge --ff-only 9cf039d`.
- Switched the guard test to `native(link).plan(plan).extend(bytecodeCompiler(...), world)` and the common `native-web.ts` adapter. Ran the arithmetic cases on both WebAssembly plans and the standard plan linked into the real native loader.
- Added frame-level checks for explicit NIL, absent optionals, non-NIL integer zero, grouped binding order, nested projections, discarded packets, untouched results longer than the receiving constructor, required kernel parameters and rejected entry proofs.
- Added `scripts/31-mid-packets.mjs` to the ticket's 62 gate script. Used `npm run -s gate -- test --here --base a267fee --no-supersede --suites cl/mid-packets` for code measurements. Repeated the Step 3 application request for the new tests.

### Why

Session observations alone cannot distinguish an untouched long packet from a freshly copied packet with the same contents. A native activation can test reference identity and the exact number of returned words. Likewise, the host can deliberately change only the evaluated function, which controls the otherwise hard-to-reach guard.

### What worked

Both local Gate runs passed. The measurement was tree `21f117be3daccd96`, the source tests and app type check were `c5fb98595ba68aa7` with 20 tests per mode. Each independent local request has ID `r1`. The six new native Mid cases consumed about 1.59 and 1.43 seconds of individual test durations in the two Gate modes, as recorded by the suite runner. See `sources/32-materialized.txt` and `sources/33-source.txt`.

### What didn't work

No error occurred. The store count did not improve under the standard Mid plan on any of the six samples.

### What I learned

Direct stores are observable effects on linear memory. Only the Lisp compiler knows that the caller inspects a prefix of the packet stack at a service. This is a concrete reason to avoid producing dead packet stores in the frontend.

### What was tricky to build

An entry after function evaluation already owns its parameter bindings. The raw guard test must fill those active lexical words, supply the old callable as a packet with count −1 and place the current callable in a separate projection. Fresh entries start from the argument lanes instead.

### What warrants a second pair of eyes

The two native counts in the size probe count source-attributed target instructions through `compileMid.onInstruction`. Both are generated on x64. They establish static code size trends only. They do not measure the execution of AArch64 code or dynamic memory traffic.

### What should be done in the future

Test deferred packet publication, measure it on the same programs and retain it only if the benefits justify the extra state. Deliberately omit one publication in a temporary test run to confirm the suite observes that risk.

### Code review instructions

Read the source fixtures in `native-mid.test.ts` and reproduce the two runs using links to `58-native.ts` and `62-mid-dispatch.ts`. The first probe uses the same file name as before.

### Technical details

The six samples isolate packet construction, optionals, guarded arithmetic, a specialized definition, a callback inside cleanup and nested ordinary calls. Each module is freshly constructed per plan. The probe clones its Mid before target-specific transformations and emits WebAssembly through the independent backend.

## Step 5: Keep temporary packet values in Mid until their next visible transfer

I tested publishing only the packets still visible when a straight-line region transfers control. A temporary packet lives in a compile-time map keyed by stack depth. A direct consumer can reuse its Mid value. At an outgoing edge the compiler stores the modified packets that survive there. Lexical assignments remain explicit because an activation can expose those variables to the debugger even if no later expression reads them.

I kept the change after two comparisons. The first version copied a primary word back to the same lane when projecting an incoming packet. This increased the load count on nested calls. The final version only changes the count of such a packet. It produced fewer stores in each of the six examples with no increase in standard-plan loads.

### Prompt Context

**User prompt.** See Step 1.

**Assistant interpretation.** Use a bounded experiment to improve the generated code and validate the semantic cost of the new publication logic.

**Inferred user intent.** Let an IR support genuinely different implementations, then retain only the stronger implementation in the compiler.

**Commit (source tests and baseline).** `1bf183b` — Exercise native Lisp operator and packet guards through the source compiler.

### What I did

- Added a local pending-packet map, a primary-value read and a flush operation inside each generated block. Calls publish the common prefix before branching. Only a failed guard publishes the previously evaluated operands. A successful guard writes the replacement packet.
- Ran `npm run -s gate -- test --here --base a267fee --no-supersede --suites cl/native-application,typecheck/apps/common-lisp,cl/mid-packets`. Tree `32cb98ee640664a7` passed type checking, 20 tests per mode and the size probe.
- Represented projection of an existing primary separately from a freshly computed packet. Repeated `npm run -s gate -- test --here --base a267fee --no-supersede --suites cl/mid-packets` on tree `7245decfc20acbac`.
- Extended raw frame testing to 26 primitive and arity combinations, a callable removed during argument evaluation, a mutation followed by a failed guard, and the first simple multiple-value constructor whose layout needs a second memory page.

### Why

For a temporary packet, storing to memory and loading it back is only necessary when the runtime or another block can observe the packet. The existing Mid optimizer knows that memory writes have effects but lacks the Lisp packet-depth contract. Encoding that knowledge while lowering preserves ordinary memory semantics.

### What worked

`scripts/31-mid-packets.mjs` produced the following sums over all six complete modules. Each variant compiles the identical source list in the same order. Static x64 and A64 counts are lines attributed to machine operations through `onInstruction`. The script generated both targets on the same x64 host.

| Plan | Publication | Mid loads | Mid stores | Wasm bytes | x64 lines | A64 lines |
|---|---|---:|---:|---:|---:|---:|
| Baseline | Immediate | 126 | 244 | 5,570 | 859 | 1,028 |
| Baseline | Delayed | 96 | 199 | 4,955 | 777 | 900 |
| Baseline | Delayed with count-only projection | 94 | 196 | 4,915 | 771 | 892 |
| Standard | Immediate | 82 | 244 | 4,843 | 795 | 948 |
| Standard | Delayed | 84 | 199 | 4,461 | 748 | 866 |
| Standard | Delayed with count-only projection | 82 | 196 | 4,421 | 742 | 858 |

See `sources/32-materialized.txt`, `sources/34-pending.txt` and `sources/35-projected.txt`. With the standard plan the final version removes 48 stores, 422 WebAssembly bytes, 53 counted x64 lines and 90 counted A64 lines. Static size is an independent observation. A timed workload is required for any execution-speed claim.

### What didn't work

The initial delayed strategy emitted two extra loads for the nested-call sample under the standard plan. That sample went from 8 loads to 10, then back to 8 using the projection marker.

I deliberately removed the guard miss's operand stores using `sed -i 's/^        flush(depth, index);$/        \/\/ fault: omitted operand publication/' apps/common-lisp/src/world/native-mid.ts`. The subsequent `npm run -s gate -- test --here --base a267fee --no-supersede --suites cl/native-application` on `2ccbe5233dee7177` failed with `checks-off 13 (7 failed)`. The independent WebAssembly and native tests reported `AssertionError [ERR_ASSERTION]: 1-(-9223372036854775808)`, actual `0n`, expected `-9223372036854775808n`. The integrated comparison separately reported `Error: <string>:39: invalid native packet width`. The fail-fast runner never entered checks-on. I restored `flush(depth, index)` before requesting the combined verdict. `sources/36-omit-miss.txt` includes the verdict and relevant job excerpts with trailing whitespace removed.

### What I learned

A service observing a miss must see all operands even when the immediately preceding operation only materialized the word in SSA. A projected incoming value can reuse its primary lane because both packing and zero-value construction initialize that lane to NIL for an empty result.

### What was tricky to build

A missing map entry, an empty array and a count-only projection have three separate interpretations. Absence leaves the original packet untouched. An empty array stores zero and a NIL primary. The projection marker changes only the original count to one. Every push writes its own depth. The successor's verifier-provided depth discards any writes belonging to popped entries.

### What warrants a second pair of eyes

Inspect optional defaults and the two branches of a guarded call. A false guard must publish the prefix, the callable and every evaluated argument. A taken fast path may discard the callable and arguments but must retain any earlier packet prefix.

### What should be done in the future

Study dynamic traffic on reserved timing hosts with the application workload. This static result alone does not measure memcpy costs, native linking latency or machine dispatch overhead.

### Code review instructions

Compare the three records above and then inspect `primary`, `flush`, `writePacket`, the `call` arm and the `one` arm of `emitFunction`. Reproduce the negative control in an isolated worktree. Restore the line before running the combined suite.

### Technical details

At each call the index of the function packet is `depth - arity - 1`. The prefix is the half-open range from zero to that index. The failure branch additionally publishes the range from that index to the original depth. For the page boundary test, N packet slots consume `(N + 1) + 2 * (N - 1)` lanes plus the header. The first N exceeding a 65,536-byte page is chosen from that calculation.

### Cross-host validation

I restored the missing miss-path stores and ran the routed client in tmux.

```sh
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base a267fee --no-supersede --suites cl/native-application,typecheck/apps/common-lisp,cl/mid-packets
```

Request `r7710` passed all five requested items on tree `96dcab7420815b3d`. The x64 type check passed. Both uu and bling passed the size script and all 22 application tests per checks mode. The eight cases in `native-mid.test.ts` account for about 888 and 1,708 milliseconds of individual test durations on uu. See `sources/37-check-remote.txt` for the verdict and selected lines from `gate log r7710 cl/native-application@x64 --tail 120`. This was the narrowed feature event. The coordinator owns the combined checkpoint.

### Handoff

**Commit (code).** `1db0b3e` — Publish only live native Lisp packet writes at control and service boundaries.

The coordinator received the code revision, both host results and static measurements. I removed both temporary links with `npm run -s gate -- unlink 58-native.local.ts` and `npm run -s gate -- unlink 62-mid-dispatch.local.ts`. The worktree was clean at the code revision. `git diff --check` over the owned paths and `docmgr validate frontmatter --doc ttmp/2026/12/15/CTK-CL-016--general-common-lisp-native-compilation/log/05-mid-diary.md` passed. The final combined verdict, timing experiment and project report are coordinated in the main ticket diary.
