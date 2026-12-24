---
Title: Diary
Ticket: CTK-CIRCUIT-001
Status: active
Topics:
    - frontend
    - tooling
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/circuit/test/circuits.ts
      Note: The circuits and their knobs
    - Path: repo://apps/circuit/test/random.ts
      Note: Circuits from a number
ExternalSources: []
Summary: From a compiler inside a book project to apps/circuit, its tests and what failed on the way.
LastUpdated: 2026-12-23T23:03:06.139044235Z
WhatFor: Reviewing the change and resuming the work
WhenToUse: Before continuing CTK-CIRCUIT-001
---

# Diary

Step 1 was written down after the work, from notes. Where a failure is described without its output, the output was not kept.

## Step 1: A compiler for the figures of a book

The figures of an interactive textbook about analog music circuits simulate circuits while the reader turns their knobs. The simulator was plain JavaScript. A map with one solution per pixel, or a pedal that plays while its knobs move, was too slow for it.

### Prompt Context

**User prompt (verbatim, the part about this repository)**

> use github.com/go-go-golems/compiler-toolkit to actually compile the maths to SIMD / WASM / webgpu / GLSL / audio worklet if appropriate.

**Assistant interpretation:** An application on the toolkit that takes the book's netlists and small audio kernels, with one IR and one lowering per kind of target.

**Inferred user intent:** See whether the toolkit's way of working fits numerical code for sound and shaders.

### What did not work at first

32-bit lanes were off by 3 % on a tone control with three knobs. The knobs go down to 1 Ω beside 1 MΩ. Resistor currents as unknowns of their own brought that to 5 parts in a million.

## Step 2: apps/circuit

### Prompt Context

**User prompt (verbatim)**

> and open a PR to ctk

**Assistant interpretation:** A workspace that follows this repository's rules, on a branch, with tests that need nothing from outside, a gate suite and documentation.

**Inferred user intent:** Be able to review it and merge it.

**Commits:** 16a9eac, 4cca965, 449a211

### What I did

- Until now the tests replayed the figures of the book, which is not part of this repository. They compare with [a reference simulator](../../../../../../apps/circuit/test/reference.ts) of 400 lines now, on fifteen circuits with named knobs. The reference was checked once against the book's simulator on the first fourteen: the same within 10⁻⁹ of the peak, except on a bridge rectifier whose output floated (10⁻⁵). A voltage doubler took its place.
- The stage graph got labels and help, and `compile.test.ts` checks that reading them compiles nothing.
- Gate suite, rows in the guides, planner fixtures (`npm run plans:update -w tools/gate`: only additions).

### What failed

- `npm install` removed the `libc` fields of other packages from `package-lock.json`. The two entries of the new workspace were added by hand, and `npm ci` accepts them.
- Of 27 places broken on purpose, 6 went unnoticed: a coefficient of `exp`, values left in the loop without need, the sign of a current source, the direction and the type of a diode in the key that circuits share a kernel by, and which sub-step oversampling keeps. Each has a test now. Two more places were added to the list. [The output](../sources/01-break-on-purpose.txt) is from the final code.
- The new test for the last digits failed on `sin`: `sin -689.63: 2.3314683517128287e-14`. Part of that is the angle, which has lost digits by then. The rest was a series that ended one term early. With the term, the error is below 2·10⁻¹⁶ for each unit of the angle.
- `npm run -s fuzz -w apps/circuit -- 2000 1` said:

  ```
  seed 826: off by 5.1e+2
  seed 1989: off by 9.3e-1
  2000 circuits from 1: 1969 the same (within 3.2e-4 of the peak, 1.9 tries per step), 2 differ, 29 the reference cannot settle, 0 refused
  ```

  In 826 two op amps without rails feed back on themselves, and at sample 14 the voltages pass 10¹⁰ V. In 1989 an op amp crosses from one rail to the other, and one step ends after 80 tries on both sides without two that agree. Both are circuits without an answer to compare. The reference counts such steps now.

### What a reviewer should look at

- The order of elimination and the pivot test in `netlist.ts`. They are heuristics with evidence, as the design says.
- `lower.ts`, where a lane that is done holds its guess.
- The tolerance of the circuit tests, 10⁻⁶ of the peak for nonlinear circuits. Both Newton loops stop at a step of 10⁻⁶ or 10⁻⁷ V.

### Not run

- The gate on uu and bling: they cannot be reached from where this was done. Locally, the gate's plan ran in part (see the pull request).
- The shaders on a graphics processor. They ran on Chrome's software adapters.

## Step 3: What the review found, and a simpler rule for diodes

### Prompt Context

**User prompt (verbatim)**

> and open a PR to ctk

**Assistant interpretation:** The same request. The automated review of 43322a8 left five comments, and each of them turned out to be right.

**Inferred user intent:** A branch that can be merged.

**Commits:** e3c35e2, 085803d

### What I did

- Every comment got a kernel that shows the difference before anything was changed, and that kernel is a test now (`CORNERS` in `test/kernels.ts`). In four of the five cases the compiler had accepted JavaScript and given it another meaning.
  - A helper that writes state wrote it even when a condition kept it from being called. `return` and `if` were followed inside a function, but not across a call, and the arms of `?:`, `&&` and `||` had no condition at all.
  - `1 % 0.1` was 0. The quotient rounds up to 10, and the product is rounded again. It is computed from an exact product now, with a correction when the quotient was rounded up.
  - `(-2) ** -1` was 10³⁰⁰. Whole powers go by multiplying, a half goes by a square root, and a negative number to any other power is `NaN`, as in JavaScript.
  - Two circuits with other fixed sample rates had the same key.
  - A second name for an array was a copy of it. It is refused now, with a message that says what to write instead.
- While writing about these diodes for the book I found that the rule for their steps can be shorter. It was SPICE's: is the new voltage above a knee, and is the step large? Now it is: when the touching line leads upward, take its current and go to where the diode carries that current. The curve lies above its touching line, so this never passes the answer. For the clipper of the README a try is 54 operations instead of 89.

### What failed

- With the shorter rule in the compiler and the old one in the reference, seeds 1113 and 6637 differed. Both have op amps with positive feedback that change between their rails until the 80 tries are used up, and the two rules stop in different places. Both sides use the same rule now, and the counter of steps without an answer sees these circuits.

### What it costs

- On 2,145 random circuits with diodes (seeds 1 to 1500 and 5001 to 6500) the shorter rule needs 4 % more tries, and 27 of them have a step without an answer instead of 26.
- [The timings](../sources/04-bench.txt) are from the final code. The guitar pedal takes 8.9 ms per second of sound in scalar WebAssembly.

### What a reviewer should look at

- `rem()` and `pow()` in `front.ts`. The first is right while the quotient is below 2⁵³, and the README says so.
- `reached()` and `under()` in `front.ts`, which carry a condition into a call.

## Step 4: Verify the five PR threads against the updated head

The review concerned 43322a8. At 16f13ce, e3c35e2 had already fixed the five examples. I checked the remaining cases where the same shortcuts could give the wrong answer.

### Prompt Context

**User prompt (verbatim)**

> Address the code review issues in : https://github.com/go-go-golems/compiler-toolkit/pull/136

**Assistant interpretation** Check all unresolved findings and push any remaining fixes on the PR branch.

**Inferred user intent** Keep the supported kernel subset faithful to its JavaScript and reuse a compiled matrix only when its inputs match.

**Commit (code)** 2025732

### What I did

- Verified call guards and negative powers against the existing JavaScript comparisons. Kept the existing single-name array rule. A helper returning a global list now fails even when no assignment directly names that list. A local list shadowing a global remains valid.
- Required a power of two to round-trip before skipping the compensated product. Selected the dividend for a zero quotient even when splitting the divisor overflows.
- Shared the effective AC source choice between structure and planeKernel. Added four cases and extended the dynamic remainder check.

### Why

A global array described as constant by the direct-write scan can still be mutated by an alias. A rounded logarithm cannot prove a multiplication exact. An omitted source index can still select different voltage sources.

### What worked

From apps/circuit, node --conditions=ctk-source test/kernels.test.ts passed 33 and node --conditions=ctk-source test/compile.test.ts passed 10. The fixture generator produced no diff. The focused request below passed all 17 items. Both uu and bling ran 65 tests with checks off and on. Typechecking passed on uu. The scheduler omitted test/tools/gate for this change. The README and ticket edits came after submission.

```sh
npm run -s gate -- test --base 16f13ce --suites test/apps/circuit,typecheck/apps/circuit,test/tools/gate --detach
npm run -s gate -- wait r12109
```

### What didn't work

The initial GitHub thread and comment calls used repository_full_name and returned "repo_full_name [required]: Missing required property". Retried with repo_full_name. In the sandbox, `cd apps/circuit && node --conditions=ctk-source --test --test-name-pattern 'as in JavaScript|% |refused' test/kernels.test.ts` reported "test failed" without cases. With normal worker pipes the new constant test reported "Error: Unexpected token" at line 1, column 46. Fixed the escaped interpolation in its kernel source. Automatic approval for a combined repeat and plan timed out. Running the two files directly and requesting the plan separately worked.

### What I learned

A two-source network with the first source disabled by ac=0 changed the first node response from 1 to 0 with an identical key. The same probe found a helper alias returning 0 instead of 7.

### What was tricky to build

For c = 2⁻²⁰ × (1 + Number.EPSILON), Math.log2(c) rounds to -20. The generated remainder of 3*c by c was zero while JavaScript returned 2.117582368135751e-22. A separate probe found 1 % Number.MAX_VALUE producing NaN instead of 1.

### What warrants a second pair of eyes

The explicit AC source must override the per-part ac flags. Keep caches separate by analysis kind. The remainder comparison still disregards signed zero.

### What should be done in the future

The full PR checkpoint and physical GPU checks remain separate from this focused review run.

### Code review instructions

Read Body.stmt and Body.rem in apps/circuit/src/front.ts, then sourceOf in net.ts and its caller in netlist.ts. Compare the helper cases in test/kernels.ts with the exact numeric assertions in test/kernels.test.ts and the two-source example in test/compile.test.ts.

### Technical details

The planner preview used npm run -s gate -- plan checkpoint --base 1c3b9de. For the review update the test request used the actual pre-fix branch head 16f13ce to isolate the edited circuit workspace.
