---
Title: Hash table identity and storage diary
Ticket: CTK-CL-014B
Status: active
Topics:
    - frontend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/common-lisp/src/world/equality.ts
      Note: Paired structural worklist and rollback on a candidate mismatch.
    - Path: repo://apps/common-lisp/src/world/hash-tables.ts
      Note: Lisp operators, resizing, iteration and observations.
    - Path: repo://apps/common-lisp/src/world/hashing.ts
      Note: Key-specific ordered hashing and portable SXHASH.
    - Path: repo://apps/common-lisp/src/world/table-storage.ts
      Note: Traced slots, lookup and iterator traversal.
    - Path: repo://apps/common-lisp/test/hash-tables.test.ts
      Note: Stress, compiled file, key laws, distribution and generated trace tests.
    - Path: repo://ttmp/2026/12/15/CTK-CL-014B--common-lisp-symbols-packages-hash-tables-and-types/scripts/03-measure.mjs
      Note: Matched table lifecycle benchmark with distinct symbol and string key families.
    - Path: repo://ttmp/2026/12/15/CTK-CL-014B--common-lisp-symbols-packages-hash-tables-and-types/scripts/20-hash.mjs
      Note: Focused SBCL comparison and both check modes.
    - Path: repo://ttmp/2026/12/15/CTK-CL-014B--common-lisp-symbols-packages-hash-tables-and-types/sources/03-hash-lifecycle.csv
      Note: Default and preallocated table timings from uu.
ExternalSources: []
Summary: Traced hash tables, cyclic comparison and portable structural hashes.
LastUpdated: 2026-12-15T13:15:57.737293238-05:00
WhatFor: Review equality, tracing, rehashing, iteration and distribution.
WhenToUse: Implementing or verifying CTK-CL-014B hash tables.
---

# Hash table identity and storage diary

## Step 1 — Check the activation contract and choose test-specific key representations

I read the implementation revision 983e309 against the existing heap, equal comparison, exact number key and VM registration API. I inspected the shared package iterator expansion because both iterators need a captured state and a lexical macro.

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

**Assistant interpretation** Implement strong tables over live Lisp objects, the four standard tests, cycle-aware equality and stable SXHASH. Use the existing registration, macro and heap mechanisms.

**Inferred user intent** Exercise the reusable runtime with structural collections whose behavior can be tested across compilation, mutation and garbage collection.

### What I did

- Reviewed [MAKE-HASH-TABLE](https://www.lispworks.com/documentation/HyperSpec/Body/f_mk_has.htm), [GETHASH](https://www.lispworks.com/documentation/HyperSpec/Body/f_gethas.htm), [EQUALP](https://www.lispworks.com/documentation/HyperSpec/Body/f_equalp.htm), [SXHASH](https://www.lispworks.com/documentation/HyperSpec/Body/f_sxhash.htm), [MAPHASH](https://www.lispworks.com/documentation/HyperSpec/Body/f_maphas.htm) and [WITH-HASH-TABLE-ITERATOR](https://www.lispworks.com/documentation/HyperSpec/Body/m_w_hash.htm).
- Created a dedicated [probe](../scripts/20-hash.mjs) and [Gate configuration](../gate/65-hash.ts). Checked unsigned 64-bit arithmetic against the FNV-1a test vector for hello and obtained ten SBCL observations.
- Changed equal to take World, with the coordinator updating the sole production caller. Requested Syntax.iterator for the lexical macro expansion shared with the package subsystem.
- Implemented hash-tables.ts, table-storage.ts, hashing.ts and the table worklist additions in equality.ts. Integrated through the coordinator's machine and macro registrations.

### Why

A table contains a symbol test, count, growth and threshold controls and a bucket vector. Each private entry vector stores the key, value, next entry and cached nonnegative fixnum hash. Every stored reference is a traced Lisp word. Nothing in a process-wide host map can keep a dropped table alive. An EQUALP comparison of tables requires distinct tests for the keys and the values. The identity of an unrelated record must remain distinct even when its fields happen to contain similar words.

### What worked

The [probe](../sources/20-probe.txt) on tree 1589b5edb1bb71f3 confirmed the integer recurrence and [reference packets](../sources/20-probe-log.txt). After integrating the installers, [tree 7a24e6309e0149ae](../sources/20-integrated.txt) passed the application typecheck. The [job log](../sources/20-integrated-log.txt) shows ten matching packets. They cover stored NIL, key conversion, the optional default in SETF, the iterator's final one-value packet, current-entry mutation and order-independent EQUALP.

### What didn't work

The first permitted tmux invocation below was rejected after an approval timeout. The tool reported `The automatic permission approval review did not finish before its deadline. Do not assume the action is unsafe based on the timeout alone. You may retry once, or ask the user for guidance or explicit approval.` Retrying the identical request once started the job.

```sh
tmux new-session -d -s cl014bhashprobe 'npm run -s gate -- test --here --base df8f90a --no-supersede --suites cl/hash-tables > ttmp/2026/12/15/CTK-CL-014B--common-lisp-symbols-packages-hash-tables-and-types/sources/20-probe.txt 2>&1'
```

### What I learned

The active stack of structural traversal and the cache of completed nodes serve different purposes. A shared acyclic node contributes its complete hash at every occurrence. An active edge marks a structural cycle. A single conservative result for such cycles preserves equality for graphs with different periods.

### What was tricky to build

A candidate table key can itself be an EQUALP table or a cycle. Comparison uses a tentative checkpoint in the existing iterative worklist. If an entry with the same hash fails to match, the traversal discards its tentative pairs before trying the next entry. Values then compare using EQUALP independently of the key test. The MAPHASH cursor advances before machine.call and stores its next node in the traced state, so removal of the current entry need not preserve the removed link.

### What warrants a second pair of eyes

Review typed numeric zero signs and format tags, cross-world symbol hashing, collision rollback, the lifetime of an unpublished node during growth and the effect of a zero rehash hint.

### What should be done in the future

Exercise GC stress, cyclic and shared inputs, poor hash distributions, injected collisions, deep table keys and comparison against a reference map. The coordinator owns time measurements and cross-host checkpoints.

### Code review instructions

Review table-storage.ts first. Then read the mutation path in hash-tables.ts, the structural walk in hashing.ts and finally the paired worklist in equality.ts. With a cleanly scoped ticket link, run the following through tmux.

```sh
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-014B--common-lisp-symbols-packages-hash-tables-and-types/gate/65-hash.ts
npm run -s gate -- test --here --base df8f90a --no-supersede --suites cl/hash-tables,typecheck/apps/common-lisp
npm run -s gate -- unlink 65-hash.ts
```

### Technical details

The ordered mixer uses the [FNV-1a recurrence](https://www.rfc-editor.org/rfc/rfc9923.html) over words or UTF-16 units followed by [MurmurHash3 fmix64](https://github.com/aappleby/smhasher/blob/master/src/MurmurHash3.cpp). The output is reduced to the nonnegative signed 63-bit fixnum range. An empty size hint starts with one bucket. The default growth doubles when full. Integer growth adds a specified number of buckets. Crossing the requested occupancy or reaching capacity triggers at most one resize. A zero threshold is crossed at the first insertion and never causes an unconditional exponential retry.

## Step 2 — Exercise the graph and storage invariants under collection

I added focused tests through the VM and directly through the equality service. The coordinator's archive replay and the type agent's revised string predicate required a further change for vectors of element type NIL.

### Prompt Context

**User prompt** See Step 1.

**Assistant interpretation** Exercise value identity, mutation, compiled iteration, cyclic structures, stack usage and load behavior under the application test modes.

**Inferred user intent** Find defects early in the reusable storage and equality mechanisms.

**Commit (code)** 157a8e8 — Implement traced Common Lisp hash tables and cycle-aware structural hashing.

### What I did

- Added a cross-product for EQ, EQL, EQUAL and EQUALP against exact numbers, signed zeros, float formats, symbols, strings and pairs. Included 1/10 versus binary64 0.1 and a floating complex number with zero imaginary part.
- Compared active displaced bits with a packed vector. Compared rank-two arrays of different physical element kinds and equivalent elements. Adopted isStringElement for EQUAL and hashing so a zero-length NIL vector compares and hashes like an empty string. Inaccessible positive-length contents still signal on access.
- Enabled collection and verification on allocation in the liveness, collision rollback, iterator, growth, array and cross-world fixtures. Traced owner edges through replacement, removal, clearing and a table containing itself.
- Used all standard CL symbols for bucket observations. Each insertion is checked by lookup, replacement, removal and a second lookup. Measured structural keys made with a fresh cons during lookup.

### Why

Changes in array specialization must preserve the hash contract. A host-side table of values could pass lookups and leak keys. Checking the heap after each owner loses its edge tests both retention and release.

### What worked

The [Gate request](../sources/20-stress.txt) on tree 5ede5547c42b7932 passed the app typecheck and cl/hash-tables. The [job](../sources/20-stress-log.txt) matched ten SBCL observations and passed ten tests under each check mode. Both modes produced these results on the complete set of 978 standard names.

| Keys | Initial hint | Growth | Resizes | Buckets | Occupied | Longest chain |
|---|---:|---|---:|---:|---:|---:|
| Symbol | 0 | ×2 | 10 | 1024 | 637 | 5 |
| Symbol | 978 | ×2 | 0 | 978 | 611 | 6 |
| Pair | 978 | ×2 | 0 | 978 | 633 | 5 |
| Pair | 0 | +978 | 1 | 979 | 626 | 4 |

### What didn't work

Preallocating 978 buckets removed ten growth operations for symbol keys. It did not improve every measure. Occupied buckets fell from 637 to 611 and the longest chain grew from five to six. The experiment changes final bucket count too, so it cannot isolate a timing effect. No test command in this step failed.

### What I learned

A rank-one array with NIL element type can be a string even though no value can inhabit a cell. The active length controls traversal. With a fill pointer of zero, hashing such a vector does not attempt a read.

### What was tricky to build

The collision rollback fixture deliberately makes two failed comparisons share a subpair. A stale pair from the first rejected candidate would incorrectly admit the second one. Another fixture uses four different circular lists and exercises head, interior and tail deletion in one chain.

### What warrants a second pair of eyes

Check that array hashing and EQUAL continue to share the same string-element predicate when more character storage kinds arrive.

### What should be done in the future

Complete the generated trace comparison and nested table-key path. Capture any further findings in a final step.

### Code review instructions

Repeat the commands in Step 1. Inspect hash-tables.test.ts alongside each branch of the structural equality worklist. The raw log includes the two check-mode labels.

### Technical details

A binary DAG with 64 levels has more occurrences in its unfolded tree than a 64-bit counter represents. The 65,536-cell list exercises deep traversal independently. Neither case requires a recursive host call per pair.

## Step 3 — Compare generated operations and close the empty-table growth case

The two check modes passed the first stress set. A second review uncovered an interaction between deletion and a zero threshold. I added a regression, corrected the decision at the point of capacity reservation and verified the new rule with the same growth options.

### Prompt Context

**User prompt** See Step 1.

**Assistant interpretation** Close the key-equivalence and growth cases in the reviewed guide. Give independent evidence for cross-world and callback behavior.

**Inferred user intent** Provide a reproducible basis for shipping and later tuning this runtime component.

**Commit (code)** 2b3e03b — Check table lifetimes and collisions and align empty NIL strings with EQUAL.

**Commit (code)** 499685e — Bound hash table churn and verify growth domains, loaded literals and operation traces.

### What I did

- Constructed 19 representatives covering repeated names, NIL, exact numeric aliases, signed zero, float formats, case changes, active bit contents and conses. Drove an association list and actual tables through all 19 × 19 ordered pairs under each of the four tests. Compared returned words, counts, removal success, presence flags and contents after collection.
- Used the 978 standard names to label a chain of nested table keys. The matching cases project the innermost integer and single float to the same number. Changing the innermost key alone causes a mismatch.
- Added a compiled-file case with interned and uninterned names, literal strings, conses, a ratio and a bit vector. Compared the SXHASH packets after two instantiations with different symbol histories.
- Replaced the generic REAL expected type for malformed growth parameters with the correct union of integer and float intervals. Used a closed real interval for the threshold. Exercised the actual expected type with TYPEP inside a handler, including valid and invalid endpoints.
- Added an empty-table guard before the threshold crossing calculation. Added the test file explicitly to Gate's fingerprint inputs.

### Why

The association list selects a key by linear comparison and never sees the hash function. This detects inconsistent hashes for equivalent values, along with incorrect linking, removal, replacement and count updates. It shares the production equality predicate, so the SBCL packets and typed cross-product tests remain necessary independent checks of the predicate itself.

### What worked

| Evidence | Tree | Observations |
|---|---|---|
| [Model](../sources/20-model.txt) and [job](../sources/20-model-log.txt) | 8f5091eabb492106 | Both modes passed 13 focused tests, including generated traces and condition fields |
| [Churn](../sources/20-churn.txt) and [job](../sources/20-churn-log.txt) | 3a579171eef8662e | The repeated empty-table regression passed in both modes |
| [Loaded file](../sources/20-load.txt) and [job](../sources/20-load-log.txt) | 38a37db90db65602 | 13 passes and zero failures per mode, ten SBCL comparisons, matching SXHASH after independent loads |

All three narrowed local Gate requests passed typecheck/apps/common-lisp and cl/hash-tables. The latter suite requires SBCL. The coordinator owns the archive run and combined checkpoint.

### What didn't work

The Step 1 occupancy rule considered a zero threshold crossed on the first insertion. Repeating insertion and removal restored count zero but preserved the larger bucket vector. With a factor of two, k empty-to-one transitions could therefore allocate 2^k buckets. I found this by following the count through the code after the model run. I did not execute a runaway allocation. No command failed during this step.

### What I learned

An empty table already has at least one bucket. The revised rule consumes that capacity directly. If the threshold scaled to the bucket count rounds down to zero, growth waits until full capacity. This supersedes the rule in Step 1.

### What was tricky to build

A type-error expected type must reject its datum. A check against REAL alone admitted 1.0 as a multiplicative growth factor and 2 as a threshold. The new test evaluates the condition payload in the runtime rather than inspecting its printed syntax. Constructing nested type lists requires immediate rooting of each child across subsequent allocations.

### What warrants a second pair of eyes

The bucket mixer is deterministic. All structural cycles deliberately collide, and EQUALP keys that are themselves tables use only test and count. Pathological families can reduce lookups to linear scans. This ticket addresses synchronous, trusted Lisp programs and implements strong tables. Mutating key structure relevant to the chosen equality while stored remains outside that domain.

### What should be done in the future

Revisit the conservative table hash if application traces show many tables with identical sizes and tests as EQUALP keys. Additional object kinds with structural equality must define the corresponding stable hash inputs. Weak ownership would require a collector protocol for weak references.

### Code review instructions

Use the Step 1 commands with only the 65-hash ticket link. Read the two growth paths in reserve, then the zero-threshold regression in hash-tables.test.ts. Compare Step 2's bucket observations to the final log. The generated trace test and nested probe test are adjacent near the end of the file. Verify the compiled literal case before changing the representation of symbols or vectors.

### Technical details

The generated trace covers 1,444 ordered pair and test combinations. The deep probe has a successful path and a late failure path over structures of equal count and test. The key checkpoint can therefore accumulate tentative comparisons and roll them back in one iterative traversal. Test logs retain the test runner's automatic durations. No workstation timing benchmark was requested or interpreted.

## Step 4 — Measure capacity reservation on uu

I used the CL-014A timing protocol to compare the default growth strategy and a size hint for the actual 978 standard names. This changes only the call to MAKE-HASH-TABLE. All production code was shared between the two strategies.

### Prompt Context

**User prompt** See Step 1.

**Assistant interpretation** Use the ticket's timing plan to quantify the costs of a complete table lifecycle on the same data, with an experiment another developer can reproduce.

**Inferred user intent** Distinguish a demonstrable reduction in allocation and growth work from a practical speed difference on the running VM.

**Commit (code)** fead6c2 — Measure hash table sizing on standard Common Lisp names through Gate on uu.

### What I did

- Changed the timing suite locally with [92-identity-timing.ts](../gate/92-identity-timing.ts). Reused the [shell driver](../scripts/03-measure.sh) and timing isolation from CL-014A. Ran [the benchmark](../scripts/03-measure.mjs) through the existing tailnet client and tools/bench/uu.sh in tmux.
- Used one World and Machine. Prepared two symbol-key families using EQ and EQL, and two string-key families using EQUAL and EQUALP. EQUAL probes have equal content and distinct addresses. EQUALP probes use lower-case spellings. All Lisp key arrays are registered as roots and reused across policies.
- Instrumented a separate initial pass over all cases to observe capacity changes at every insertion and inspect bucket occupancy at full population. Repeated all cases in reverse with inspection disabled. For measured samples, ran two forward and reverse pairs using the CL-014A schedule. No measured loop calls tableStats or HASH-TABLE-SIZE.
- Constructed a fresh table, inserted all keys, looked up each initial value, updated through each probe, read each update using the original key, deleted via each probe and checked every miss with a supplied default. Verified counts before and after replacement and after removal. Each hit contributes its exact value to the checksum. The expected sum of the first 1,956 integers starting at zero is 1,911,990.
- Reduced the observations to a [CSV](../sources/03-hash-lifecycle.csv) with the [report script](../scripts/04-timing-report.py). This is offline reduction of the remote data.

### Why

The table size affects both relinking and the placement of keys. A known final count makes it possible to reserve adequate space on the initial allocation. EQ hashes symbol identities, so creating a distinct world for each policy would also change bucket placement. The shared world, matching keys, identical insertion order and preallocated word values control those differences.

### What worked

The [Gate verdict](../sources/03-hash-lifecycle-request.txt) records r7031, j7032 and tree d507ba7d80af2fa8 with no competing scheduled cores at the beginning or end. The [CPU state](../sources/03-hash-lifecycle.state.txt) records uu CPU 15 at 3,796 MHz before and 3,795 MHz after. The other sampled CPUs in the same group reported 0–0.4% activity. Each of the [32 observations](../sources/03-hash-lifecycle.jsonl) produced the expected checksum. Every measured interval had zero Lisp collections.

| Test | Default median ms | Default range ms | Hint median ms | Hint range ms | Occupied default / hint |
|---|---:|---:|---:|---:|---:|
| EQ | 11.136 | 10.803–15.940 | 10.964 | 10.709–15.944 | 630 / 606 |
| EQL | 12.344 | 12.287–15.440 | 12.040 | 11.399–15.420 | 630 / 606 |
| EQUAL | 42.720 | 40.544–49.158 | 40.905 | 40.512–41.371 | 641 / 619 |
| EQUALP | 69.576 | 68.027–69.889 | 68.719 | 67.616–69.527 | 631 / 617 |

All four default cases reached 1,024 buckets after ten resizes. All hinted cases started and finished with 978 buckets, with zero resizes. The maximum chain length was five in each configuration. The Lisp heap reported 992 allocations in every default lifecycle and 982 in every hinted lifecycle.

### What didn't work

All four timing ranges overlap. The observed decreases in median time of 1.5%, 2.5%, 4.2% and 1.2% respectively are inconclusive. Reservation clearly reduces resize work here. The samples do not establish a runtime improvement or justify changing the default policy. No timing submission or reduction command failed.

### What I learned

The size hint changes capacity immediately. At low occupancy it reserves many unused slots. At the end of insertion into this known workload the hinted table actually has 46 fewer slots. Both phases matter for memory planning.

### What was tricky to build

The warm-up and observed paths execute the same lifecycle. The statistics fields are copied into each measured row from the instrumented warm-up for that exact case. Repeating the occupancy walk during timed runs would include host observation work in the result. The allocation and collection fields instead come from before and after each measured interval.

### What warrants a second pair of eyes

The measured workload includes synchronous Machine.call dispatch, packet checks, argument construction, creation and the full series of mutations and queries. It does not isolate hashing or rehashing. The key construction and explicit Lisp collection before each run are outside the interval. Host JIT and host GC effects are uncontrolled. Four samples per policy provide a descriptive range. The first measured EQ and EQL lifecycles are visibly slower under both policies. No observations were discarded.

### What should be done in the future

A caller caring chiefly about large insertion batches could separately measure construction plus insertion. Measure the application's key and occupancy distribution before adopting a blanket size hint.

### Code review instructions

Review the script's root lifetime, two warm-up passes, checksum and ordering. Consult the saved CSV and raw rows first. To reproduce, choose a fresh label so that the committed observations remain intact. The exact request below used the shown label in a tmux session.

```sh
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-014B--common-lisp-symbols-packages-hash-tables-and-types/gate/92-identity-timing.ts && PATH="/home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet:$(dirname "$(command -v node)"):/usr/local/bin:/usr/bin:/bin" OUT=/home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/15/CTK-CL-014B--common-lisp-symbols-packages-hash-tables-and-types/sources tools/bench/uu.sh 03-hash-lifecycle; npm run -s gate -- unlink 92-identity-timing.local.ts
python3 ttmp/2026/12/15/CTK-CL-014B--common-lisp-symbols-packages-hash-tables-and-types/scripts/04-timing-report.py > ttmp/2026/12/15/CTK-CL-014B--common-lisp-symbols-packages-hash-tables-and-types/sources/03-hash-lifecycle.csv
```

### Technical details

The raw commit token 2e5e733+ denotes a dirty worktree. Use the Gate tree hash for identification. Gate reported server code b24aba9e4bbc and checkout tools/gate f00d4eacdefd. Only the submitted application tree was used for both strategies. The saved CPU state has trailing whitespace stripped.
