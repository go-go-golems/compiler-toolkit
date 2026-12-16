# Stable storage across call sites and suspension points

## Decision and scope

Keep [`assignSlots`](../../../../../../packages/mid/src/opt/slots.ts) at Mid's optimization layer. The operation has two clients at `01310d5`. [Precise GC](../../../../../../packages/mid/src/opt/gcroots.ts) passes the live tagged SSA identities for each collecting call. [Common Lisp](../../../../../../apps/common-lisp/src/world/native-frame.ts) passes all active lexical identities at each bytecode program point. Each compiler owns the decision about which values coexist. The operation knows nothing about collectors, Lisp handles, target machines or word sizes.

The supported input is a finite iterable of arrays of keys, one array per simultaneous requirement, within one storage class of equal-sized slots. Key identity follows JavaScript `Map` semantics. Two distinct SSA objects with identical text may coexist. Each key must appear at every site where its storage must remain distinct. The two call sites run within the compiler on verified IR. The method is eager and has no mutable policy or callbacks, so an extra builder would only wrap the same map. The output is a fresh map to zero-based offsets in slots. Empty inputs use no slots. Width is one past the largest slot, or zero for an empty map.

## Why two values at once can require three slots

```text
Site     Required identities     Occupied physical slots
 α              a b                        0 1
 β                b c                        1 2
 γ              a   c                      0   2
```

At the first site choose `a → 0` and `b → 1`. At β, c cannot occupy 1 because b is there. At γ, c cannot occupy 0 because a is there. The same c must have a single stable home. Hence three slots are necessary. Omitting γ would let c use 0. Reserving the largest individual site's width underestimates the first arrangement.

```text
for group in order
    create a site with first free = 0 and no higher occupied slots
    for value in group
        append site to membership[value]

for value in order of first appearance
    sites = membership[value]
    k = largest first free among sites
    while a site has occupied k
        advance k
    remember k for value
    mark k occupied at every site in sites
    advance each affected first free past any newly contiguous entries
```

For each site, slots below its first free index form an occupied prefix. The site with the longest prefix excludes every smaller index. The remaining loop tests the union of higher occupied slots. This yields exactly the first free slot in the stated order. It gives a deterministic greedy coloring. It does not minimize over permutations of the identities.

Recording each membership costs space linear in the total group lengths. Dense prefixes need only one cursor per site. An optional set stores higher occupied positions when a value's other constraints force a hole. A full boolean array at every site could be large even at a site containing only one value assigned a high index. The alternative of enumerating all neighbors again for every value costs the sum of squared group lengths. The sparse rule still has to inspect sites for every skipped hole, so the dense-case work bound does not describe all possible graphs.

## The exact calling conventions

- Scheme saves a root in the same word after a reload, allowing redundant stores to disappear. Its caller supplies sorted root groups after computing liveness across calls. [Scheme lowering](../../../../../../apps/scheme/src/lower.ts) classifies the i64 values that cross those calls as tagged words. The precise root checker retains its separate rules for interior addresses.
- A Lisp slot occupies a tagged word followed by a raw modified flag. Both lanes remain disjoint from all header fields, argument pairs, function pairs and value packets. A lexical's offset is `base + 2 * slot` in 64-bit lanes. The entry active set already contains every capture. Even a variable that has no remaining read can be visible to a debugger.
- [`nativeFlow`](../../../../../../apps/common-lisp/src/world/native-flow.ts) preserves the active prefix on ordinary direct and guarded edges. A bind may extend it. `leave` restores the scope's entry list and is a machine service. A failing guard publishes to the host before any nonlocal destination can shorten the activation. No uninterrupted native path changes the owner of an occupied pair. A future native instruction that removes active bindings needs to revisit this property before a projection can rely on physical offsets.
- [`verifySites`](../../../../../../apps/common-lisp/src/world/native-sites.ts) derives the layout again after an editable graph has changed. In the [Lisp test](../../../../../../apps/common-lisp/test/native-homes.test.ts), forcing a hidden debugger variable to share a live neighbor's offset trips this check before lowering.

A simpler Lisp candidate uses the index of a binding in the active list. It matched every measured ordinary Lisp function. But the compiler accepts a verified transformed program with groups `[]`, `[0]` and `[1, 0]`, separated by a scope exit. Identity zero changes index. Deciding its slot from the first group alone would overwrite it when identity one is present. The larger three-scope counterexample requires the full triangle above. A binding's depth is therefore unsuitable as its permanent address. In Scheme, 314 of 828 functions in each route exhibited shifting ordinals directly.

## Footprint

The [summary](37-footprint.txt) aggregates the same counters from each saved log. The [baseline](31-baseline-output.txt) used separate Lisp homes and the private Scheme implementation at `eb52f45`. The [x64](35-x64.txt) and [arm64](35-arm64.txt) observations used the final rule before the concurrent service and projection changes. Counts are summed across separately compiled modules, including their library procedures. They are static footprint observations. The linked-capacity total sums per-link maxima without tracking simultaneous residency.

| Lisp input | Functions | Points / distinct arrays | Logical / physical pairs | Units | Actual linked bytes before → after | Largest unit before → after |
|---|---:|---:|---:|---:|---:|---:|
| Library modules | 107 | 2,114 / 347 | 302 / 264 | 43 | 12,744 → 12,136 | 808 → 672 |
| Five examples | 30 | 567 / 94 | 69 / 69 | 18 | 4,216 → 4,216 | 608 → 608 |
| Eight CL-016 workloads | 60 | 1,443 / 238 | 223 / 206 | 26 | 7,296 → 7,024 | 640 → 480 |
| Combined | 197 | 4,124 / 679 | 594 / 539 | 87 | 24,256 → 23,376 | 808 → 672 |

The verifier reuses the same active array object at multiple points. Deduplicating by reference removes 3,445 repeated constraints. Only 16 functions became smaller. For the remaining 181, at least one point needed all identities. Lexical storage fell by 880 of 9,504 bytes (9.26%). Linked scratch storage fell by 880 of 24,256 bytes (3.63%). Each link uses the largest frame in its compilation unit. That the reductions agree in this sample is incidental.

Across the three input families the native bridge observed 2,564 service requests, 173,096 tagged input bytes and 14,864 tagged output bytes both before and after. Each request uses a borrowed scratch array in this transport. Observations belong to the unit that supplied the native executable. The CL-016 driver calls each previously loaded native function with two iterations through a bytecode wrapper. Reducing the number of reserved lanes did not change the transmitted logical values. Use the projection trial's own denominators when considering service elimination.

| Scheme route | Rooted functions | Call groups | One word per identity | Original and final stable placement | Functions that reused storage |
|---|---:|---:|---:|---:|---:|
| Direct | 828 | 3,637 | 32,384 B | 23,960 B | 357 |
| Checked | 828 | 3,637 | 32,376 B | 23,960 B | 357 |

Both routes compiled and executed the 13 repository Scheme examples, including their separately linked bootstrap procedures. The Scheme savings are relative to the hypothetical distinct control. The earlier implementation already achieved these sizes. The maximum reservation per rooted function was 152 bytes. The distinct control had a 240-byte maximum. [The observation hook](../scripts/30-observe.mjs) captures pre-elimination root groups in the ticket process. A compiler API for inspecting temporary analysis data was unnecessary.

## Verification

[Gate r7979](35-remote.txt) passed the two workspace typechecks on x64. Both hosts passed the native corpus check and 30 focused tests in each checks mode. The [tests](35-tests.txt) cover all 1,024 undirected conflict graphs on five labeled identities, a merge with a collection on only one predecessor, the three-arm moving collector with one-word-short overflow, grouped bind, cleanup, reentry, mutable captures and debugger visibility. The deliberate [collision](34-skip-holes.txt) caused [four failures](34-diagnostics.txt), including a 16-byte reservation for a case needing 24. Restoring the higher-slot check fixed them.

## Analysis cost

[The timed comparison](../scripts/32-compare.mjs) replays whole tables of actual identity objects captured during compilation, after validating the program answers and the assignment. The clock covers the assignment operation alone. In Lisp, the distinct control walks all site lists as the old implementation did. The compact variants include deduplication by reference. None of these isolated measurements includes translating slots into lane offsets, linking or executing the program.

Each method doubles its batch length until one calibration interval reaches 100 ms. A 1 ms scheduling delay would then contribute at most 1% of that interval. Rotate all methods through every order position once. Divide each batch by its invocation count. Pair ratios within the same rotation. These samples are descriptive and too few for a claim about an arbitrary new compiler workload.

- `distinct` gives each identity one permanent slot.
- `original` repeats Mid's former private neighbor enumeration on the same group input.
- `cursor` uses the sparse implementation at `01310d5`.
- `ordinal` uses the cheaper rule valid on these ordinary Lisp inputs but unsound for general verified bytecode.

The [preliminary experiment](32-trial-summary.txt) adapted lists into artificial call pairs to reach the private control. It also used a dense array for the candidate's exceptions. The [final control](../scripts/32-compare.mjs) consumes group arrays directly. Use only within-request comparisons.

The first run with the sparse solver, [r7990](36-final-request.txt), used CPU 11 on uu for 36 seconds. [Its CPU state](36-homes-sparse.state.txt) showed 3,795 → 3,794 MHz. CPU 8 in its L3 group was active 7.2% of the interval. Other neighbors ranged from 0.1% to 1.6%. Eight cores of work ran elsewhere at dispatch and completion, including a second timing job. Interpret the absolute values cautiously.

| Captured tables | Distinct | Original | Sparse | Ordinal | Median sparse / original |
|---|---:|---:|---:|---:|---:|
| 1,656 Scheme functions | 1,212.57 | 10,967.66 | 4,617.22 | Unsound | 0.421 |
| 197 Lisp functions | 189.52 | 545.62 | 257.58 | 134.70 | 0.475 |
| Sequential prefixes of depth 14 | 1.07 | 25.69 | 7.59 | 1.91 | 0.297 |
| Sequential prefixes of depth 56 | 14.13 | 1,298.72 | 96.05 | 27.16 | 0.074 |
| Sequential prefixes of depth 224 | 200.51 | 72,424.83 | 1,538.44 | 388.49 | 0.021 |

The [summary](36-final-summary.txt) reports medians in microseconds per complete table collection and includes sample ranges. [Raw samples](36-homes-sparse.jsonl) retain repetition counts and order. The three synthetic prefix tables diagnose growth on the pattern produced by sequential bindings. Their starting depth of 14 was the maximum in this Lisp corpus. Quadrupling twice separates the quadratic increase in input volume from cubic enumeration of neighboring pairs.

The former Scheme policy is the original column. The candidate cost 3,745.66–5,140.96 µs versus 9,196.25–11,325.38 µs. The former Lisp policy is the distinct column. The candidate cost 251.73–310.78 µs versus 188.77–192.52 µs. Lisp paid a median paired ratio of 1.359 times its earlier assignment cost. The difference of medians was 68.06 µs across 197 functions. Placement is repeated when verifying a graph. For deeply nested prefixes, the direct per-identity rule remains much cheaper than either form of conflict analysis.

### Repeat with idle L3 neighbors

The repetition [r8210](38-repeat-request.txt) used the same solver, comparator, captured corpus and rotation scheme. [CPU 11 remained at 3,795 MHz](38-homes-repeat.state.txt) at the two observations. All seven other CPUs in its group registered 0.0% activity during the 28-second measurement. The scheduler recorded eight other cores in use at dispatch and four at completion. Read the [raw samples](38-homes-repeat.jsonl) and [summary](38-repeat-summary.txt) for the counts and ranges.

| Tables | Distinct | Original | Sparse | Ordinal | Median sparse / original |
|---|---:|---:|---:|---:|---:|
| 1,656 Scheme functions | 895.33 | 7,505.80 | 3,121.10 | Unsound | 0.415 |
| 197 Lisp functions | 170.24 | 461.55 | 205.50 | 98.10 | 0.445 |
| Sequential prefixes of depth 14 | 1.06 | 20.11 | 5.15 | 1.87 | 0.256 |
| Sequential prefixes of depth 56 | 14.04 | 1,002.36 | 60.55 | 27.09 | 0.061 |
| Sequential prefixes of depth 224 | 198.96 | 59,086.35 | 894.87 | 383.92 | 0.015 |

All durations in the table are medians in microseconds per complete set of layouts. On Scheme the sparse solver took 3,057.52–3,130.97 µs compared with 7,444.60–7,521.98 µs for the old first-fit solver. On Lisp it took 204.95–206.04 µs compared with 169.66–170.49 µs for distinct assignment. The paired Lisp ratio was 1.206. The difference of medians fell to 35.26 µs. The distinct control wins on assignment time in every rotation in both runs. The margin varies enough that a single exact overhead would be misleading.

Keep the shared operation. The Scheme route keeps its earlier compact layout and spends less time assigning it. The Lisp route gives up a small amount of analysis time on these real inputs to reduce persistent scratch storage. It also handles the verified counterexample. The synthetic depth-224 case documents the price of this choice on a larger regular input. Report that cost when considering programs with extreme lexical nesting.

## Reproduction and limitations

Start from `01310d5` for the isolated result. The [diary](../log/04-stable-home-placement-investigation-diary.md) records the exact tailnet commands. Gate must see the two local links, and the timing link temporarily replaces the default benchmark command in this worktree. Run each long request in tmux. With the ordinary Gate route configured, use the following commands from the worktree root.

```sh
ticket=ttmp/2026/12/15/CTK-CL-RET5--review-native-runtime-and-compiler-toolkit-reuse
npm run -s gate -- link "$ticket/gate/70-homes.ts"
npm run -s gate -- link "$ticket/gate/71-home-tests.ts"
npm run -s gate -- test --base eb52f45 --no-supersede --suites cl/home-tests,cl/stable-homes,typecheck/packages/mid,typecheck/apps/common-lisp
OUT="$ticket/sources" tools/bench/uu.sh homes-repeat
npm run -s gate -- unlink 70-homes.local.ts 71-home-tests.local.ts
```

To recompute just the tables from the saved logs on the evidence commit, use

```sh
python3 "$ticket/scripts/37-footprint.py" "$ticket/sources/31-baseline-output.txt" "$ticket/sources/35-x64.txt" "$ticket/sources/35-arm64.txt"
python3 "$ticket/scripts/32-summary.py" "$ticket/sources/36-homes-sparse.jsonl" "$ticket/sources/38-homes-repeat.jsonl"
```

The benchmark uses the actual pre-elimination identities retained by one process. This keeps the inputs consistent between methods but may affect garbage collection. Its samples characterize the placement step on these compilers. This experiment cannot predict runtime throughput, total process memory, binary size, or how much of the overall compilation time this change saves.

## Later

- Revisit per-site remapping only if measured suspension widths justify copying on every resume.
- Revisit storage classes when two real clients need joint placement of differently sized or aligned values.
- Revisit the active-prefix proof if the compiler ever lowers `leave` or nonlocal transfers inside one uninterrupted region.
