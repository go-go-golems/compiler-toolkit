---
Title: React SSR timing and native costs after child array initialization
Ticket: CTK-JS-048
Status: active
Topics:
    - tooling
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/js/runtime/elements.rtq
      Note: Guarded addition
    - Path: repo://apps/js/src/whole.ts
      Note: Property cache choices
    - Path: repo://ttmp/2026/12/12/CTK-JS-048--initialize-javascript-child-arrays-with-guarded-indexed-stores/sources/js048-remeasure-3.json
      Note: First unflagged workload
    - Path: repo://ttmp/2026/12/12/CTK-JS-048--initialize-javascript-child-arrays-with-guarded-indexed-stores/sources/proof.json
      Note: Generated text correspondence
    - Path: repo://ttmp/2026/12/12/CTK-JS-048--initialize-javascript-child-arrays-with-guarded-indexed-stores/sources/self.tsv
      Note: Self instructions and sampled cycles
    - Path: repo://ttmp/2026/12/12/CTK-JS-048--initialize-javascript-child-arrays-with-guarded-indexed-stores/sources/sites.tsv
      Note: Executed call sites
ExternalSources: []
Summary: The elapsed SSR gap and instruction attribution for the measured code.
LastUpdated: 2026-12-12T21:22:58.736535632-05:00
WhatFor: Separate workload time from build cost and identify expensive paths.
WhenToUse: When choosing the next SSR optimization.
---

# React SSR timing and native costs after child array initialization

## What was measured

Every process renders 200 React trees of 200 rows each using seed 12345. The measured program prints `51078 891038458`. Both native configurations use the same profile from two 50-row renders with seed 54321. Node 22.23.5 uses V8 12.4.254.21 with normal tiering. All three processes run on CPU 15 of uu, a Ryzen 9 3950X. These numbers describe a batch in a fresh process. They do not measure single-request latency in a long-running server.

The default profile-guided build is `ours-pgo`. The command-line label `ssr-iteration` selects iteration, dispatch, output, scan and string optimizations. The iteration selection also enables property construction. The compiler counted 34 iteration sites, six construction sites, three dispatch sites and one site each for scan, strings and output. The array change in [the design](01-filling-short-holey-arrays-without-skipping-inherited-setters.md) is part of the JS runtime in **both** native builds.

### How to read the measurements

The scheduler records three process wall times for each workload and another three for an empty program. The report uses [`jsRunTime`](../../../../../../tools/bench-js/render.ts) to subtract the corresponding empty-program median. For Node the inputs to this subtraction are measured inside the process and include program compilation and execution. For native code they are process wall times. Dividing by 200 amortizes setup over the renders. The build of each native program happens before timing.

Renderer peak resident set size comes from one separate execution per build using child resource usage. That quantity includes executable and runtime pages as well as heap memory. Each CTK compiler peak comes from the compiler's own high-water mark. The compile duration sums the instrumented compiler stages, excluding training, scheduling and upload.

| Build | Compiler stages | Compiler peak RSS | Renderer peak RSS |
|---|---:|---:|---:|
| Node | Included in run | Same process | 88.28 MiB |
| Default CTK PGO | 79.43 s | 4,032.82 MiB | 12.25 MiB |
| CTK SSR | 76.90 s | 4,387.03 MiB | 12.25 MiB |

The SSR build spends 28.87 s in register allocation, 15.20 s in whole-program compilation and 14.13 s in Mid optimization. These are measurements of build cost. They do not allocate any portion of the rendering time to a compiler pass.

## Elapsed result

[Request r4852](../sources/js048-remeasure-3.json) was the first three-round request in which all workload spreads were below the harness's 10% noise flag. Every checksum and every startup check passed. CPU 15 was at 3792–3794 MHz during the rounds. Activity on other CPUs in the reserved group peaked at 1.2%. The [rendered summary](../sources/js048-remeasure-3.md) and [CPU log](../sources/js048-remeasure-3.state.txt) accompany the raw data.

| Build | Process wall ms, in run order | Spread | Adjusted batch ms | ms/render | Relative to Node |
|---|---|---:|---:|---:|---:|
| Node | 391.440, 410.501, 390.212 | 5.18% | 350.377 | 1.752 | 1.000× |
| Default CTK PGO | 1309.616, 1306.796, 1310.720 | 0.30% | 1305.787 | 6.529 | 3.727× |
| CTK SSR | 746.849, 746.547, 747.117 | 0.08% | 743.728 | 3.719 | 2.123× |

For Node the median internal interval was 354.117 ms and the empty interval was 3.740 ms. The native startup deductions were 3.829 and 3.120 ms. The empty programs themselves have noisy wall times, with a range under 1 ms for each native build. A full process comparison gives 746.849 / 391.440 = 1.91×. The optional passes reduce adjusted time by 43.04% compared with the default build. The gap left against Node is 393.351 ms, or 1.967 ms per render.

### Sampling uncertainty

The ratio depends on the Node sample. The table preserves every request using this build. Spread is the wall-time range divided by its median. No sample was removed from a request.

| Request | Node adjusted ms | CTK SSR adjusted ms | Node spread | SSR spread | Highest other CPU activity in group |
|---|---:|---:|---:|---:|---:|
| [r4842](../sources/js048-ssr.json) | 415.95 | 743.62 | 11.29% | 0.71% | 0.8% |
| [r4846](../sources/js048-remeasure-1.json) | 349.60 | 750.01 | 10.46% | 12.89% | 29.7% |
| [r4849](../sources/js048-remeasure-2.json) | 388.06 | 747.01 | 16.51% | 0.75% | 2.3% |
| [r4852](../sources/js048-remeasure-3.json) | 350.38 | 743.73 | 5.18% | 0.08% | 1.2% |

As a sensitivity check, concatenate all twelve observations before taking each median and subtract the corresponding pooled empty-program median. Node takes 376.49 ms, ordinary PGO 1314.24 ms and CTK SSR 745.48 ms, giving 1.98×. **About twice Node's time** is a better summary than treating the second decimal place of one ratio as stable. The earlier CTK-JS-043 timing of 808.60 ms is 64.87 ms higher than the current accepted SSR median. The two builds differ by several tickets. To isolate the child store, compare its dynamic instruction counts against 049.

## What changed at the child store

React creates a fixed-length array when an element has multiple children. The training runs observed 708 stores at slot 31 of `exports.createElement`. [The recorded feedback](../sources/feedback.json) identifies one receiver map, `m112`, integer keys and a hole. A hole means there is no own element at that position yet. An inherited setter could run. The single observed map alone cannot justify an unconditional store.

[The trace at bytecode offset 186](../sources/exports.createElement.json) shows V8 recording polymorphic strict keyed stores in the measured program. Its typed TurboFan graph has `CheckMaps`, `TransitionElementsKind`, `CheckBounds` and `StoreElement`. The later captured graph still contains a map check, checked bounds, an elements transition and stores. TurboFan inlined `ReactElement` into `exports.createElement` and recorded no deoptimizations in this capture. CTK's training map and V8's feedback come from different executions and different map models.

In CTK, `apps/js/src/whole.ts:1006–1011` cannot assume that this store overwrites an existing element. The keyed store generated by `apps/js/src/ics.ts:405–443` sends missing capacity and holes to `JSSetKeyed`. For a numeric index `apps/js/runtime/js.rtq:66–74` calls `SetElement`. The new check in `apps/js/runtime/elements.rtq:487–505` can establish at that exact point that the array is extensible, has the standard chain and has no indexed properties on either prototype. The first write at zero reserves the short array's logical length. A subsequent write into a hole repeats the prototype check. The normal representation change and storage logic remains in `FastElementStore`. The [design](01-filling-short-holey-arrays-without-skipping-inherited-setters.md) describes the boundary and tests.

| Matched Callgrind measurement | Before, 049 | After, 048 | Reduction |
|---|---:|---:|---:|
| Helper calls at 186 | 280,800 | 280,800 | 0 |
| Inclusive instructions at 186 | 141,030,000 | 80,546,800 | 42.89% |
| Instructions per call | 502.24 | 286.85 | 215.40 |
| All instructions | 7,464,570,229 | 7,363,577,255 | 1.35% |

The [before count](../../CTK-JS-049--make-evacuated-space-poisoning-a-javascript-heap-diagnostic/sources/count.json) and [current sites](../sources/sites.tsv) agree on the other tracked call counts. The [call edges](../sources/edges.tsv) show 80,400 calls from `SetElement` directly to `GrowFastElements` and 280,800 to `FastElementStore`. There are still 601 calls each to `SetInheritedElement` and `AddElement` across the process. Another caller, `ArrayPrototypePush`, enters `SetElement` 601 times. These edge counts alone do not identify the entire call chain for a particular invocation.

Of the 100,992,974 fewer instructions, 60,483,200 are visible at offset 186. Another 37,180,244 disappear from the inclusive cost of `retryNode`'s array allocation at 112, with the same 451,600 allocations. Shrinking the backing storage can change which allocation triggers collection. An inclusive allocation count charges that allocation for any collection it triggered. The data do not isolate how much of the second difference was a change in collection frequency versus a change in which caller paid. In this run 107 collections cost 240,316,309 instructions inclusive, 3.26% of the program. Other sites can include the same work.

## Where the remaining work goes

### Counters and self costs

The local [CTK](../sources/ctk.counters.tsv) and [Node](../sources/node.counters.tsv) user-space counters cover the complete process with startup. They come from a separate machine and execution from the scheduled timing. No local elapsed measurements enter the timing table.

| Counter | CTK SSR | Node |
|---|---:|---:|
| Instructions retired | 7,284,350,960 | 2,568,366,190 |
| Cycles | 2,606,536,338 | 1,232,298,384 |
| Instructions per cycle | 2.79 | 2.08 |
| Branch misses | 2,174,170 | 4,580,773 |
| Cache misses | 3,002,056 | 3,725,251 |

CTK retired 2.84× the instructions and consumed 2.12× the cycles. It executed more instructions per cycle and had fewer counted branch and cache misses in this execution. The strongest signal is instruction volume. Callgrind and hardware events have different counting semantics. Use Callgrind for the deterministic site comparison and hardware counters for the cross-engine comparison.

[Self instructions](../sources/self.tsv) exclude callees. The last column weights each of the 634 samples by its cycle period. With this sample count, use the cycle ranking as corroboration only.

| CTK function | Self instructions | Share | Sampled cycle share |
|---|---:|---:|---:|
| `flushSubtree` | 534,871,979 | 7.26% | 7.27% |
| `retryNode` | 457,135,873 | 6.21% | 6.55% |
| `renderElement` | 431,736,337 | 5.86% | 5.03% |
| `exports.createElement` | 401,109,412 | 5.45% | 4.15% |
| `renderNode` | 356,918,343 | 4.85% | 5.87% |
| `GetProperty` | 252,584,226 | 3.43% | 3.67% |
| `SSROutputPush` | 207,507,761 | 2.82% | 2.40% |

The first five generated functions account for 29.63% of instructions and 28.88% of sampled cycle weight. Recursive rendering can put the same work under multiple callers. For example, the 50.88 billion inclusive instructions for `retryNode → renderElement` include nested invocations. Summing that column would overstate the opportunity.

### Follow the output loop into the machine code

At bundle lines 5126–5127, `flushSubtree` calls `destination.push(chunks[chunkIdx])`. The destination at lines 5545–5548 is a closure that appends a non-null chunk to a captured string. `SSROutputPush` in the table is a separate array operation. [TurboFan](../sources/flushSubtree.json) inlined the closure in both the on-stack replacement and normal compilations. Neither recorded a deoptimization. CTK also emitted the hot string append within `flushSubtree`. There were 2,596,200 calls to `FunctionContext` at 273 and no executed generic call there.

The [hot path](../sources/loop.tsv) accounts for 206 instructions per normal trip, down from 239 in [044](../../CTK-JS-044--profile-the-remaining-react-ssr-gap-against-node/sources/loop.tsv). The groups use hand-read boundaries in [the disassembly](../sources/flush.tsv). Register moves can cross a group boundary between builds.

| Group | Instructions on normal trip | Evidence |
|---|---:|---|
| Header moves and comparison | 39 | `0x23a7e0` through `0x23a9ba` |
| Load destination method | 13 | `0x23acba` through `0x23aceb` |
| Load indexed chunk | 33 | `0x23acf0` through `0x23ad8e` |
| Save values and check closure | 28 | `0x23ad94` through `0x23ae0f` |
| Append and restore | 86 | `0x23ae3a` through `0x23b054` |
| Increment and back edge | 7 | `0x23b2a7` through `0x23b2c2` |

The integer back edge implemented in 046 is visible. The last group contains an integer increment with an overflow branch. Float operations remain at the header. The code widens the counter and length with `cvtsi2sd` at `0x23a7ff` and `0x23a9a4`, subtracts with `subsd`, then tests with `ucomisd`. The site join shows CTK retaining `float64_sub` and `float64_lt` at 254 and 257 where V8 reaches `Int32Add` and `Int32LessThan`. The distinction follows from `apps/js/src/retype.ts:115–138`, which keeps a double view available for other uses. A future integer comparison needs to establish the bound's range and the correct result when length is zero. The entire header costs 101.26 million instructions, including moves and guards. Only a subset implements conversions.

### One repeated property lookup worth investigating

Two source lines both read `props.ref`. In `ReactElement` at line 86 the read appears in both the inlined and standalone bodies. In `retryNode` it appears at line 4271. Each accounts for 451,600 `GetProperty` calls and 113,728,600 inclusive instructions. The pair costs **227,457,200 instructions (3.09%)**. This is a cost budget. Even an ideal guard will consume some of it.

Both CTK [training slots](../sources/feedback.json) recorded 1,146 reads, `holders: ["absent"]` and `megamorphic: true`. The recorder stops retaining a short receiver list after four shapes and can also mark a proxy megamorphic (`apps/js/src/profile.ts:221–222,658–695`). The profile does not certify that every future receiver lacks the property. Both the speculative access plan and the ordinary cache plan decline megamorphic feedback (`apps/js/src/whole.ts:290,346`). The normal fallback at line 1013 calls `GetProperty`. [V8's retryNode trace](../sources/retryNode.json) also reports megamorphic feedback at 64 and shows a call in the later graph. It inlines `getComponentNameFromType` and uses element stores for the fresh path literal. There are no recorded deoptimizations here.

**Next experiment.** Allow the existing named-load cache to learn missing properties at megamorphic sites whose recorded holder evidence is exclusively absence. The constant handler already checks the live map and prototype epoch (`apps/js/runtime/ics.rtq:261–294`). Require the same runtime proof and ordinary miss handling, including accessors and dictionary receivers. Measure cache hits and inclusive cost at both sites first. Raising the global receiver limit increases generated checks throughout the program. Returning `undefined` from training alone would be unsound. A site-specific trial tests whether this reuse is worthwhile before adding any new cache structure.

### Other decisions

- Keep the runtime change. Duplicating the capacity and transition logic in the compiler would address at most the residual 1.09% at the child store, before paying for new inline checks.
- Property initialization at 111 still costs 231,452,407 inclusive instructions in `ConstructionStore`. Its 160,207 calls to `SetProperty` warrant separating collisions from other misses before changing the table. The [V8 site](../sources/exports.createElement.json) also retains a generic keyed store during typed lowering.
- The output header is a second candidate. First measure a local integer-bound rewrite. A more ambitious transformation that moves closure and string checks out of the loop would need to preserve effects and recovery across the whole loop.

## Reproduction and evidence checks

Run from the worktree root using the committed 048 compiler (`88e05ac`) and trace-repl `b408b66`. The harness scripts temporarily apply and reverse 043's timing adapter. Use a new label for a new run. The exact repeat commands and scheduler references are recorded in [the diary](../log/01-diary.md).

```bash
T=ttmp/2026/12/12/CTK-JS-048--initialize-javascript-child-arrays-with-guarded-indexed-stores
S=$T/scripts
F=$S/work/replay
B=$(echo ttmp/2026/12/12/CTK-JS-043--*)
TR=../../trace-repl-wt/js-028

# Review the recorded comparison and rerun the offline arithmetic.
node --conditions=ctk-source "$B/scripts/03-review.ts" "$T/sources/js048-remeasure-3.json"
python3 "$S/06-review.py"

# A new measurement has its own label and uploaded tree.
batch bash "$S/01-timing.sh" js048-fresh
# For the recorded run, the build workspace was js048-ssr-77538aae57471e6d.
# Supply the corresponding new workspace when reproducing the run.
batch bash "$S/02-prepare.sh" "$timing_workspace"
batch bash "$F/03-capture.sh" "$TR"
batch bash "$F/04-perf.sh"
batch python3 "$F/05-costs.py"
batch bash "$F/06-v8.sh" "$TR" flushSubtree exports.createElement retryNode
batch bash "$F/07-serve.sh" "$TR"
# From a second terminal with the same F, query once, then stop the server.
bash "$F/09-query.sh"
```

Use a fresh scratch directory for a new capture. Preparation copies [044's scripts](../../CTK-JS-044--profile-the-remaining-react-ssr-gap-against-node/scripts/) to `scripts/work/replay`. It can also reconstruct the original inputs without the workspace argument after uu expires them. In that case the original binary comparison is unavailable. The new results are under `scripts/work/sources`. The review script reads the small committed tables, with the loop addresses tied to the recorded generated-text digest. The raw trace, V8 graphs, libraries and profiles remain untracked.

The [proof](../sources/proof.json) covers the generated interval `[0x8140,0x26275f)`. A direct comparison failed. In the local executable `__ctkw_ctx` is at `0x2b9080`, compared with `0x2ba080` in the timed library. The first affected instruction loads a word at context offset `0x78`. [The comparison patch](../scripts/05-context.patch) resolves each RIP-relative context operand to its field, verifies its encoded displacement, then adds the symbol delta to a comparison buffer. All 12,733 references together explain the 13,570 differing generated bytes. The resulting 2,467,359 bytes match the corresponding interval of the timed library exactly. This establishes the generated instruction correspondence without altering either executable. Perf address normalization independently found one page-aligned adjustment consistent with every sampled program symbol.

The trace join uses the recorded function key and bytecode offset. The V8 wrapper preserves the raw graphs and escapes two bare quotes in HTML constants before decoding the `flushSubtree` graphs. The last TurboFan stage in the query is `V8.TFEarlyOptimization`. A node in the joined graph is evidence of a compiler choice at that stage. Its presence alone gives no execution count. The CTK native rows give actual dynamic calls. All three captures have an empty deoptimization event list for the selected function.

## Later

- Revisit output-buffer growth if an experiment can separate copying from collections charged to growth.
- Compare warm service latency separately if that becomes the deployment target. These results measure a fresh batch process.
