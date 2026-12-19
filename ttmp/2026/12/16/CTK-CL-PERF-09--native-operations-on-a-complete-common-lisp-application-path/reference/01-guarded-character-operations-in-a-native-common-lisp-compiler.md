---
Title: Guarded character operations in a native Common Lisp compiler
Ticket: CTK-CL-PERF-09
Status: active
Topics:
    - testing
    - tooling
DocType: reference
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: How a compiler proves indexed reads, validates character relations and measures the tradeoff between compilation and repeated application execution.
LastUpdated: 2026-12-16T22:06:04.895314883-05:00
WhatFor: Explain the implementation and interpret the measured evidence
WhenToUse: During review or before using these results in another workload
---

# Guarded character operations in a native Common Lisp compiler

An indexed read inside generated code involves two independent proofs. The first concerns the language operation. The function actually called must still implement the standard operation, with no required observation that the replacement would suppress. The second concerns the data. The compiler must identify the precise receiver and index, confirm that the representation supports the operation and prevent an old result from surviving a mutation.

This chapter follows those proofs through the Common Lisp compiler in `apps/common-lisp`. The implementation adds exact character relations and indexed reads of simple words to the existing guarded native calls. It also measures the cost of the proofs. For a selected set of library programs, the new paths removed 1,346 of 1,348 candidate operations from the ordinary service path over two complete reports. The median repeated block became 11.6% faster than the prior native deployment. It still took more time than the VM. Both observations influence the recommendation at the end.

## Choosing operations from an application

The earlier attribution study [[Projects/2026/12/17/PROJECT REPORT - CTK-CL-PERF-08 - Why compiling the busiest Lisp code slowed a service down|CTK-CL-PERF-08]] identified two anonymous functions in the CL-PPCRE implementation of repetition. They account for 18,936 VM dispatches over two calls to the event-report entry. Compiling the file saved interpreted instructions and increased elapsed time. The next experiment held the choice of program constant and changed which operations the generated program could execute on its own.

A replay of the actual calls showed that the two functions were responsible for 378 calls to `SCHAR`. A wider set of ten active function identities in eight program pools contained additional `SCHAR` calls, vector reads through `SVREF` and the case-sensitive predicates `CHAR<=` and `CHAR=`. The implementation uses the compiler's operator and layout rules for all eligible code. File names and observed program identities appear in the experiment's selection policy.

A **program pool** is the installed unit associating verified code with its live literals. Compiling one selected function can cause the compiler to lower additional functions in that unit. This distinction matters for startup. The eight selected pools contain 82 functions. Ten identities describe the observed workload. Eighty-two functions describe the work presented to the backend.

## An example with two dependent reads

Consider a vector whose first element is the string `"a😀b"`. The following definition first selects a string and then selects a character within that string.

```lisp
(defun nested-at (v i j)
  (schar (svref v i) j))
```

For `i = 0` and `j = 1` the answer is the single character U+1F600. The language's direct string storage uses scalar characters. An implementation which indexes the JavaScript UTF-16 representation by code unit would return a different result. The vector element could change between calls. The string contents could change while its object identity stays the same. The callable installed for either name could change as well.

One implementation would send a request to the runtime at each call and let the existing primitives handle these facts. It is the ordinary path and remains the point of comparison. For a sequence of simple reads, a substantial part of the cost can lie in leaving generated code, reconstructing the arguments and starting another invocation. The compiler instead determines whether the value can be prepared from the current live input words at entry and checked again at the point of consumption.

```text
inputs at one synchronous native entry

    v, i ──> check direct vector and index ──> [valid, v, i, string]
                                                          │
                                        checked receiver ─┘
                                                   │
    j ────────────> check direct string and index ──> [valid, string, j, character]

generated instructions
    verify SVREF identity and operands ──> one string value
    verify SCHAR identity and operands ──> one character value
    any declined call ───────────────────> ordinary service at its own PC
```

A prepared value is called a **projection** here. It is the particular field of a particular object identified by an index for this invocation. It is neither a persistent pointer into the Lisp arena nor a cached result available after returning to the language machine.

## From bytecode to a guarded operation

The earlier bytecode verifier establishes the operation sequence, packet depths and legal control transfers. The native compiler constructs sites, assigns offsets in the transfer frame, verifies the resulting layout, computes what each resumption must supply and lowers the checked operation to Mid. Mid describes the scalar operations, loads, control flow and result of the generated function. A native linker or a WebAssembly client implements the executable boundary.

The relevant source files are all under `apps/common-lisp/src/world/`.

| File | Responsibility |
| --- | --- |
| `native-sites.ts` | Recognize eligible calls, apply policy and verify the proposed site table. |
| `native-abi.ts` | Describe instruction effects and the layout of a function's transfer frame. |
| `native-reads.ts` | Track the origin of input words, prepare fields and clear validity on entry. |
| `native-transfer.ts` | Determine the actual live inputs to each resumption. |
| `native-frame.ts` | Pack input words and publish observations on a return to the machine. |
| `native-arithmetic.ts` | Construct total scalar expressions and the conditions for using their results. |
| `native-mid.ts` | Check the actual call, select the hit or miss path and preserve the packet prefix. |

### Selection and verification are separate stages

The host can supply a predicate when constructing the native backend. An experiment uses this to decline the new indexed operations while retaining the earlier calls. The stage graph makes the proposed sites and transfers inspectable.

```ts
const comparisons = native(nativeWindow).specialize(site =>
  site.kind === 'call' &&
  site.operator !== 'SCHAR' && site.operator !== 'SVREF')

const calls = native(nativeWindow).specialize(site =>
  site.kind === 'call')

const graph = calls.extend(bytecodeCompiler(world, form), world)
const stages = graph.stages().describe()
const layout = graph.get('sites').functions[functionId].layout
const transfers = graph.get('transfers')[functionId]
```

The comparison backend still permits the earlier call operations. Both predicates exclude unrelated loop, kernel and stack experiments. Describing the stages is passive. Requesting the site and transfer artifacts computes them. The compiler checks structural facts again because an intermediate stage can be replaced. Verification reconstructs the legitimate call operator and frame offsets without invoking an author-supplied policy a second time. A test alters a proposed read offset and exercises this check before lowering.

### Proving which words are available

A verified instruction may use a literal, an argument, a direct local or the result of another operation. The read planner walks forward from a possible resumption point and tracks copies of words it can identify. An origin is either a literal tagged word or a numeric lane offset in the current transfer frame. The implementation uses JavaScript `bigint` and `number` respectively for these two cases. A value of zero can therefore be represented without confusing it with a missing origin.

```text
prepare a plan for this entry
    assign known lanes to incoming arguments, locals and packet positions
    walk the straight-line portion of the verified code
        on a copy, carry the origin to the destination
        on a prepared read with two known origins
            append (operator, receiver source, index source, output lane)
            associate the output lane with the result
        on another computed result
            forget any prior origin at that result position
        stop when a required service or control split prevents this reasoning
```

This is a deliberately limited dataflow analysis. It can follow the output of a vector read into the receiver position of the next string read. It cannot predict the result of an arbitrary operation or merge branch-specific values by guessing which branch will run. A new resumption computes its own plan from the state available there.

### Preparing a read and consuming it

For a selected site, the frame reserves four signed 64-bit lanes. One is a raw validity flag. The others hold the receiver, index and element as Lisp words. The packer clears the validity flags on every entry, including entries that have no way to prepare a particular site. Before checking a dependent read it also clears the destination value of the current projection. This prevents a later read from following a handle left by an earlier successful use of that lane.

```text
clear the validity flag of every read slot
for each read available on this entry
    receiver = load the planned receiver
    index = load the planned index
    clear the result lane
    require a nonnegative tagged fixnum index
    require the direct storage kind for this operator
    untag the index and check it against the actual length
    if the checks hold
        store receiver, index and the checked element
        publish validity
```

The generated call checks the current callable against the actual callee in the packet. It also checks the original primitive eligibility flag. The read then needs three more predicates. The prepared lane must be valid, the observed receiver must equal the prepared receiver, and the observed index must equal the prepared index. A successful call produces one value in place of the callable and its arguments. A declined call publishes the original operands and the original continuation position. The ordinary service determines whether to return a value or signal a Lisp condition.

No allocation, mutation or user callback can intervene between preparation and use inside this synchronous region. A service that can change the world terminates the interval of validity. Input objects remain owned by the activation and installed program. This is why the compiler can supply the value without turning a raw native frame into an independently managed Lisp root. The original implementation declines the separate multi-frame stack plan for a root with read projections. Supporting the same proof across that boundary would require specifying the lifetime of each field after a peer call.

## A different proof for character comparisons

A character with scalar value `c` is represented as `16c + 11`. Over the permitted character domain this transformation preserves order and equality. Generated code can compare the complete tagged words directly once it knows each word is a character.

For every argument `x`, the predicate is `(x & 15) == 11`. Checking a bitwise OR of all the words would be unsound. Two low nibbles could contribute different bits and together equal 11 even though neither operand has that tag. The generated predicate therefore tests every argument separately. This matters for a one-argument relation too. Its pairwise result is vacuously true, but the sole argument still has to be a character.

The compiler uses the existing textual relation definitions. It handles the six case-sensitive relations within their supported arities. For ordering and equality it checks neighboring operands. Distinctness among more than two operands has a different requirement. In the sequence A, B, A, both neighboring pairs differ while the first and third characters agree. That form stays with the general primitive. Case folding likewise stays in the primitive. It has language rules beyond checking scalar order.

## Verifying the boundaries

A direct case verifies the result of the optimization. A useful negative case establishes that the runtime saw the original state when the assumptions failed. In this implementation the tests include the following observations.

- A vector contains a string with a non-BMP character. Both nested reads can succeed. Replacing the vector element or mutating the string changes the next answer.
- An expression computing the index can replace a primitive binding and trigger a collection. The callable selected earlier in the evaluation must still be the callable used by this invocation.
- Tracing a function makes the observation visible. A same-named function in another package does not acquire the guard for the standard symbol.
- A failed projection must not inherit a valid bit or a usable result from the preceding resumption. A service can return a new operand. Its first use must consult the current input state.
- Incorrect indices, unsuitable storage and noncharacter arguments retain their ordinary behavior. A branch that never executes the read must not acquire a new observable condition merely because the compiler considered it.
- An independent comparison spans 36 ordered pairs of six scalar boundary values under each of the six exact relations. Both native and WebAssembly targets exercise the new contract.

The operation suite also checks the use of character guards in other generated paths, including restartable loops and packed recursive calls. The narrowed checkpoint `r11190` ran the reached Common Lisp workspace and the operation service on both architectures. Each host passed 935 tests in each checks mode. The later startup probe `r11211` established the structural counts before the timing campaign.

## A real miss that should remain a service

The service diagnostic records every time the generated operation needs the ordinary path. It also records which instruction requested the fallback. In the wider set, two of the original 1,348 candidates fell back, one per report. On both architectures the remaining case occurs in the same anonymous scanner function.

```text
scanner.lisp, function 14, source start 17076
    PC 153    1-          compute the preceding index
    PC 154    one         retain the primary result
    PC 155    SCHAR       read using the newly computed index
```

By the time the function reaches PC 155, the operands have the right types. At entry, however, the index is the future result of a guarded arithmetic operation. The copy analysis does not know it. Predicting a decrement in the packer would duplicate arithmetic before knowing that the call at PC 153 succeeds. Reusing the original index would produce a wrong character. The implementation correctly retains the ordinary service. The expected benefit of handling this case is one invocation per report under this profile. A more general execution strategy could reduce the need for such predictions, but the evidence does not justify adding this special case to the packer.

## How the change affects an entire application

The experiment checks the same event-report answer in every worker and compares three selections of operators within the same group of functions. The previous-operator policy declines the newly introduced operators in the current compiler. It is a controlled comparison of lowering decisions, independent of differences between historical compiler builds.

| Wider selection over two reports | Native invocations | Services | Fast calls | Input words | Output words |
| --- | ---: | ---: | ---: | ---: | ---: |
| Previous operators | 6,710 | 9,222 | 2,064 | 18,224 | 12,346 |
| Add character comparisons | 6,564 | 8,638 | 2,648 | 18,420 | 10,874 |
| Add indexed reads as well | 5,802 | 7,876 | 3,410 | 21,792 | 9,968 |

Each report now requires 673 fewer services and 454 fewer generated invocations. A service and an invocation have different accounting rules, so the two changes need not be equal. The reduction in output words is smaller than the increase in input words. The new path transfers a net additional 595 words per request. The validity flag is control data and is outside these Lisp-word counts.

The two leading repetition functions provide a narrower check. The new operations eliminated all 378 SCHAR services associated with these functions over two reports. Their native invocation count fell from 2,832 to 2,454. Checking the actual dynamic work establishes why a timing comparison is meaningful.

### Warm service

The timing comparison `r11172` used 20 fresh workers in total. The first part measured two policies on the two repetition functions in both orders. The second part crossed the four wider deployments over four worker positions. Each worker served 1,000 checked reports and a matched block of cached replies. Measurements on uu used the repository's reserved timing CPU. The table gives medians across workers. The paired comparisons below use differences within matching orders.

| Wider deployment | Seconds per 1,000 reports | Median response | Empirical p99 | Lifetime peak RSS |
| --- | ---: | ---: | ---: | ---: |
| VM | 9.639 | 8.292 ms | 35.356 ms | 393.13 MiB |
| Previous operators | 13.239 | 11.964 ms | 39.991 ms | 501.25 MiB |
| Add comparisons | 12.580 | 11.335 ms | 39.503 ms | 498.61 MiB |
| Add reads too | 11.704 | 10.453 ms | 38.744 ms | 500.71 MiB |

Relative to previous operators, the paired median saving was 1.502 seconds per block. The four savings ranged from 0.729 to 1.729 seconds. The change in the ratio of marginal medians was 11.6%. The two-function comparison saved a median 266 milliseconds per block. The wider comparison with the VM had the opposite result. The new generated deployment took a paired median 2.065 seconds longer per block. All four orders agreed. The lifetime peak remained about 108 MiB above the VM.

### Compiler costs and first use

The warm sequence excludes preparation. A second campaign, `r11224`, measured the first `Session.start` on the same selected identities in 16 fresh processes. The time of `nativeWindow` is included in the native backend time. The remaining column is the difference within each worker, reported separately. The displayed medians need not add exactly.

| Deployment | First report | Native backend | Window construction | Other lowering and binding |
| --- | ---: | ---: | ---: | ---: |
| VM | 79.8 ms | 0 | 0 | 0 |
| Previous operators | 5,272.4 ms | 5,199.3 ms | 3,025.9 ms | 2,173.4 ms |
| Add comparisons | 5,258.7 ms | 5,185.8 ms | 3,035.6 ms | 2,161.1 ms |
| Add reads too | 5,698.8 ms | 5,630.6 ms | 3,352.3 ms | 2,278.3 ms |

The graph grew from 39,656 to 41,176 Mid values across the selected units. The sum of the per-pool maximum frame lengths grew from 577 to 615 words. The observed installed images had the same total size within each target, 599,936 bytes on x64 and 615,712 on arm64. Unchanged image file size does not imply an unchanged volume of lowering or allocation work.

The first report cost an additional paired median 238.6 milliseconds relative to the earlier native operators. All four differences were positive. A simple recovery estimate uses the earlier paired steady saving of 1.502 milliseconds per report.

```text
additional first-use time     238.6 ms
saving per subsequent report    1.502 ms
additional reports to recover the cost
    ceil(238.6 / 1.502) = 159
```

The calculation combines estimates from distinct campaigns. It assumes that the service continues to execute the same workload under comparable conditions. Its meaning is restricted to the two native policies. Relative to the VM the new policy costs more in both phases, so a longer run cannot repay its first-use penalty at the measured rates.

## Decision and reconstruction

The compiler retains the guarded operations for eligible native code. The application selection policy remains explicit. The experiment supports a compiler change in the implementation of an operation and supplies no evidence for expanding the general application default. The next questions concern the cost of calls that remain, how much of the selection to compile, and whether validated products can be reused across processes.

The ticket contains the precise policy in `scripts/02-policy.mjs`, observed service behavior in `sources/04-miss-x64.txt` and `sources/04-miss-arm64.txt`, warm timing rows in `sources/05-workers.tsv` and first-use rows in `sources/08-workers.tsv`. Run the reader below from the compiler checkout. It verifies the shared selection, recomputes the tables and checks the two observations of the remaining misses.

```sh
ticket=ttmp/2026/12/16/CTK-CL-PERF-09--native-operations-on-a-complete-common-lisp-application-path
python3 -B "$ticket/scripts/09-evidence.py" | cmp - "$ticket/sources/09-review.txt"
```

Use the guide's Gate configurations for a fresh execution on both targets. The production implementation, tests, original timing records and decision are recorded in the PERF-09 work ending at `c9a7422`. The application measurements cover this pinned event service. Generality across a second application requires a separate comparison.
