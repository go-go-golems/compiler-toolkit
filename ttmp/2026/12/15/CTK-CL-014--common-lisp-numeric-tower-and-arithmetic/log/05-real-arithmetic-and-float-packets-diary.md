---
Title: Real arithmetic and float packets diary
Ticket: CTK-CL-014
Status: active
Topics:
    - frontend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/common-lisp/src/world/floats.ts
      Note: Conversion, rational recovery and multiple results
    - Path: repo://apps/common-lisp/src/world/real.ts
      Note: Finite projections, exact arithmetic and precision policy
    - Path: repo://apps/common-lisp/test/floats.test.ts
      Note: Recovery and quotient matrix
    - Path: repo://apps/common-lisp/test/real.test.ts
      Note: Bit boundaries, format and sign assertions
    - Path: repo://ttmp/2026/12/15/CTK-CL-014--common-lisp-numeric-tower-and-arithmetic/sources/real-verify-log.txt
      Note: Enforced Gate log and 120 signed division packets
ExternalSources: []
Summary: Direct finite rounding, exact projections, arithmetic conditions and multiple-value packets.
LastUpdated: 2026-12-15T11:32:51.145111811-05:00
WhatFor: Review numeric algorithms and reproducible experiments in CTK-CL-014.
WhenToUse: Read while verifying heap conversions, rounding, quotients and subnormal arithmetic.
---

# Real arithmetic and float packets diary

## Step 1 — Resolve the numeric contract against SBCL and the live heap

I compared the updated guide at c619523 against the current heap, arithmetic, reader, interval types, conditions and machine. I checked the underlying bit, division and reference conventions through a scoped Gate suite before implementing.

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

**Assistant interpretation** Implement the pure host arithmetic and float packets, including normalization and float conversion shared with the heap.

**Inferred user intent** Advance the live language and test observable Lisp semantics under the same execution and review rules as the rest of the toolkit.

### What I did

- Read the entry guide, [CLHS decoding and scaling](https://www.lispworks.com/documentation/HyperSpec/Body/f_dec_fl.htm), [rational recovery](https://www.lispworks.com/documentation/HyperSpec/Body/f_ration.htm), [FLOAT](https://www.lispworks.com/documentation/HyperSpec/Body/f_float.htm) and [quotients](https://www.lispworks.com/documentation/HyperSpec/Body/f_floorc.htm).
- Confirmed the shared signatures with both arithmetic and complex implementers. Created this log with docmgr and wrote the dedicated probe [10-real.mjs](../scripts/10-real.mjs) and [configuration](../gate/81-real.ts).

### Why

A float is stored as a finite JS number with a format tag. Its binary64 representation needs adjustment when recovering the original single significand, particularly for subnormals. Candidate algorithms also had to preserve the FLOAT round trip for RATIONALIZE, which can return a non-dyadic rational.

### What worked

[Gate r1 on tree 9a72c1bc3feb2cd7](../sources/real-probe.txt) passed. The [enforced log](../sources/real-reference.txt) confirms the binary representations of the smallest subnormals and negative zero, the sign of bigint remainder and a negative bigint shift. SBCL returned (1 -149 1) and (1 -1074 1) for integer decoding of the least positive single and double respectively. Both have precision 1. Negative zero has a positive zero significand and negative sign.

### What didn't work

- In the restricted shell the tmux command below gave `error connecting to /tmp/tmux-1000/default (Operation not permitted)`. Retrying the same command with the socket accessible ran the suite.
- Looking up the latest local job by timestamp saw another concurrent request. The attempted read `sed -n '1,32p' ttmp/2026/12/15/CTK-CL-014--common-lisp-numeric-tower-and-arithmetic/sources/real-reference.txt` returned `No such file or directory`. I identified the actual job by the unique bit-probe marker in ce204f-j2.

### What I learned

SBCL's simplest rational for the smallest single has denominator 475749230901986627019428656483165045460915542. Converting it back is inexact. The coordinator confirmed that FLOAT should permit rounding into a nonzero subnormal here. Arithmetic still signals for inexact results below the minimum normal after rounding.

### What was tricky to build

A single signal policy applied to every conversion would make the RATIONALIZE round trip fail. Conversion and arithmetic must share the rounding decision while applying different policies to the resulting inexact flag.

### What warrants a second pair of eyes

Signed zeros in floating quotient and remainder packets can differ by operator in SBCL. Test the explicitly chosen signs separately from the mathematical quotient and remainder identities.

### What should be done in the future

After implementing, compare boundary results across the two formats and test quotient signs, midpoint parity, alias retention and reconstruction identities.

### Code review instructions

Run these from the repository root with no competing local configuration.

```sh
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-014--common-lisp-numeric-tower-and-arithmetic/gate/81-real.ts
tmux new-session -d -s cl014realprobe 'npm run -s gate -- test --here --base 9619b91 --no-supersede --suites cl/real > ttmp/2026/12/15/CTK-CL-014--common-lisp-numeric-tower-and-arithmetic/sources/real-probe.txt 2>&1'
# Wait for the verdict before unlinking.
npm run -s gate -- unlink 81-real.ts
```

### Technical details

The pure layer carries reduced bigint pairs, or a finite number with its format. The world owns typed checks and converts the failure callback to a condition including the original arguments. No heap handles enter rational calculations.

## Step 2 — Share one exact core with heap conversion

I extracted the direct conversion and fraction normalization from heap.ts, and supplied the real operation signatures to the complex and registration implementers. This is an implementation checkpoint before executing the combined real and float tests.

### Prompt Context

**User prompt** See Step 1.

**Assistant interpretation** Make real operations reusable by reader, heap, complex and packet code.

**Inferred user intent** Avoid separate definitions of fraction identity, comparison or format conversion.

### What I did

- Implemented real.ts with a pure reduced-pair representation and finite tagged floats. Replaced the private normalization loop and rounding function in heap.ts.
- Added real.test.ts covering every normal exponent at representative significands, midpoint neighbors, signs, cross-cancellation, zero divisors, overflow and gradual underflow.

### Why

The previous heap rounded rationals directly while equality separately inspected float bits. The new representation allows a float to be projected into a reduced mathematical fraction without losing its format or zero sign at other call sites.

### What worked

The probe in Step 1 established the bit extraction and bigint shift conventions. Static inspection confirms the existing heap conversion now uses the same rounding helper. The checked implementation still awaits Gate.

### What didn't work

No implementation validation attempted at this checkpoint. The old converter relied on a later heap check to catch a single precision carry beyond the finite range. Such a carry can still be finite in binary64.

### What I learned

A carry from the largest significand at exponent 127 reaches 2^128. The pure helper classifies this as infinity before any caller can publish a single float.

### What was tricky to build

Expanding a single into the host double adds 29 padding bits to its significand. A widened single subnormal has additional padding, so the decoder also clamps its unit exponent to −149. Mathematical comparison can discard the sign of zero. Arithmetic restores it from the input signs when the exact result vanishes.

### What warrants a second pair of eyes

Check the carry above the top finite number, ties at the subnormal boundary, and the sign of subtraction when both operands are zero.

### What should be done in the future

Implement all float packets and verify those policies together with the legacy heap tests.

### Code review instructions

Inspect decompose, roundTo, asFloat and binary in real.ts. Then compare heap.ts ratio and convert to their previous implementations.

### Technical details

The product path cross-cancels the rational operands. Sum and difference form the least common denominator. A binary operation promotes operands before combining their exact components, with one result rounding. The fourth asFloat argument selects explicit conversion for FLOAT and preserves inexact nonzero subnormal conversions.

## Step 3 — Recover rationals and compute multiple-value float packets

I implemented all float operations in the guide and compared the resulting packets with SBCL. The focused Gate suite passed in both modes and the app typecheck passed separately. The combined application and cross-host checkpoint remain the coordinator's integration work.

### Prompt Context

**User prompt** See Step 1.

**Assistant interpretation** Implement the conversion, recovery, scaling and signed quotient operations over the same real values consumed by the heap.

**Inferred user intent** Give ordinary compiled Lisp code consistent observable values across exact numbers, both finite formats and the runtime's condition paths.

**Commit (code)** 38b3bc3 — Share exact real arithmetic and direct finite rounding with the Lisp heap.

### What I did

- Added floats.ts, including the continued fraction search in simplest, width-aware decoding, bounded SCALE-FLOAT, explicit FLOAT conversion, and all ten quotient and remainder operators. Moved the signed-zero sign bit predicate and mathematical zero predicate into real.ts so the complex and float implementations share them.
- Added floats.test.ts for the second and third values, both zero signs, subnormal widths, denominators representable as positive bytes, exact and F quotient conventions, exponent extremes, invalid divisors and direct recovery.
- Extended the initial SBCL probe to compare the full signed division packets. The probe invokes the focused tests in both checks modes through Gate.

### Why

Integer division of positive numbers alone cannot separate the four rounding decisions. Signed numerators, signed divisors, both integral parities and the half neighbors determine whether a one-step correction is necessary. F forms can additionally preserve the sign when the first value rounds to zero.

### What worked

- Tree 5d0ee5264bd97517 passed the [initial focused run](../sources/real-core.txt) with 26 tests per mode.
- Tree c3531f5e39d83ab1 passed the [expanded run](../sources/real-verify.txt) after centralizing sign handling. The [enforced log](../sources/real-verify-log.txt) shows 120 matching signed division packets across ten operators, six dividends and two divisor signs. It also shows 26 passing tests in each mode including all preexisting heap tests. This comparison is separate from the ticket's ANSI selection.
- Tree be816f83933521a6 passed [typecheck/apps/common-lisp](../sources/real-types.txt). These are local Gate requests on x64.
- The fraction grid checks 32,895 numerator and denominator pairs per format. Any two distinct reduced fractions in this grid are separated by at least 1/255². Every value is within [0,1], so a single-precision spacing is smaller than this separation. Recovering a different fraction with denominator at most that of the original would violate the separation bound.
- The generated exact quotient matrix checks 160 signed decisions, each repeated with an F result. The fractions are placed immediately to either side of half with denominator 2^100, where binary64 conversion would discard that distinction. The paired results reconstruct the inputs exactly.

### What didn't work

The first staging attempt in Step 2 failed because the sandbox mounted the Git index read-only. The command was

```sh
git add -- apps/common-lisp/src/world/{real,heap}.ts apps/common-lisp/test/real.test.ts ttmp/2026/12/15/CTK-CL-014--common-lisp-numeric-tower-and-arithmetic/{gate/81-real.ts,scripts/10-real.mjs,sources/real-{probe,reference}.txt,log/05*.md}
git commit -m 'Share exact real arithmetic and direct finite rounding with the Lisp heap' -- apps/common-lisp/src/world/{real,heap}.ts apps/common-lisp/test/real.test.ts ttmp/2026/12/15/CTK-CL-014--common-lisp-numeric-tower-and-arithmetic/{gate/81-real.ts,scripts/10-real.mjs,sources/real-{probe,reference}.txt,log/05*.md}
```

Git reported `fatal: Unable to create '/home/manuel/code/wesen/go-go-golems/compiler-toolkit/.git/index.lock': Read-only file system`. The unstaged pathspecs then produced `error: pathspec 'apps/common-lisp/src/world/real.ts' did not match any file(s) known to git`, repeated for the newly created files. Running the same scoped commands with access to Git metadata and conditional commit succeeded. No arithmetic or typecheck failure was observed in my scoped runs.

### What I learned

The directed floating quotient operations retain a signed zero. FROUND converts the nearest-even integer to a float and can return a positive zero with a negative zero remainder. For example, the SBCL probe of -0d0 divided by 2d0 distinguishes FTRUNCATE (-0d0, +0d0) and FROUND (+0d0, -0d0). Applying the identity x - q*y with the returned sign of q accounts for these packets.

### What was tricky to build

RATIONALIZE needs both neighbors of a finite binary value. An exact power of two above the first normal exponent has a lower spacing half as wide as its upper spacing. A subnormal uses the same spacing on each side. The code expresses both midpoints in units of a quarter of the upper spacing. The endpoints are admissible if the significand is even. Each iteration subtracts the common integer part and inverts the residual interval until an admissible integer is found. Two columns of numerators and denominators reconstruct that continued fraction without recursion.

SCALE-FLOAT compares the proposed most significant exponent with the format bounds before shifting by any integer from the caller. This lets enormous scales fail or preserve signed zero without materializing a correspondingly large integer. A result very close to the smallest normal can round up to that normal. The shared arithmetic rounding step detects tininess after this carry.

### What warrants a second pair of eyes

- Each primitive caller must check the declared types before passing its arguments to floatOperation. The mandatory destination format of FLOAT-SIGN's second operand comes from that operand.
- The integer quotient drives the exact residual before conversion of an F result. An enormous mathematical quotient can exceed the returned float's significand width. The F conversion still follows nearest-even rounding.
- The SBCL script's observation format is deliberately restricted to integers, binary halves and double floats of small magnitude. More general comparisons need the separate ticket wire format.

### What should be done in the future

Inspect the combined machine results, especially inherited OPERATION and OPERANDS on overflow or zero division, and run both host checkpoints with the coordinated ticket configuration.

### Code review instructions

Read real.ts from decompose through asFloat, then floats.ts at simplest, scale and divide. Compare the expected packets in floats.test.ts to the independently collected SBCL output. Use the Step 1 link and unlink commands with these invocations in tmux.

```sh
npm run -s gate -- test --here --base 9619b91 --no-supersede --suites cl/real
npm run -s gate -- test --here --base 9619b91 --no-supersede --suites typecheck/apps/common-lisp
```

### Technical details

The host arithmetic functions have no dependency on World or Machine. Only the fail callback can request an arithmetic condition. No Lisp words or allocation roots enter the pure layer.

## Step 4 — Check the handoff to the live primitive registration

The isolated real and float kernel work is committed. I checked the docmgr relations, whitespace and final scoped file list so the coordinator can combine the packets with registration, conditions and reader behavior.

### Prompt Context

**User prompt** See Step 1.

**Assistant interpretation** Preserve a reproducible record of the implementation and verification.

**Inferred user intent** Make the result reviewable and suitable for the roadmap's next integration step.

**Commit (code)** 8d15c4a — Implement real conversion, exact quotient packets and rational recovery in Common Lisp.

### What I did

- Ran `docmgr doctor --ticket CTK-CL-014` and inspected the changes at both real arithmetic commits.
- Checked scoped Git status and local Gate links.

### Why

Raw probe output must preserve numeric signs and exact printed values. The final blank separator from console printing carries no observation.

### What worked

The ticket passed docmgr doctor. The focused Gate evidence and implementation are in 38b3bc3 and 8d15c4a. The temporary 81-real link has been removed.

### What didn't work

The command below flagged `sources/real-reference.txt:97: new blank line at EOF.` I removed the final empty separator from the first probe log and repeated the scoped check against the working tree.

```sh
git diff --check c619523..HEAD -- apps/common-lisp/src/world/{real,heap}.ts apps/common-lisp/test/real.test.ts ttmp/2026/12/15/CTK-CL-014--common-lisp-numeric-tower-and-arithmetic/{gate/81-real.ts,scripts/10-real.mjs,sources/real-{probe,reference}.txt,log/05*.md} apps/common-lisp/src/world/{real,floats}.ts apps/common-lisp/test/floats.test.ts ttmp/2026/12/15/CTK-CL-014--common-lisp-numeric-tower-and-arithmetic/{scripts/10-real.mjs,sources/real-{core,core-log,verify,verify-log,types}.txt,log/05*.md}
```

### What I learned

The compact reference record can omit the trailing separator without changing any packet. The final Gate run's log remains complete.

### What was tricky to build

Concurrent agent branches share this checkout. All evidence is keyed to a tree and specific log. The local request label r1 alone cannot identify a run.

### What warrants a second pair of eyes

The coordinator should inspect the registration's typed condition callback with the actual Lisp operands.

### What should be done in the future

Run the ticket's coordinated application and cross-host checks when the registration work is complete.

### Code review instructions

Check the two code commits and the final [Gate evidence](../sources/real-verify-log.txt). The scoped replay command is in Step 3.

### Technical details

No code changed in this handoff.
