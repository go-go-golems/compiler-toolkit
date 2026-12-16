---
Title: Complex arithmetic and elementary functions diary
Ticket: CTK-CL-014
Status: active
Topics:
    - frontend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "I measured host functions and SBCL behavior before implementing the complex kernels."
LastUpdated: 2026-12-15T11:32:32.455791365-05:00
WhatFor: "Record algorithm choices, Gate measurements and known limits."
WhenToUse: "Read alongside the arithmetic implementation."
---

# Complex arithmetic and elementary functions diary

## Step 1 — Probe branch behavior and numeric helpers

I measured host functions and SBCL behavior before implementing the complex kernels. The implementation is based on the revised design at c619523.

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

**Assistant interpretation** Build exact and finite complex arithmetic and the complete elementary function list, with executable edge cases.

**Inferred user intent** Preserve Common Lisp types, branch choices and signed zeros in a reusable computation layer independent of tagged words.

### What I did

- Read the guide at `c619523`. Confirmed the pure `real.ts` signatures with its owner and the encoding boundary with the coordinator.
- Ran `docmgr doc add --ticket CTK-CL-014 --doc-type log --title 'Complex arithmetic and elementary functions diary'`. Reviewed the Scheme application's complex library and the existing real projection in Lisp.
- Checked [principal values](https://www.lispworks.com/documentation/HyperSpec/Body/12_aed.htm), [trigonometric](https://www.lispworks.com/documentation/HyperSpec/Body/f_asin_.htm) and [hyperbolic](https://www.lispworks.com/documentation/HyperSpec/Body/f_sinh_.htm) cuts, [phase](https://www.lispworks.com/documentation/HyperSpec/Body/f_phase.htm), [signum](https://www.lispworks.com/documentation/HyperSpec/Body/f_signum.htm), [logarithm](https://www.lispworks.com/documentation/HyperSpec/Body/f_log.htm) and [powers](https://www.lispworks.com/documentation/HyperSpec/Body/f_exp_e.htm).
- Added `gate/82-complex.ts` and `scripts/20-probe.mjs`, initially loaded by `scripts/20-complex.mjs`. Used `npm run -s gate -- link ttmp/2026/12/15/CTK-CL-014--common-lisp-numeric-tower-and-arithmetic/gate/82-complex.ts` and two tmux requests for `npm run -s gate -- test --here --base 9619b91 --no-supersede --suites cl/complex`. Ran `npm run -s gate -- unlink 82-complex.local.ts`. The two verdicts and job logs are preserved in `sources/complex-*`.

### Why

The existing Scheme library emits Lisp-family code, with an unscaled magnitude expression. Common Lisp requires exact ratios and propagation of format through complex results. A host approximation at each intermediate would change the results in the guide.

### What worked

Job `960c5c-j2` confirmed all host Math methods listed in the script, including signed-zero behavior of ATAN2 and ASINH and tiny arguments to LOG1P and EXPM1. The SBCL comparison records the signs of both axes and the types returned by EXPT, LOG, ABS and SIGNUM in `sources/complex-probe.txt`.

### What didn't work

The first local request `npm run -s gate -- test --here --base 9619b91 --no-supersede --suites cl/complex` failed in the probe at `assert.equal(Math.hypot(3e200,4e200),5e200)`.

```text
AssertionError [ERR_ASSERTION]: Expected values to be strictly equal:
+ actual - expected

+ 4.9999999999999995e+200
- 5e+200
```

The host's rounded inputs, normalized square root and final rescaling need not equal a separately rounded decimal. The corrected probe bounds the error by one relative binary64 epsilon. Full diagnostic in `sources/complex-probe-error.txt`. While coordinating the parallel change, `ls apps/common-lisp/src/world/real.ts` returned `ls: cannot access 'apps/common-lisp/src/world/real.ts': No such file or directory` before the other author created that file.

### What I learned

The reference implementation has edge differences. In particular ACOSH of #C(-2d0 -0d0) returned a negative real component. The principal value specification requires the nonnegative half-plane. Keep the reference observation and use independent branch identities.

### What was tricky to build

Default real-axis choices and explicitly signed complex zeros need distinct treatment. The branch of ASIN for a real greater than one is continuous from below, whereas an explicitly positive imaginary zero selects the upper limiting value.

### What warrants a second pair of eyes

Review the explicit two-sided complex cuts and compare exact rational powers with the guide's type rules. Ensure the reference test distinguishes sign and real/complex shape independently of floating precision.

### What should be done in the future

Implement the kernels and tests, then compare genuine computations through the named ticket suite. The coordinator owns the application and target checkpoints.

### Code review instructions

Compare `scripts/20-probe.mjs` with `sources/complex-probe.txt`. The SBCL invocation receives a fixed script on stdin under Gate.

### Technical details

The probes record JS signed zeros and representative host results. The next step can reuse real.ts for reduced fraction operations and final conversion. No performance measurements have been made.

## Step 2 — Implement exact rectangular arithmetic and validate principal values

The kernels now handle both exact and approximate complex operations. The first tests exposed a loss of a positive subnormal component in ACOSH. After correction, all six focused test groups passed. I also measured both float formats against SBCL across a fixed grid. The comparison separates real and imaginary fields so a large component cannot hide a wrong sign on the smaller one.

### Prompt Context

**User prompt (verbatim)** See Step 1.

**Assistant interpretation** Produce a serious implementation against the agreed pure module boundary and quantify where a host approximation and the reference differ.

**Inferred user intent** Keep the numeric layer composable, preserve exact results and make edge behavior auditable.

**Commit (probe)** `99e78a7` — test(CTK-CL-014): probe elementary kernels and SBCL signed branch behavior

### What I did

- Added `apps/common-lisp/src/world/complex.ts`. `complexBinary` delegates the real operations to `real.ts`. It accumulates exact products and divides before rounding one component. `elementary` implements all 21 names in the guide plus the optional second arguments of LOG and ATAN.
- Used the shared `negative` and `zero` helpers after coordinating with the real kernel author. Added integer powering, scaled square root and log magnitude, tangent normalization, inverse functions based on distances to ±1 and explicit real-axis branch defaults.
- Wrote `apps/common-lisp/test/complex.test.ts`, requested `npm run -s gate -- test --here --base 9619b91 --no-supersede --suites cl/complex` under tmux and preserved the first failure.
- Added the SBCL comparison in `scripts/20-complex.mjs` and repeated the focused request after correcting the formula. Linked and removed `82-complex.local.ts` as in Step 1.

### Why

A real plus a complex number can preserve the other imaginary component's signed zero directly. A full complex quotient needs exact intermediate products for all scalar pairs, otherwise an overflowing squared norm can turn equal finite operands into a nonfinite result. A separate scaled hypotenuse is appropriate when an approximation is intrinsic.

### What worked

Job `b2214c-j2` passed all six focused tests. The first grid sampled real parts ±1/8, ±3/4, ±1, ±2 and imaginary parts ±1/8, ±3/4, ±2. This includes both sides of the unit radius, both signs, and the two vertical lines through the inverse branch points. Across two formats, 48 pairs and 23 calls per pair, 2,208 packets matched shape and precision with no sign disagreements. The measured maximum spacing differences for the grid are in `sources/complex-grid.txt`. This run records ULP distances. It checks shape and format explicitly.

### What didn't work

`git diff --cached --check` reported `scripts/20-probe.mjs:24: new blank line at EOF.` and `sources/complex-probe.txt:131: new blank line at EOF.` I removed the empty last lines before the probe commit.

The first `npm run -s gate -- test --here --base 9619b91 --no-supersede --suites cl/complex` with the unit tests failed on `7d209f-j2`.

```text
AssertionError [ERR_ASSERTION]: The expression evaluated to a falsy value:

  assert.ok(u > 0 && v > 0)
```

See `sources/complex-core.txt` for the complete diagnostic. For x and y both equal to the smallest double, the division of y by a distance near two rounded to zero. I factored the smaller denominator out of the square root before dividing. The round trip through an underflowed half-value disappeared.

### What I learned

The largest grid discrepancies were 41 single spacings and 18 double spacings for the real component of a logarithm with a complex base. Other large differences include 21 single spacings on a small imaginary component of EXPT. These are differences from SBCL. The next step checks the mathematical values independently.

### What was tricky to build

Squared norms, terms proportional to the square of a small imaginary component and exponentiation of near-unit magnitudes require different normalization strategies. Recovering ASIN and ACOS as complementary angles by subtraction loses precision near zero. Using ATAN2 with separately calculated opposite and adjacent sides avoids the subtraction.

### What warrants a second pair of eyes

Check defaults for rational imaginary axes and behavior of tiny transcendental results. The grid intentionally excludes poles and signed axes. Unit tests cover those independently.

### What should be done in the future

Independently check cancellation cases, set explicit precision regression criteria from the evidence, and qualify the integrated registration through the coordinator's application suite.

### Code review instructions

Read the exact product formula, `ellipse` and `integerPower`, then the six named tests and the two records `sources/complex-core.txt` and `sources/complex-grid.txt`.

### Technical details

The SBCL script emits the sign, significand and exponent of each real component. The JS driver reconstructs each exact finite floating field and computes the spacing count between same-sign IEEE encodings. Source files are under the owning ticket. No shared graph or toolkit change was needed.

## Step 3 — Bound the cancellation errors and extend finite-range coverage

Two large differences from SBCL required an independent numerical check. I evaluated the elementary series in exact rational arithmetic to enclose each disputed result and converted both endpoints at each precision. The intervals agree on the correctly rounded components. Both single-precision components from this implementation match. The double-precision cancellation errors remain measurable.

### Prompt Context

**User prompt (verbatim)** See Step 1.

**Assistant interpretation** Use evidence from the first oracle comparison to investigate difficult inputs and avoid extrapolating a precision claim across the entire domain.

**Inferred user intent** Keep an independently reproducible precision analysis and document limitations, including negative results.

**Commit (code)** `9243096` — feat(common-lisp): implement exact complex arithmetic and principal elementary functions

### What I did

- Added `scripts/20-bounds.lisp`. The logarithm of `1+3i/4` has components `atanh(9/41)` and `atan(3/4)`. The logarithm of `2+i/2` has components `atanh(13/21)` and `atan(1/4)`. Use their exact series bounds for the disputed LOG quotient and an EXPT whose small imaginary part subtracts two similar terms.
- Linked `82-complex.ts`, ran `npm run -s gate -- test --here --base 9619b91 --no-supersede --suites cl/complex` in tmux twice and removed `82-complex.local.ts`. Saved the initial bound observations from `859429-j2` and the revised edge suite at `478bbb-j2`.
- Used the first measured discrepancies as local regression limits for this fixed x64 matrix. Required zero sign discrepancies. Compared both single-precision controls with the bounded result and the two double-precision controls against their own baseline errors.
- Extended tests for rational imaginary axis cuts, exact powers of i with large exponents, tiny real arguments, components near the unit circle and near-overflow complex exponentials. Reviewed the [ATAN cuts](https://www.lispworks.com/documentation/HyperSpec/Body/f_asin_.htm) separately from the two-sided signed float tests.

### Why

A small imaginary component can lose many relative digits even when its absolute error is close to a single spacing of the larger component. Treating both SBCL and the toolkit as unverified approximations identifies these cases without adopting a broad tolerance.

### What worked

Both jobs passed. All 2,208 fixed-grid packets retained their shape, precision and signs. A factorization of the exponential into half factors and trigonometric terms allows finite components even when the magnitude alone overflows. The LOG residual now uses exact squared fractions before forming the small difference from one.

### What didn't work

No failed Gate requests in this step. The two double controls do **not** round correctly.

| Component | Precision | CTK distance in spacings | SBCL distance in spacings |
|---|---|---:|---:|
| real LOG(1−3i/4, 2+i/2) | single | 0 | 41 |
| real LOG(1−3i/4, 2+i/2) | double | 16 | 34 |
| imaginary (1+3i/4)^(−1/4+3i/4) | single | 0 | 21 |
| imaginary (1+3i/4)^(−1/4+3i/4) | double | 34 | 34 |

### What I learned

Agreement between the two implementations on the last row hid an error of 34 local spacings. The bounded rational series was essential to finding it.

### What was tricky to build

For ATAN and SIN the next omitted term bounds the alternating error. For the positive ATANH series the remainder is bounded by that term divided by `1−x²`. For negative exponentials on the interval used here, an alternating series again suffices. Computation stops with twice the binary64 precision for the first neglected term. Rounding the rational lower and upper bounds to the same float checks sufficiency independently.

### What warrants a second pair of eyes

The double precision controls bound regression on this matrix only. Binary64 host kernels expose no discarded-bit flag. The implementation recognizes certain tiny transcendental results at real arguments, but complete classification of underflow on complex transcendental components would need more information.

### What should be done in the future

Recheck the extreme rational arguments which produce representable inverse functions. Preserve the two independent controls if a future change introduces higher precision kernels.

### Code review instructions

Read `scripts/20-bounds.lisp` and the `RATIONAL-BOUNDS` entries in `sources/complex-edges.txt`. Compare the tested outputs and sign checks in `test/complex.test.ts` against `world/complex.ts`.

### Technical details

`sources/complex-proof.txt` records the first bounded comparisons. `sources/complex-edges.txt` adds the regression checks for the same control values. The first grid covers 48 complex argument pairs in each format, with 23 evaluated rows per pair including repeated real CIS calls.

## Step 4 — Preserve rational distances across inverse function boundaries

A rational may lie on one side of a branch point even if it rounds to the branch point itself. A second problem occurs when a large exact argument exceeds binary64 range although its logarithm is small. I extended the existing scale and angle calculations to cover both conditions. The final focused x64 request and app type check passed.

### Prompt Context

**User prompt (verbatim)** See Step 1.

**Assistant interpretation** Check exact arguments at the boundaries of the approximation domain and preserve finite representable inverse function results.

**Inferred user intent** Avoid unnecessary failures and wrong result types caused by host precision limits.

**Commit (code)** `f694274` — test(common-lisp): bound cancellation errors and extend complex range and cut handling

### What I did

- Evaluated signed distances to ±1 with the original numerator and denominator before choosing the result domain. Used the half-angle identities for ASIN, ACOS and ACOSH when the rounded endpoint alone would be ambiguous.
- Computed the ATANH quotient in exact arithmetic for the same near-pole cases. Reused scaled polar inputs for arguments beyond finite binary64 whose logarithms and inverse angles remain representable.
- Added a seventh focused test group with inputs `1±2^-61`, their negatives and the first power of two exceeding binary64. For these near-point arguments the leading angular displacement is `2^-30`. Corrections proportional to the original displacement are below the single-precision rounding scale.
- Ran `npm run -s gate -- link ttmp/2026/12/15/CTK-CL-014--common-lisp-numeric-tower-and-arithmetic/gate/82-complex.ts`, then `npm run -s gate -- test --here --base 9619b91 --no-supersede --suites cl/complex,typecheck/apps/common-lisp` in tmux and `npm run -s gate -- unlink 82-complex.local.ts`. Ran `docmgr doctor --ticket CTK-CL-014 --stale-after 30` and checked scoped diffs.

### Why

ATANH has a genuine pole at one. The two rational neighbors in the test have finite answers of different shapes. The host's rounded number cannot distinguish them. The distance to the endpoint is observable even though the rounded argument is identical.

### What worked

Gate tree `1414dc0ef3fcd8bf` passed both focused items. Job `5022ce-j3` passed seven test groups and all 2,208 SBCL packets with explicit regression bounds and the exact rational controls. The doctor reported all checks passed.

### What didn't work

No failed requests in this step. A source lookup for the pending integration layer, `rg -n 'elementary|complexBinary' apps/common-lisp/src/world/arithmetic.ts`, found `rg: apps/common-lisp/src/world/arithmetic.ts: IO error for operation on apps/common-lisp/src/world/arithmetic.ts: No such file or directory (os error 2)`. The coordinator owns that layer. These measurements test the pure boundary independently.

### What I learned

Preserving the original components until elementary dispatch is necessary even when the selected result format is only single precision. The input precision can decide both the number of result components and the size of the smaller one.

### What was tricky to build

The scale factor belongs in the logarithmic distance but cancels in the polar angle. ATAN and ASINH use different sides of the imaginary axis for exact zero real parts. A signed floating zero selects the explicit limiting side.

### What warrants a second pair of eyes

The finite host math library supplies approximate transcendental functions. This implementation does not promise correctly rounded transcendentals, complete inexact underflow detection for complex components or arbitrary-precision argument reduction for trigonometric inputs beyond binary64.

### What should be done in the future

The coordinator will run the installed arithmetic through the application suite, reviewed ANSI cohort and checkpoint. Preserve the exact series controls if later work changes the kernels.

### Code review instructions

Review `world/complex.ts` at `polarInputs`, `ellipse` and the rational near-point branch. Compare the last group in `test/complex.test.ts` with `sources/complex-inverse.txt` and `sources/complex-gate-inverse.txt`.

### Technical details

The two real ATANH fixtures use `(2^61 ± 1)/2^61` and their negatives. The exact ratio in the logarithm has magnitude `2^62 ± 1`, giving a rounded single real component of ±31 log 2. Only the exterior argument needs an imaginary part.
