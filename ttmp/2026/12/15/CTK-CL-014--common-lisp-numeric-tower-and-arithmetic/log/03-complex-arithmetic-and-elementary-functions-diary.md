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
