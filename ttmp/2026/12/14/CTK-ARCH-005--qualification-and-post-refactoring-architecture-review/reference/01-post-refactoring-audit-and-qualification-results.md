---
Title: Post-refactoring audit and qualification results
Ticket: CTK-ARCH-005
Status: active
Topics:
    - tooling
    - testing
DocType: reference
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Measured compiler graph reuse, slot allocation, Gate listing and native stress."
LastUpdated: 2026-12-14T18:43:28.176269485-05:00
WhatFor: "Review compiler ownership and reproduce the integration results."
WhenToUse: "Before changing graph invalidation, pass plans or test listing."
---

# Post-refactoring audit and qualification results

The refactoring left a useful shared boundary. A compiler declares artifacts and dependencies. A plan describes transformations of a particular artifact. The application decides what a result means and who may mutate it. In this review, the same stage API served all six compilers. Two defects were independently reproducible in shared infrastructure. A redefined stage could leave a stale consumer. A test discovery child could exit before delivering its entire list.

The review started at merge `a2ec1af`. The original failed qualification r6702 was submitted on `570a7a6`. The fixes and experiments are on `ctk/architecture-pressure-2`. The evidence below distinguishes requests and snapshots. No aggregate threshold, native deadline or allowed-failure policy was relaxed.

## 1. Where a compiler owns state

A stage is a named recipe for a value. In [stages.ts](../../../../../../packages/toolkit/src/stages.ts) a demand walks its dependencies first, then compares the resulting version vector with the vector seen on its last execution. A matching vector permits reuse. A new computation advances its own version. Setting an input advances its version directly. A retained handle can describe a stage without forcing it.

```text
   immutable input description          strategy or entry type
               |                                 |
               v                                 |
       checked domain artifact ------------------+
               |                                 |
               v                                 v
     independent observation              compiled artifact
     e.g. coverage or scheme                     |
                                        +--------+--------+
                                        |                 |
                                  runtime state A   runtime state B
```

The graph tracks explicit changes. Mutating a captured object does not notify the graph. Configure an input through `g.set` or a live stage handle. Give a backend a private artifact when it mutates one. A clone of an IR object may still contain references to mutable side tables owned by the host.

[The probe](../scripts/routes.mjs) imports the six workspaces by package name. It describes the graph before first demand, reads an artifact twice and compares the run counters. It then makes one edit and checks the resulting observation against a fresh graph. These observations are specific to each example.

| Workspace | Edit | Stages recomputed after the edit | Independent check |
|---|---|---|---|
| Halide | Inline to root storage | plan, direct | Same nine pixels and preserved input domain. Generated assembly in both target orders without changing the printed Mid input. |
| miniKanren | One answer to two | None | The first result was the prefix of the larger query. The checked and specialized plans agreed. |
| EVM | Disable the fold occurrence | optimized, stack, layout, listing | The trial contained ADD. The standard listing remained folded and the original word IR stayed unchanged. |
| HM | Int identity to Bool identity | instances, closures | A previously returned closure program still handled the integer input. |
| Datalog | Indexed to source order | plans, program | Two databases shared the same compiled program. Inserting a link in one produced three paths there and left one path in its sibling. |
| Match | Leftmost to discriminating column selection | decision | All four Boolean pairs selected the same actions. The already requested coverage object stayed identical. |

See [the corrected trace](../sources/routes-fixed.txt). In [the initial trace](../sources/routes.txt), coverage appears in the delta because the first demand for it occurred after the baseline. Recording the baseline after that demand isolates the strategy edit. The assembly probe verifies ownership and generation order. It does not execute assembly itself. The separate Halide suite exercises execution.

### A replacement invalidated the handle but missed the consumer

```js
const g = tk.graph('replacement')
  .node('x', () => 1)
  .node('y', ['x'], x => x + 1)
const handle = g.stages().get('x')
g.get('y')                  // 2
g.node('x', () => 9)
g.get('y')                  // 10 after the fix, previously 2
handle === g.stages().get('x')  // true after the fix
```

The first producer had version 1. Overwriting its map entry constructed a second node at version 0. Its first execution also produced version 1. The consumer had already seen that number. The old handle referred to the displaced node for metadata and used a graph lookup for reads, so the two operations could disagree.

Commit `1f9014f` keeps a single node for a declared name. Replacing its dependencies and computation uses the existing invalidation path. Its version, handle, label and run count survive. The next demand executes the replacement and advances the same clock. A replacement must preserve the declared result type. A graph-wide reset would also recompute unrelated work. Rejecting redefinition would remove behavior already used by the guide's cycle example.

The [regression test](../../../../../../packages/toolkit/test/definitions.test.ts) checks transitive invalidation and a previously assigned input. The failure was 4 versus 20 in both modes. The [retest](../sources/replace-after.log) passed the 86 toolkit cases per mode, type checking, public distribution, QuickJS and the six-client probe.

## 2. A joint workload that changes executable code

Run `npm run -s slots -w apps/hm` at the repository root. The [example](../../../../../../apps/hm/examples/slots.ts) requests a new stage that operates on actual compiled closures. The original program stays available. [allocate.ts](../../../../../../apps/hm/examples/allocate.ts) uses the other two compilers as development dependencies. The ordinary HM CLI imports neither.

```text
let-polymorphic program → inferred schemes → verified Core
                                              |
                                       ground instances
                                              |
                                     lexical closure code
                                              |
               compiled match decisions → instruction facts
                                              |
               recursive Datalog plan  → reachable reads
                                              |
                                        assign slots
                                              |
                                  original VM and calling convention
```

A function frame reserves locations 0 and 1 for the argument and current closure. Each let initializer stores one result in a logical local. That location may be reused after its last reachable read. A left-to-right source walk cannot establish this across both branches of a conditional. The example constructs the actual instruction edges, including the destination and fallthrough of a conditional jump.

The decoder declares a closed variant of the VM instructions. A TypeScript record checks that every opcode has an operand classification. Coverage detects a missing constructor in the decision program. The selected action records a read, a write, a control edge or termination. Captures are loaded into the operand stack when a closure is built, so capture indices themselves belong to the closure environment and must stay unchanged.

```text
needed(P,S) :- reads(P,S).
needed(P,S) :- edge(P,Q), needed(Q,S).
across(X,Y) :- writes(P,X), edge(P,Q), needed(Q,Y).
```

The second rule extends the reads backward until no new pairs can be added. The last relation can mention the destination itself and definitions in later instructions. At each store only earlier assignments have physical locations. Intersecting the relation with those assignments gives the conflicts that matter.

```text
for each function including the entry
    populate a new database from this function's instructions
    reserve the two VM slots
    for each instruction in emission order
        on bind X
            occupied = locations of already assigned Y where across(X,Y)
            assign the first nonreserved location outside occupied to X
        rewrite bind and local operands using those assignments
    retain jump targets, capture indices, code IDs and the original entry type
```

The proof depends on fresh output from [closure conversion](../../../../../../apps/hm/src/closures.ts). Every logical local has a single definition, all intra-frame jumps go forward and a read executes only after its definition. A new write can clobber an earlier assignment only if that earlier value is reachable by a later read. Such a read contributes an edge to the conflict relation. This also protects live values across dead stores. Reapplying this algorithm to code that already reuses physical slots would break its single-definition premise.

The simpler allocator gives each local its own location. It remains the reference for the optional optimization. On `let x = 41 in let dead = 9 in let z = x + 1 in z`, storing dead must preserve x. Once x has been consumed, z can reuse a location. [The test](../../../../../../apps/hm/test/slots.test.ts) verifies three logical locals become two and both programs return 42. It also checks both conditional arms for all ordered triples of reads from three locals, escaped values, recursion and source edits. The [180-term corpus](../../../../../../apps/hm/test/corpus.test.ts) checks both versions against expected arithmetic results.

During this review a recursive source call in a final true branch turned out to save an unnecessary frame. The VM recognizes a direct return continuation. An unconditional jump to a return was enough to defeat that recognition. Commit `f0854cd` propagates tail position through the body of a let and both final branches. The test, initializer, and operands of an arithmetic operation still require their caller. The [failing](../sources/tail-before.log) and [passing](../sources/tail-after.log) requests exercise both checks modes.

## 3. What to share

| Decision | Simplest alternative and evidence | Owner |
|---|---|---|
| Keep stable stage identity | Replacing a map entry was simpler but gave a wrong result under live edits. Delete the replacement path. | [StageGraph](../../../../../../packages/toolkit/src/stages.ts) |
| Keep collection traversal and occurrence identity shared | Lookup by pass name loses the distinction between repeated folds. Use `g.stages().get(name)` and `plan.steps().get(id)`. | [Collection](../../../../../../packages/toolkit/src/collection.ts), [Plan](../../../../../../packages/toolkit/src/plan.ts) |
| Keep replay optional | Rebuilding an edited stage is sufficient for each small graph here. Mid and Typed have internal sequences whose valid prefixes can be reused. | [Replay](../../../../../../packages/toolkit/src/replay.ts), [Mid pipeline](../../../../../../packages/mid/src/opt/pipeline.ts) |
| Keep semantic state local | A single substitution store cannot represent both branch-local relational search and the exclusion of environment variables during HM generalization. A Datalog frontier has set and occurrence semantics of its own. | [HM solver](../../../../../../apps/hm/src/types.ts), [Datalog evaluator](../../../../../../apps/datalog/src/execute.ts), [miniKanren execution](../../../../../../apps/minikanren/src/execute.ts) |
| Share matrix specialization inside match | Independent switch and coverage splitters could disagree on recursive inhabitants or binding paths. Elixir has its own term representation and guard language. | [Matrix](../../../../../../apps/match/src/matrix.ts), [usefulness](../../../../../../apps/match/src/useful.ts), [decision generation](../../../../../../apps/match/src/decision.ts) |
| Offer Mid as a route | Halide can request native targets through Mid. EVM needs word and stack scheduling. HM needs lexical captures. Forcing a common lowering would introduce unnecessary representation contracts. | [Halide assembly](../../../../../../apps/halide/src/assembly.ts), [EVM scheduling](../../../../../../apps/evm/src/stack.ts), [HM runtime](../../../../../../apps/hm/src/execute.ts) |

No current TypeScript client under apps or packages matched `stageNamed` or `midStrategy(`. The earlier CTK-ARCH-003 report describes an older API. Use the [current guide](../../../../../../packages/toolkit/docs/guide.md) and [API principles](../../../../../../packages/toolkit/docs/api-design.md) for new work.

### Compare alternatives on a workload

The [Typed results](../../CTK-ARCH-004--composable-handles-and-shared-optimization-plans/sources/comparison.txt) cover 50 projects. Omitting the early fold alone grew six outputs by 52 bytes in total. Omitting the later occurrence grew one by 24. Omitting both grew fifteen by 212. Each variant recorded 3,316 agreements and four inconclusive checks. A policy that removes independent low-yield steps from baseline counts misses that interaction.

The match experiment covers every ordered triple of the nine Boolean cubes. Over those 729 matrices, all four inputs per matrix, the discriminating policy reduced flat structural tests from 4,392 to 3,896. In the nested guarded variant the count fell from 7,632 to 7,388 with 1,296 guard calls under each policy. [Build-time samples](../../CTK-MATCH-001--pattern-matching-compiler/sources/ctk-match-compile.jsonl) were noisy. The more expensive policy remains selectable.

Datalog planning similarly separates logical occurrence from physical evaluation order. On the dense insertion example, prioritizing the delta reduced probes from 272 to 17. The chain had 136 versus 17, with noisy timings. [The measurements](../../CTK-DATALOG-001--incremental-datalog/sources/ctk-datalog-001-v1.jsonl) support comparing policies per workload. They do not establish a universal winner. The implementation uses [toolkit SCCs](../../../../../../apps/datalog/src/components.ts), inserts deltas semi-naively and rebuilds affected components on retraction so unsupported cycles disappear. Its independent graph search covers all 512 directed graphs on three nodes with self-edges.

## 4. Qualification evidence

### Why two hosts had exactly 458 cases

The JavaScript suite consists of files run in two checks modes. Each file contributes a variable number of cases. A demand may pass every listed file and still miss a mode minimum. Compare the set of demanded names with the names at the source revision before interpreting the total.

| Request | Files off | Files on | Missing checks-on cases on uu / bling |
|---|---:|---:|---:|
| r6549 | 111 | 60 | 207 / 205 |
| r6620 | 111 | 111 | 0 / 0 |
| r6700 | 111 | 60 | 207 / 205 |
| r6702 | 111 | 60 | 207 / 205 |
| r6806 after repair | 111 | 111 | 0 / 0 |

The [differences](../sources/diff.txt) are precisely the last 51 checks-on names, starting at package-native.test.ts. The reference totals 665 and 663 minus those cases both give 458. The minimum was 493. Several demand records reused jobs, so this is evidence of a repeated incomplete manifest rather than independent executions of every file.

The [Node test lister](../../../../../../tools/gate/node-tests.ts) wrote to stdout and forced process exit. The regression holds writes until beforeExit to make the truncation reproducible without relying on pipe capacity. The child exited successfully with no names before the fix. Assigning exitCode lets Node drain stdout. [Before](../sources/before.log) and [after](../sources/after.log) differ by that repair. The original pipe state was not recorded. Raising timeouts or lowering count minima cannot recover missing names.

To reproduce the history, run `node --conditions=ctk-source ttmp/2026/12/14/CTK-ARCH-005--qualification-and-post-refactoring-architecture-review/scripts/evidence.mjs` with Gate access and compare the result with [the saved records](../sources/records.jsonl). From the repository root run `python3 ttmp/2026/12/14/CTK-ARCH-005--qualification-and-post-refactoring-architecture-review/scripts/compare.py additional.jsonl final.jsonl` against those saved records and the [additional demands](../sources/additional.jsonl) retrieved with arguments `r6549 r6789`. [The final records](../sources/final.jsonl) came from the same script with argument `r6806`. The script takes the expected filenames from the merge commit.

### Native collector stress

The [j6757 assertion](../sources/timeout.txt) reports SIGTERM at the native child deadline. Its test duration of 1,238,001 ms includes compilation. Other cases in the file passed. The [history](../sources/history.txt) records whole files, including other programs. Do not use the file duration as the duration of one native child.

| Isolated uu request | Revision or change | Verified case duration |
|---|---|---:|
| [r6778](../sources/r6778.txt) | Parent 6e5cf36 | 167.390 s |
| [r6780](../sources/r6780.txt) | Merge a2ec1af | 167.819 s |
| [r6782](../sources/r6782.txt) | Merge with one-page initial semispace | 168.418 s |

The one-page change made no useful difference. [The patch](../scripts/one-page.patch) stays in the ticket. The unmodified full [stress checkpoint r6789](../sources/stress.log) passed all 60 file items in 10 minutes 50 seconds, 126 cases on each host. No collector fault reproduced. The exact host circumstances behind the timeout remain unknown.

### Isolating the work inside the deadline

[The phase probe](../scripts/strfast.mjs) follows the production [whole-program engine](../../../../../../apps/js/src/engines.ts) through preparation, native compilation and execution. Separating the child is necessary because only that phase is subject to the test's 1,200-second execution deadline. Each independent process compiled both modes in sequence, reversing the order in the second process. All four native results matched the fixture's 1,908 bytes with empty stderr and exit zero. Every run collected at each allocation.

| Request on reserved CPU 15 | Verification | Frontend s | Mid s | Native build s | Native child s |
|---|---|---:|---:|---:|---:|
| [r6829](../sources/ctk-strfast-phases.jsonl) first | on | 4.14 | 4.90 | 10.97 | 159.89 |
| r6829 second | off | 3.51 | 3.24 | 6.72 | 21.95 |
| [r6831](../sources/ctk-strfast-phases-reverse.jsonl) first | off | 4.15 | 4.88 | 10.69 | 22.18 |
| r6831 second | on | 3.84 | 3.24 | 6.77 | 161.85 |

In both orders the verified native run took about 7.3 times as long. Build time followed the order more closely than the verification setting. The [collector](../../../../../../apps/js/runtime/gc.rtq) invokes VerifyHeap before and after collection. It clears bitmaps, enumerates object starts, visits fields and checks roots. The nonzero interval still enables poisoning in the diagnostic control. This pair distinguishes a high recurring verification cost from compilation cost. The extra time is insufficient to explain a 1,200-second timeout in isolation. We have no contemporaneous collection counts or CPU scheduling trace from j6757.

To reproduce the two timings, run these commands from the repository root with no other local timing configuration linked. Use a fresh label for a new sample and preserve the `-reverse` suffix for the reversed order.

```sh
ticket=ttmp/2026/12/14/CTK-ARCH-005--qualification-and-post-refactoring-architecture-review
npm run -s gate -- link "$ticket/gate/89-strfast-timing.ts"
OUT="$ticket/sources" tools/bench/uu.sh ctk-strfast-phases
OUT="$ticket/sources" tools/bench/uu.sh ctk-strfast-phases-reverse
npm run -s gate -- unlink
```

### Reading the verdicts

The [integration checkpoint](../sources/clients.log) on tree `357204ff9aad8e1c` at implementation commit `f0854cd` passed 130 required items in 71 seconds. Both architectures ran HM 33, Datalog 20, match 15, Halide 18, miniKanren 51 and EVM 27 per mode. The toolkit passed 86 per mode on uu. Gate passed 286 cases with five skips. Five x64 type checks passed. The previously submitted stress checkpoint and JavaScript listing experiment tested the runner repair before the later toolkit stage repair. The listed checkpoints are intentionally scoped. They are not a new repository-wide PR verdict or a deployment of the server.

The dedicated [JavaScript checkpoint r6806](../sources/js-final.log) passed after 49 minutes. It ran 436 items and credited eight already proven items. On uu the first long job stopped during some batches. Gate issued the outstanding 145 items to a subsequent job and the final ledger contains 111 named files in each mode on each host. This distinguishes batch interruption, which Gate can account for, from a missing suffix at discovery, which leaves nothing to schedule.

| Host | Checks off, passed | Skips | Checks on, passed | Skips |
|---|---:|---:|---:|---:|
| uu x64 | 772 | 0 | 665 | 14 |
| bling Arm64 | 770 | 2 | 663 | 16 |

Counts agree with r6620 in both modes on both hosts. The thresholds were 588 off and 493 on. The original combined r6702 remains failed. Its 6,547 allowed known failures are separate from the single failed stress item and both aggregate discrepancies.

## Later

- If the native timeout recurs, collect per-phase scheduling and collection counters during that run. A successful reproduction of the workload cannot reconstruct earlier contention.
- Evaluate any default optimization policy against held-out workloads with a measured objective. The current structural counts and isolated examples do not determine one.
- Keep native HM closure layouts, incremental deletion within one recursive component and generalized pattern representations out of the shared toolkit until an actual caller needs those semantics.
