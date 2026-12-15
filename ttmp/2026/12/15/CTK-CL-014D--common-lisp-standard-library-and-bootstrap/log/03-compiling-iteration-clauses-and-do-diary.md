---
Title: Compiling iteration clauses and DO diary
Ticket: CTK-CL-014D
Status: active
Topics:
    - frontend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/common-lisp/src/world/loop-lower.ts
      Note: Source control emission
    - Path: repo://apps/common-lisp/src/world/loop-plan.ts
      Note: Source parsing and schedule validation
    - Path: repo://apps/common-lisp/src/world/loop.ts
      Note: Graph and shared DO expander
    - Path: repo://apps/common-lisp/src/world/syntax.ts
      Note: Rooted words and local iterators
    - Path: repo://apps/common-lisp/test/loop-plan.test.ts
      Note: Passive graph inspection and errors
    - Path: repo://apps/common-lisp/test/loop.test.ts
      Note: Execution, linkage and stress tests
    - Path: repo://ttmp/2026/12/15/CTK-CL-014D--common-lisp-standard-library-and-bootstrap/scripts/10-loop.mjs
      Note: Direct SBCL packets
    - Path: repo://ttmp/2026/12/15/CTK-CL-014D--common-lisp-standard-library-and-bootstrap/scripts/10-work.mjs
      Note: Comparative work measurements
    - Path: repo://ttmp/2026/12/15/CTK-CL-014D--common-lisp-standard-library-and-bootstrap/scripts/11-iteration.mjs
      Note: Iteration selection and setup
ExternalSources: []
Summary: Build and qualify the LOOP graph and DO expansions.
LastUpdated: 2026-12-15T15:04:59.508401088-05:00
WhatFor: ""
WhenToUse: ""
---

# Compiling iteration clauses and DO diary


## Step 1 — Establish the observable order of iteration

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


**Assistant interpretation** Implement CL-014D iteration after the revised guide in `2a9c0c6` was reviewed and uploaded.

**Inferred user intent** Use LOOP as a realistic independent compiler client. Retain evidence about the value of a plan and its cost relative to ordinary DO.

### What I did

Reviewed the full updated CL-014D guide and the earlier control, iterator and reference implementations. Read `expand.ts`, `syntax.ts`, `package-macros.ts`, `hash-tables.ts` and `test/iteration.test.ts`. Probed SBCL via a dedicated Gate suite using 35 programs. The input forms and the full result packets reside in `scripts/10-loop.mjs` and `sources/10-probe.txt`.

### Why

A single traversal of the original clauses must distinguish forms evaluated before the loop from forms evaluated in a binding group on every iteration. Counting the number of completed iterations alone can hide extra evaluations.

### What worked

Ran `npm run -s gate -- link ttmp/2026/12/15/CTK-CL-014D--common-lisp-standard-library-and-bootstrap/gate/52-loop.ts`, then `npm run -s gate -- test --here --base 6ee5053 --no-supersede --suites cl/loop` in tmux, and `npm run -s gate -- unlink 52-loop.local.ts`. Tree `8e54c3938602440d` passed in job `898dc2-j2`. Source initialization and the arithmetic bound preceded INITIALLY. An assignment driver preceding the arithmetic limit ran three times for two body executions. On an empty arithmetic range a subsequent assignment driver did not run.

### What didn't work

The copy helper initially referenced the previous ticket. `head -32 ttmp/2026/12/15/CTK-CL-014D--common-lisp-standard-library-and-bootstrap/sources/10-probe.txt` failed with `No such file or directory`. Moved the new evidence to this ticket and restored the previous ticket's original file from its unchanged index. Verified that the previous ticket has no diff for that file and corrected the helper.

### What I learned

A zero-value exit appears as NIL in MULTIPLE-VALUE-LIST. A loop returning NIL has packet (NIL). Keeping the packet intact is required for a valid reference comparison.

### What was tricky to build

The macro must retain variable identity while recognizing grammar words by name regardless of their home package. `Syntax.name` tests CL identity, so only the new grammar uses direct symbol names. Fresh labels are expansion-owned.

### What warrants a second pair of eyes

Review the timing of parallel and sequential drivers, finalization and early returns. Confirm both branches of conditional grouping and compound types in destructured patterns.

### What should be done in the future

Implement a graph for clause parsing, validation and lowering. Test passive plan inspection, compilation into a separate world, dynamic references and packet results. Measure work by counting events with no laptop timing.

### Code review instructions

Read the grammar at [LOOP](https://www.lispworks.com/documentation/HyperSpec/Body/m_loop.htm), [expansion order](https://www.lispworks.com/documentation/HyperSpec/Body/06_aad.htm) and [DO and DO*](https://www.lispworks.com/documentation/HyperSpec/Body/m_do_do.htm). Compare the last rows of `sources/10-probe.txt`.

### Technical details

The reference executes each form with EVAL, wraps its results in a list and captures a single line with pretty printing disabled. This avoids comparing incidental line breaks. DOLIST and DOTIMES already have expansions with stress and independent load tests, so they remain in place.

## Step 2 — Parse, check and lower LOOP, DO and DO*

### Prompt Context

**User prompt** See Step 1.

**Assistant interpretation** Build one graph that carries operands through nested clauses and a validated plan to Lisp source. Reuse the existing resolver and VM.

**Inferred user intent** Make pass boundaries available for inspection and experiment without losing normal Lisp scope or compilation behavior.

**Commits** `b065130` records the reference and probe. `5bf7cab` adds the LOOP grammar and plan. `533372a` implements expansion, control lowering and runtime coverage.

### What I did

Added `world/loop-plan.ts`, `world/loop-lower.ts` and `world/loop.ts`. The coordinator installed `installIteration` in the session service. DO and DO* share one expansion. User tags reside in their own TAGBODY. STEP is stored only when supplied. DO uses PSETQ, DO* uses SETQ. Both receive an outer NIL block, so RETURN can exit from an initializer.

LOOP parses names only in grammar positions. Each top-level clause preserves source operand bounds. Nested IF, WHEN and UNLESS clauses consume selectable AND groups, ELSE and END. Planning registers each bound identity once, including the variables under hash USING and the destinations in branches that might never execute. Implicit and explicit accumulator destinations are separate. Ordinary LETs and iterator macros establish source inputs. A parallel driver group holds writes privately until the expressions that can observe old values have run.

### Why

A fused parser and emitter cannot classify a destination before all clauses have been seen. Using the toolkit graph also leaves a cheap inspection point for other consumers. The graph borrows a rooted input from the expansion. No generated Lisp identity is valid for use in a foreign world.

### What worked

The Step 1 focused command passed on all three of the following trees.

- `4616a42af0daf35c`, job `5a7bda-j2`, validated parsing, names from other packages, source sections and eleven conflicting or malformed inputs.
- `6598f19e0fb244d6`, job `e6b76b-j2`, matched all 35 SBCL packets after independent compilation and loading.
- `a3e3e6853035e71b`, job `c1e178-j2`, matched the same 35 and passed eight application tests. These cover labels, cleanup, typed defaults, nested destructuring, arithmetic order, active lengths, named blocks, body tests, controlled exits, auxiliary hash values, removing the current key and all package iterator access modes. Fresh-world stress collection and heap verification were enabled for the linked iterator tests.

### What didn't work

The development search `rg -n '\.use\(|graph\.get\(|observe\(' apps/common-lisp/test/{backend,kernel,session}*.test.ts` reported `zsh:1: no matches found: apps/common-lisp/test/backend*.test.ts`. Repeated the search across existing test files and used the backend observer demonstrated in `numeric.test.ts`. The initial focused verdicts all passed.

### What I learned

The shared multiple-value iterator determines valid entries from its first value. Neither a NIL key nor a NIL value ends iteration. The package fixture distinguishes a symbol's package of origin from the package in which it is accessible.

### What was tricky to build

The body of a loop sees all variable bindings. A WITH initializer sees preceding groups, with each AND group initialized before publication. The assignment driver with THEN reads current values on entry or previous values on later steps. A fresh MACROLET definition expands LOOP-FINISH to a GO of the owning finalization label. An ordinary RETURN-FROM carries an arbitrary result packet past that label.

### What warrants a second pair of eyes

Check the group schedule against the source order for all combinations of drivers. Inspect typed defaults and use of fresh symbols when custom type definitions expand.

### What should be done in the future

Run the iteration source archive and a work-count experiment. Check whether a first-step flag in the generated loop is necessary in common cases.

### Code review instructions

Begin with `loop-plan.test.ts`. Its additional graph node derives the schedule from the plan while checking that no Lisp heap allocations occur and that the dormant source expression is never called. Follow the graph in `loop.ts`, then read `loop-lower.ts` and `loop.test.ts`.

### Technical details

A list accumulator holds a live head and a private tail cell so INTO is observable in source order during the loop. APPEND copies each chunk. NCONC links the supplied spine. Each subsequent operation updates only the final link and inspects only the new chunk. SUM and COUNT use a correctly typed zero, while extremum aggregation takes the first observed value. See [accumulation](https://www.lispworks.com/documentation/HyperSpec/Body/06_ac.htm), [termination](https://www.lispworks.com/documentation/HyperSpec/Body/06_ad.htm), [conditional execution](https://www.lispworks.com/documentation/HyperSpec/Body/06_af.htm) and [destructuring](https://www.lispworks.com/documentation/HyperSpec/Body/06_aag.htm).

## Step 3 — Compare the two programs and change the first update schedule

### Prompt Context

**User prompt** See Step 1.

**Assistant interpretation** Compare equivalent statement-oriented DO and LOOP source. Measure storage and execution work and try a smaller emitted control flow.

**Inferred user intent** Use concrete evidence to improve the compiler while keeping one lowering path.

**Commits** `59c9a4d` records work counts and the first source review. `fd97228` places the first eligible update on the back edge.

### What I did

The independent `scripts/10-work.mjs` builds the same calculation twice. Each function accepts N and returns the sum from zero through N-1 and a list of all odd values in increasing order. DO builds a reversed list and calls NREVERSE once. LOOP maintains the public INTO list and a private tail as it goes. I walked the first expansion to count unique conses, used the existing backend observer to obtain the actual function body instruction count, and used `Session.describe()` before and after each already compiled call unit. I checked the sum exactly and every list element, including the empty and one-iteration cases.

### Why

In the first lowering an arithmetic increment ran as a test against a special first-iteration flag at the loop head. Moving a later driver above another driver's test would change behavior. Moving the first unconditional advance to the edge returning to the head causes it to run once for each completed body and never on early exit. This preserves the same order while removing a test, a binding and a repeated flag assignment.

### What worked

All four runs used the Step 1 Gate command. The final comparison used inputs 0, 1, 2, 3 for the two parity branches, then a size at which the returned pairs alone exceed the measured 4,096-word heap capacity. With a header and two fields each pair occupies three words. Therefore `2 * (floor(4096 / 3) + 1) = 2732` is the first even input producing more live pair words than this capacity.

| Program at N=2732 | Expansion conses | Static instructions | Executed instructions | Calls | Allocations | Words | Collections |
|---|---:|---:|---:|---:|---:|---:|---:|
| DO | 61 | 79 | 125701 | 12298 | 1368 | 4103 | 2 |
| LOOP before scheduling | 121 | 97 | 129806 | 13662 | 1368 | 4103 | 2 |
| LOOP after scheduling | 110 | 88 | 116140 | 13662 | 1368 | 4103 | 2 |

Tree `abaf5a180f4fa773`, job `d9c7ba-j2`, and tree `015ef403f64ae111`, job `3ca33d-j2`, returned sum 3,730,546 and 1,366 ordered elements. The optimization eliminated 13,666 instruction executions. The same source packets and application tests still passed.

### What didn't work

The first trial, `7ad4d98f53ad8050` job `67cd6b-j2`, assumed four words per pair and observed no collection. The second trial, `af3b1b7ef8816bf7` job `915e2c-j2`, corrected the size but used the compiler session's capacity. The execution session had grown larger. It still observed zero collections. I changed the measurement to use the actual target capacity after installing the function and performed both comparable runs with that corrected program.

### What I learned

Fewer VM instructions do not imply fewer function calls. LOOP retained 1,364 extra calls compared with DO while allocating the same number of objects. The experiment gives no elapsed-time conclusion.

### What was tricky to build

When a later driver uses BY, its step can invoke Lisp and can observe earlier driver state. Later updates therefore stay at their source position. Only the first eligible update can cross the jump to the top of the loop.

### What warrants a second pair of eyes

Inspect assignment and arithmetic groups connected with AND. Their staged state stays visible only after publication. Consider testing additional descending or floating ranges and calls from user-supplied step functions.

### What should be done in the future

Run elapsed-time comparisons on uu if useful. Review original iteration programs from the archive and check their fixture ownership.

### Code review instructions

Read `sources/10-capacity.txt` and `sources/10-backedge.txt` side by side. The first counts reflect the original control flow in `533372a`. The final program is `fd97228`. Review `advance` in `loop-lower.ts` and the function definitions in `scripts/10-work.mjs`.

### Technical details

Allocated words equal the increase in live words plus the increase in reclaimed words. This accounts for collections without depending on heap addresses. Each observed interval includes an equivalent caller unit linked in its own session, with compilation, expansion inspection and the explicit pre-call collection outside the interval.

## Step 4 — Publish simultaneous values before testing a terminating index

### Prompt Context

**User prompt** See Step 1.

**Assistant interpretation** Review all literal iteration programs from the pinned source, add their fixtures and independently test ambiguous interactions between drivers and final forms.

**Inferred user intent** Give developers both the independent reference and any contradictory archive result, preserving differences for review.

**Commit** `4eea303` corrects publication, terminal tails, IT scope and the missing archive helper, and records additional comparisons.

### What I did

Reviewed the catalog for 836 original iteration expressions and the exact three fixture sources in the hash-checked archive. The five remaining registrations originated in test generation and have no verified literal body in this catalog. The selected subset includes two uses of EVAL, limited to a bounded result packet and the arity of the local LOOP-FINISH macro. Package operations affect only named test packages. The selector requires the pinned iteration filenames and the reviewed cases for EVAL and DELETE-PACKAGE. No program requires file access. The runner is owned by the coordinator. The chapter module is `scripts/11-iteration.mjs`.

The hash fixture reads the upstream initializers before its first test, including the actual LOOP and SETF calls. The package fixture preserves the two original packages and their use relationship. For the accumulator tests I retained all three SPECIAL declarations. The source files remain in the existing pinned fetch. The initial probe `tar -tzf` found the three required source paths.

### Why

An arithmetic index has a next value even when that value terminates iteration. An exhausted list delivering elements cannot supply its next item. In an AND group this difference determines whether the final forms see the newly published simultaneous values or the old ones.

### What worked

The machine now stages the arithmetic step and the other right hand sides, then publishes the group before testing bounds. IN and ACROSS still check for an available element first. A simple ON binding is the active cursor and therefore can contain a terminating atom. For destructured ON, an exhausted cursor has no components to publish.

The Step 1 command passed 82 direct comparisons at `35230cfb814d075e`, job `81540e-j2`, and then 86 at `038e8744e9c7bca2`, job `99f5f2-j2`. Eight node tests passed on both requests. The independent upper and lower bound checks in `sources/10-bounds.txt` report the terminal index together with the number of executed bodies.

| Sequence | Index observed in FINALLY | Bodies executed |
|---|---:|---:|
| From 1 to 5 | 6 | 5 |
| From 1 below 5 | 5 | 4 |
| From 10 downto 0 | -1 | 11 |
| From 10 above 0 | 0 | 10 |

### What didn't work

The same focused command returned `AssertionError [ERR_ASSERTION]: Expected values to be strictly equal` on these differential runs, even though all eight individual tests had passed.

- Tree `f51fee85dde5c49a`, job `22085a-j2`, `8 !== 0`. Two arithmetic indices returned (1 4) in FINALLY where the reference returned (2 5).
- Tree `d42e6d0ef17f759b`, job `326464-j2`, `19 !== 0`. The additional probes identified a second distinction. The simple variable in ON retained the last cons instead of the final atom.
- Tree `2a97a37f80bfc12c`, job `898b36-j2`, `21 !== 0`. INITIAL exposure of the ON cursor and its use in a simultaneous assignment also differed. To eliminate an incidental printer difference on shared tails I changed the probe to compare identity with EQ. I made IT lexically bound in the ELSE test so the test distinguishes the meaning of the name from an unbound-variable condition.

The coordinator's first independent ANSI iteration run, `b7285e-j2`, matched 819 of 836 selections. Thirteen encountered `unbound function SYMBOL<`, including `iteration/loop6.lsp#LOOP.6.6:79: unbound function SYMBOL<`. The auxiliary definition uses APPLY, STRING<, SYMBOL-NAME and MAPCAR. I added its name to the setup dependency set. Four more cases, LOOP.1.40 through LOOP.1.43, were marked `reference-error` by SBCL itself. The pinned expected values are respectively 5, 4, 0 and 1. The independent SBCL programs and the VM yield the four terminating indices in the table.

A read-only `tar -xOzf …/iteration/loop7.lsp | head -50` displayed the header but terminated early with `Cannot write: Broken pipe`. Subsequent inspections used sed to consume the entire stream.

### What I learned

The [arithmetic clause](https://www.lispworks.com/documentation/HyperSpec/Body/06_abaa.htm) describes terminating after the index passes the inclusive bound. The implementation preserves the terminating index in FINALLY in agreement with SBCL. The archive expects the previous in-range value, a separate result that must remain visible. Also, SBCL's interpretation of the [IT rule](https://www.lispworks.com/documentation/HyperSpec/Body/06_af.htm) reserves the immediate first selectable operand following the test. I chose this interpretation. An operand IT in ELSE or following AND resolves normally in its enclosing lexical environment. Both cases now have explicit tests.

### What was tricky to build

The order of publication can affect other side effects even when the body is never entered. A right hand side connected by AND must observe old state even if a range's proposed update reaches the limit. The new test suite includes a zero-length range and an assignment whose effect is retained by finalization.

### What warrants a second pair of eyes

Retain the distinctions between an SBCL comparison, an original expected packet, and a standalone program with independently reviewed expectations. The four contradictory observations must not silently enter the paired count.

### What should be done in the future

Check the coordinator's next iteration replay after the helper addition. Keep the passing body set separate from the generated registrations.

### Code review instructions

Read `scripts/11-iteration.mjs` and the `after`, `publish` and `tests` arrays in `world/loop-lower.ts`. Compare `sources/10-{order,groups,binding}.txt` with `sources/10-published.txt` and `sources/10-bounds.txt`. The raw diagnostic exports remove trailing spaces from SBCL comment-only lines.

### Technical details

The type and storage representation stays unchanged. The macro now emits post-publication bounds for a group and uses the actual simple variable as an ON cursor. The tests still use the shared iterator macros and existing VM multiple-value bindings.

### Replay result

The coordinator's repeat after the SYMBOL< dependency passed all 831 available paired observations and matched one additional source-only expected packet. Four original expectation disagreements remain documented above, giving 832 archive matches across 836 selections. The 86 independent SBCL programs in `sources/10-bounds.txt` include the four terminal index checks.

## Step 5 — Recheck I/O programs whose fixtures and bodies need LOOP

### Prompt Context

**User prompt** See Step 1.

**Assistant interpretation** Include reviewed original I/O forms in the cumulative replay, preserving every approved result. Record differences between a VM implementation defect and a conflicting reference expectation.

**Inferred user intent** An industrial implementation must support cross-chapter use. A good test of LOOP includes genuine character sweeps, logical pretty printer blocks and decimal formatter comparisons.

### What I did

I audited the selected original bodies in the coordinator's inert catalog `b3d8e5-j2` against the earlier CL-014C results. The chapter selector, source list and fixture dependency installer are in `scripts/12-io.mjs`. I inspected the pinned archive using `tar -xOzf /home/manuel/code/wesen/go-go-golems/_third_party/archives/ansi-test-b9536e286dcff1c221c8aa8aa235e45d1cfc4b4b.tar.gz ansi-test-b9536e286dcff1c221c8aa8aa235e45d1cfc4b4b/auxiliary/ansi-aux.lsp` and repeated the read for the path, stream, structure, float marker and Roman numeral definitions. Inputs stay in the pinned archive. The helper selects specific initializers from it.

- Centralized graphic classification and character name conversion in `world/characters.ts`. The reader, printer, CHAR-NAME, NAME-CHAR and GRAPHIC-CHAR-P use the same implementation. The Node target uses Unicode letters, marks, numbers, punctuation, symbols and space separators. The case functions remain ASCII. STANDARD-CHAR-P is restricted to printable ASCII and newline.
- Implemented print-length-sensitive graph discovery on list links. It accounts for the extra visible children of a shared tail when that tail starts its own list. A dotted atom is printed before considering the limit. If the tail is a list the limit takes precedence over circularity.
- Accepted signed minimum widths on aesthetic and standard fields. The existing padding function still enforces minpad and colinc. In #S syntax, initialization argument names keep keyword markers and the slot values inherit the selected escape setting.
- Extended the focused comparison with four additional generated-field or structure programs and added stress tests for the three changes above.

### Why

[CHAR-NAME](https://www.lispworks.com/documentation/HyperSpec/Body/f_char_n.htm) and [the character FORMAT directive](https://www.lispworks.com/documentation/HyperSpec/Body/22_caa.htm) require names for simple non-graphic characters. Using the same name mapping in [the printer](https://www.lispworks.com/documentation/HyperSpec/Body/22_acb.htm) makes readback testable with ordinary character syntax. [PPRINT-POP](https://www.lispworks.com/documentation/HyperSpec/Body/m_ppr_po.htm) describes the order of the three termination tests. Changing the order in the block alone would leave an unused `#1=` marker on a visible element when a second occurrence is hidden.

### What worked

The minimal Unicode property probe passed under Node, Gate job `1ec577-j2`, tree `903ff2a0c5ac3e92`. Its original input covered printable space, sharp s, an owl, a combining mark, a digit and punctuation plus control, separator and noncharacter cases. The actual implementation uses the same ES Unicode properties. No new toolkit or host dependency was needed.

The focused request in tmux was `npm run -s gate -- test --here --base 6ee5053 --no-supersede --suites cl/loop`. Job `709038-j2` passed 29 tests and 86 independent SBCL programs. Job `ca33e3-j2`, tree `f1cae8e9fe4b32fa`, passed 30 tests and 90 SBCL programs. The work experiment still reports 125,701 and 116,140 VM instructions for the 2,732 element run. The current integrated collector ran once per program, compared with two collections on the earlier tree. I unlinked only `52-loop.local.ts`.

### What didn't work

The coordinator's initial `cl/ansi-io-loop` request `50ed6c-j4` reported 288 matches in 360 selected programs, with 343 available for paired observations. Representative errors included `unbound variable *LOGICAL-PATHNAMES*`, `expected integer FORMAT parameter` in FORMAT.A.29 and FORMAT.S.29, and `Maximum call stack size exceeded` while observing the long failure list returned by FORMATTER.C.4A. The latter test exposed missing non-graphic character names. The correct sweep returns NIL.

The next replay `de090f-j4` matched 353 of 360. Two remaining paired differences, PRINT-LENGTH.11 and SET-SYNTAX-FROM-CHAR.SHARP.2, required a syntax marker on structure keyword arguments and authority to evaluate the copied sharpsign-dot literal integer 1. A third required COMPILE, which the coordinator owns. A search for the source of reader macros included a nonexistent path and reported `rg: apps/common-lisp/src/world/reader-primitives.ts: No such file or directory (os error 2)`. The dispatch and authority checks are in `world/reader.ts` and `world/session.ts`.

### What I learned

For the exact value 1.0, SBCL and the VM produce `1.` for `~2F`, `+1.` for `~3@F`, and `1.0e+0` for `~6E`. The archive expects `1.0`, `+1.0` and ` 1.e+0` respectively. See [fixed-point output](https://www.lispworks.com/documentation/HyperSpec/Body/22_cca.htm) and [exponential output](https://www.lispworks.com/documentation/HyperSpec/Body/22_ccb.htm). PRINT-STRUCTURE.1 expects a symbol in CL-TEST when printing with escapes disabled then reading in COMMON-LISP-USER. SBCL and the VM both report the name mismatch. [The *PRINT-ESCAPE* definition](https://www.lispworks.com/documentation/HyperSpec/Body/v_pr_esc.htm) describes suppression of package prefixes.

### What was tricky to build

Finite list discovery tracks the remaining length at each cons. An independently shared tail gets its own full allowance. Rescanning the already traversed cdr edges must avoid counting them again. The test uses two paths to a tail whose second cell contains shared data. It also checks an atom tail, a self-referential tail and the point where the second occurrence first becomes visible.

### What warrants a second pair of eyes

Review the scope of `Session.readEval(true)` for the pinned copied-dispatch test. Its fresh session has no file provider. The separate base-character initializer is a constant expression evaluated at initialization, with its read-time evaluation prefix removed. The test bodies are unchanged. The general Unicode category table follows the runtime's Unicode version. Classification of newly assigned code points can differ between Node releases.

### What should be done in the future

Check the next integrated replay with the remaining fixture and keyword fixes. Repeat the focused character checks when the VM changes its host engine.

### Code review instructions

Review `scripts/12-io.mjs` against the fixture setup in `scripts/40-ansi-standard.mjs`. Read the three tests at the end of `test/format.test.ts`, then the corresponding character table, graph budget and structure keyword emission. Compare the direct SBCL results in `sources/10-fields.txt` with each conflicting archive expectation.

### Technical details

The focused run uses `gate/52-loop.ts` and `scripts/10-loop.mjs`. The raw job outputs and Gate summaries are in `sources/10-{graphic,print,fields}.txt` and `sources/10-gate-{graphic,print,fields}.txt`. The cumulative summaries and final manifests belong to the coordinator.

### Replay result

**Commit** `e1e953c` records the character and printer implementation, tests and I/O fixtures.

The coordinator's `cl/ansi-io-loop` job `d4b32f-j2` had 360 selected cases. All 343 paired comparisons matched, plus 13 additional original expectations. Four archive-only cases differed exactly as described above. PRINT-LENGTH.11, PRINT.SYMBOL.PREFIX.6B and SET-SYNTAX-FROM-CHAR.SHARP.2 now match.

## Step 6 — Rediscover a cycle exposed by a nested write

### Prompt Context

**User prompt** See Step 1.

**Assistant interpretation** Check whether the new finite traversal still protects the reentrant printer path when a callback changes the print controls.

**Inferred user intent** Compiled iteration and I/O should compose even when the reader is given shared, partially displayed or circular data.

**Commit** `6200587` fixes rediscovery and saves the focused before and after observations.

### What I did

I constructed a cyclic tail starting at the third element of a list. An outer PPRINT-LOGICAL-BLOCK scans with a length limit of one, then WRITE prints the popped object using a limit of four on the same stream. The printer now keeps the allowance used in a discovery pass. A change in limits triggers traversal under the new settings. A separate print starting at an abbreviated tail can also extend the old scan.

### Why

The old visited set answered whether the cons identity had occurred anywhere. A nested write needs to know whether discovery covered the edges that are about to be printed. Omitting a circularity marker could lead to unbounded output if the inner limit were NIL.

### What worked

`npm run -s gate -- test --here --base 6ee5053 --no-supersede --suites cl/loop` through tmux and `gate/52-loop.ts` passed on tree `a8963b5279c1a936`, job `38b70c-j2`. All 30 tests and all 90 independent comparisons passed. The temporary link was removed.

### What didn't work

The same command on tree `e577de0ae0e94791`, job `efbb5c-j2`, returned `ERR_ASSERTION` with actual `"(1 2 3 3 ...)"` and expected `"(1 2 . #1=(3 . #1#))"`. The finite inner limit made this a bounded regression. Diagnostic trailing spaces have been removed in the stored raw log.

### What I learned

Discovery state has two distinct lifetimes. A definition number belongs to the destination graph. Reachability under a particular print length belongs to one pass.

### What was tricky to build

Existing #n= definitions still matter when the pass changes. The new pass keeps the original number map and shared-object set while replacing its context-dependent visited state.

### What warrants a second pair of eyes

Review list tails shared across different dynamic print contexts. Arbitrary mutation of reachable Lisp objects during custom output can invalidate a passive traversal. This change covers print-length adjustments on a stable object graph.

### What should be done in the future

Run the integrated host checkpoints in the coordinator's combined worktree.

### Code review instructions

Compare `sources/10-nested-before.txt` and `sources/10-nested.txt`. Trace the nested WRITE example in `apps/common-lisp/test/format.test.ts` through `Output.graph` and `Printer.labels`.

### Technical details

When the caller disables circle printing the discovery pass still follows the entire graph to guard against cycles. A finite budget applies only to circle-aware list traversal. The same emission logic handles ordinary and pretty printing.
