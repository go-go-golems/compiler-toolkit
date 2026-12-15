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
RelatedFiles: []
ExternalSources: []
Summary: "Direct finite rounding, exact projections, arithmetic conditions and multiple-value packets."
LastUpdated: 2026-12-15T11:32:51.145111811-05:00
WhatFor: "Review numeric algorithms and reproducible experiments in CTK-CL-014."
WhenToUse: "Read while verifying heap conversions, rounding, quotients and subnormal arithmetic."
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
