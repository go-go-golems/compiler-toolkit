---
Title: Kernel diary
Ticket: CTK-CL-RET2
Status: active
Topics:
    - frontend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/common-lisp/src/world/kernel.ts
      Note: Eligibility, interval guard and scalar lowering
    - Path: repo://apps/common-lisp/test/kernel.test.ts
      Note: Arithmetic bounds and plan comparisons
    - Path: repo://ttmp/2026/12/14/CTK-CL-RET2--review-lisp-optimization-and-toolkit-reuse/sources/kernel-plans.txt
      Note: Gate diagnostics under both check modes
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-15T00:03:24.753526166-05:00
WhatFor: ""
WhenToUse: ""
---

# Kernel diary

## Step 1: Separate arithmetic eligibility from runtime dispatch

I read the reviewed RET2 design and followed the existing source resolver, primitive argument handling, closed Mid lowering and optimization tests. This subtask ends when the kernel has been lowered and verified. The session owner handles runtime identity guards, linking and retirement.

### Prompt Context

**User prompt (verbatim):**

> ok, create an umbrella docmgr ticket that keeps track of the overall roadmap (and allows us to adjust it down the line), and then create the tickets you have here (or at least enough to be reasonably certain they are the right ones), and Create  a detailed analysis / design / implementation guide that is for a new intern, explaining all the parts of the system needed to understand what it is, with prose paragraphs and bullet point sand pseudocode and diagrams and api references and file references. It should be very clear and technical. Store in the ticket and the nupload to remarkable.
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

**Assistant interpretation:** Use Common Lisp arithmetic to evaluate the existing Mid compiler interface and preserve language semantics with an explicit eligibility proof.

**Inferred user intent:** Reuse compiler components without forcing general Lisp control and heap operations through an unguarded integer backend.

### What I did

- Read `CTK-CL-RET2/design-doc/01-evaluating-compiler-reuse-after-specialization.md`.
- Inspected `apps/common-lisp/src/world/{core,resolve,analyze,primitives}.ts`, `apps/common-lisp/src/index.ts` and `packages/mid/src/program.ts`. Consulted `apps/typed/src/passes/analyses.ts` for an existing range analysis.
- Agreed on `kernel(world, core)` returning a descriptor with function index, arity, symbol dependencies, magnitude bound and indexed arithmetic, then `lowerKernel(k)` returning a raw Mid program.

### Why

The existing typed-language range analysis clamps host numbers to i32 and propagates intervals across mutable local assignments. This proof needs exact bigint products before narrowing and rejection when any intermediate exceeds a signed 63-bit domain. A direct straight-line analysis is sufficient. Reuse Mid for register-independent operations and the existing pass interface for optimization.

### What worked

`apps/common-lisp/src/index.ts` already constructs i64 functions, applies `tk.std.verifySSA` and `verifyMid` and exports `run`. `packages/mid/test/opt.test.ts` exercises observer callbacks and plan execution.

### What didn't work

`rg -n 'interval\(|class Interval|range\(' packages/toolkit/src/stdlib -g '*.ts'` reported `rg: packages/toolkit/src/stdlib: IO error for operation on packages/toolkit/src/stdlib: No such file or directory (os error 2)`. Repeated the search over `packages/toolkit/src` and inspected the typed compiler's local implementation.

### What I learned

The source compiler has already resolved initializer scopes. Parallel LET references incoming lexical IDs, whereas LET* can reference a previously initialized ID from the same list. Reusing those IDs avoids spelling-based shadowing and avoids a second name resolver.

### What was tricky to build

A unary sum or product can lower to its sole argument, but the primitive still belongs in the dependency list. Replacing CL:+ changes what a call to `(+ x)` means.

### What warrants a second pair of eyes

Check that the host uses inclusive bounds and verifies every dependency before taking the specialized path. This compiler receives the world that owns the input's words.

### What should be done in the future

Measure the difference between a proof based on independent operand ranges and the actual output of a cancellation. Inspect the standard optimizer on duplicated products.

### Code review instructions

Compare the interval recurrence in the reviewed design with `apps/common-lisp/src/world/kernel.ts` and its test fixtures. Track each LET declaration through its slot.

### Technical details

The fixnum range is [−2^62, 2^62−1]. The largest admissible uniform input magnitude cannot exceed the positive maximum. The representation stores raw bigint constants and operand indices. The source reader can release its occurrence once any other compiler stages have transferred ownership.

## Step 2: Prove a uniform input bound and inspect Mid transformations

The kernel recognizer now consumes one verified top-level definition. For each eligible literal, lexical read, LET, LET* or arithmetic call it records slot references and primitive dependencies. Evaluation order follows the resolved tree. The proof and Mid lowering each walk the linear list of operations, avoiding repeated expansion of initializer trees.

### Prompt Context

**User prompt (verbatim):** See Step 1.

**Assistant interpretation:** Measure the usefulness of existing Mid optimizations and expose the cost of conservative local proofs.

**Inferred user intent:** Use Common Lisp as a real second client of the exact signed scalar interface.

### What I did

- Added `kernel` and `lowerKernel` in `apps/common-lisp/src/world/kernel.ts`. Eligible arithmetic includes variadic +, − and *, zero-argument sum and product, unary negation, 1+ and 1−.
- Added `apps/common-lisp/test/kernel.test.ts` with signed endpoint, noninteger, dependency, wrong arity, effect, shadowing, capture, variadic partial result and program-size checks. Used the live reader and resolver. Executed the lowered scalar exports via WebAssembly.
- Ran `npm run -s gate -- test --here --base 6c90fb0 --no-supersede --suites test/apps/common-lisp,typecheck/apps/common-lisp` in tmux sessions `clret2-kernel-1` and `clret2-kernel-2`. Recorded both verdicts in `sources/kernel-test-1.txt` and `sources/kernel-test-2.txt`.

### Why

Using each parameter's full machine range would permit intermediate overflow. A guard based solely on the final range would miss multiplication followed by zero, or an overflowing unused initializer. The chosen proof checks every operation using exact arithmetic, including each binary substep of a variadic call. The search accepts zero when that is the sole safe input magnitude.

### What worked

The second narrowed local x64 test r1 passed on tree `396ff33aca36be76` in 17 seconds. All 33 items ran. Common Lisp checks-off and checks-on passed 228 tests each, and typecheck passed. The shared checkout advanced during the run. The seven new tests took 598.996422 ms and 763.104675 ms in job `4a0424-j2`. The diagnostic excerpt is in `sources/kernel-plans.txt`. Those durations cover test execution and do not establish program speed.

| Source function body | Baseline operations including return | Standard operations including return | Changed slot |
|---|---:|---:|---|
| `(* x x)` | 2 | 2 | none |
| `(+ (* x x) (* x x))` | 4 | 3 | `function/initial-gvn` |
| `(let ((u (* x x))) (+ u u))` | 3 | 3 | none |

Both plans returned 49 for the square of 7 and 98 for the doubled square. A chain of 62 explicit LET* doublings produced 62 arithmetic operations. Expansion by substitution would instead mention the input 2^62 times. At that depth only the uniform magnitude zero is proven admissible.

### What didn't work

The first local test r1 on tree `a3804362cbdc3510` failed after 12 seconds. Both modes passed all kernel cases but the native session integration reported `<string>:0: Cannot convert 19 to a BigInt`. At that point the native runner still returned numbers. Job `cf0b89-j3` reported:

```text
test/numeric.test.ts(15,7): error TS2322: Type '(program: MidProgram, arity: number) => { invoke: (args: bigint[]) => number; close: () => void; }' is not assignable to type 'NumericLink'.
test/numeric.test.ts(19,44): error TS2345: Argument of type 'bigint[]' is not assignable to parameter of type 'number[]'.
```

The second run included the shared native runner's exact scalar conversion. No application-specific workaround was needed.

### What I learned

The proof for `(- x x)` accepts magnitudes through 2^61−1, even though its result is exactly zero for every integer. Independent interval subtraction forgets that both operands refer to the same variable. The upper bound is conservative. The comparison of the repeated product and the shared product shows that a source-level binding already gives Mid an explicit shared value.

### What was tricky to build

The result of a nullary sum or product is constant, but replacing the original procedure in a session must still disable the specialization. A dependency set keeps the original symbol even when the operation itself lowers to a constant or an input identity. A direct call to an unrelated package's symbol with the same name is ineligible.

### What warrants a second pair of eyes

The kernel expects verified Core and live source words. Review `numeric.ts` for runtime guards and closing the executable. The analysis does not account for inter-argument correlations. Its admission criterion is sufficient for correctness and conservative for performance.

### What should be done in the future

Use representative workloads to measure how often the lost correlation causes a decline before adding a more complex proof. No timing or pass-skipping recommendation follows from this experiment.

### Code review instructions

Start at `kernel` in `world/kernel.ts`, follow the 62-step test and inspect `lowerKernel`. Reproduce the observations with the scoped Gate command. The coordinator owns the final cross-host checkpoint.

### Technical details

`magnitude` searches with an inclusive proven lower bound and exclusive failing upper bound. The sentinels −1 and 2^62 stand for absence of any success and the first magnitude exceeding the positive representation. Intervals use bigint endpoint addition, subtraction and the minimum and maximum of all four products. Each operation can reference only earlier slots. The proof therefore uses space linear in the number of parameters and operations, independent of textual expansion.
