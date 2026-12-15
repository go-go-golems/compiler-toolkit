---
Title: Implementation diary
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
Summary: "Unify exact and inexact arithmetic, float formats and complex operations. Test coercion, rounding and mathematical functions against a reference."
LastUpdated: 2026-12-15T10:04:04.502339702-05:00
WhatFor: "Unify exact and inexact arithmetic, float formats and complex operations. Test coercion, rounding and mathematical functions against a reference."
WhenToUse: "Read before planning or changing this subsystem."
---

# Implementation diary

## Step 1 — Resolve the numeric interfaces against the live machine

The original guide predates programmable handling and collection of symbol records. I revised the guide using the current checked machine at `9619b91`, completed the review and uploaded the full implementation edition before beginning changes.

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

**Assistant interpretation** Continue the industrial Common Lisp roadmap in measured, independently reviewed increments.

**Inferred user intent** Produce a usable compiler and a reusable toolkit, preserving evidence that a new contributor can independently evaluate.

### What I did

- Inspected `primitives.ts`, `heap.ts`, `world.ts`, `reader.ts`, `types.ts`, `places.ts`, `conditions.ts` and `faults.ts`. The exact-only addition expectation must change. Both field place expanders already exist.
- Requested a read-only review of kernel boundaries and a separate review of archived test identities and helpers. Confirmed the wire format at `CTK-CL-004/scripts/02-register.lisp`.
- Documented the one-round arithmetic policy, signed zeros, condition construction, module interfaces, integer fields and constants, reference comparison and build order. Checked the numeric sections of the HyperSpec linked in the guide.

### Why

Using one fraction projection for equality, binary conversion and interval tests avoids three definitions of the same mathematical value. The state of an arithmetic exception must include the original Lisp operator and operand list.

### What worked

`docmgr doctor --ticket CTK-CL-014 --stale-after 30` passed. `remarquee upload bundle ttmp/2026/12/15/CTK-CL-014--common-lisp-numeric-tower-and-arithmetic/design-doc/01-computing-with-exact-real-and-complex-numbers-in-a-live-lisp-runtime.md --name "CTK-CL-014 Numeric tower - implementation contract after RET3" --remote-dir "/ai/2026/12/15/Compiler-Toolkit/Common-Lisp" --latex-header-file ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/03-wrapping.tex --toc-depth 2 --non-interactive` returned `OK: uploaded CTK-CL-014 Numeric tower - implementation contract after RET3.pdf`.

### What didn't work

The inherited working implementation rejects a float operand to + and the current ctk-value wire has no float or ratio encoding. Seven upstream helpers can return the expected empty packet when no division-by-zero handler runs. These are pre-existing limitations identified by inspection.

### What I learned

The numeric chapter has 1,437 located originals and six generated or unresolved rows. Prior work covers 154 originals. The reviewed candidate list has no pass claims until the actual programs are replayed.

### What was tricky to build

A self-valued symbol and a named numeric constant have different ownership. The cold bootstrap must publish a numeric object across the next allocation. The existing pointer-free constant case is insufficient.

### What warrants a second pair of eyes

Review the exact rounding midpoint, signed zero at both sides of a complex cut, the input contract for each kernel and the original operator and operands observed by a handler.

### What should be done in the future

Implement pure real and complex operations and the independent reference bridge in parallel. Install them through Registration and exercise loaded units, native fallback, arithmetic faults and forced collection.

### Code review instructions

Start at the guide's implementation contract after the recovery and ownership reviews. Compare each section with the linked runtime files and `sources/guide-review.txt`.

### Technical details

The Gate base is `9619b91`. Use measured references for precision. Every ad hoc execution goes through a ticket Gate configuration. Remote runs use the scoped route described in the parent ticket.

## Step 2 — Centralize integer procedures, numeric constants and field operations

The integer procedures and the representation of a named constant are now in the live world. The direct language probe also isolated an input value that requires a single rounding to binary32.

### Prompt Context

Continuing the request in Step 1.

### What I did

Moved byte specifier operations next to integer logic. Shared the record shape with the existing place expander and the digit-weight rule with character functions. Added BOOLE, ISQRT, bit and length operations, PARSE-INTEGER, fixnum limits and signed field tests in commit `3b5e85d`. Constant installation runs once per World.

### Why

A mathematical operator and its SETF use must agree. The existing live symbol cell can publish an immutable value different from the symbol. The resolver must substitute that value when the symbol is an expression.

### What worked

`npm run -s gate -- test --here --base 9619b91 --no-supersede --suites test/apps/common-lisp,typecheck/apps/common-lisp` on `f65ef4e4bdd38d11` passed 342 tests per mode and typechecking. The numeric source replay matched all 41 PARSE-INTEGER cases before the arithmetic integration.

### What didn't work

`npm run -s gate -- test --here --base 9619b91 --no-supersede --suites test/apps/common-lisp,typecheck/apps/common-lisp` on `cb162f8fa0ece26f` reported these diagnostics as another implementation was still being written. The follow-up passed without exclusions.

```text
src/world/complex.ts(1,56): error TS6133: 'roundTo' is declared but its value is never read.
src/world/complex.ts(2,54): error TS6196: 'FloatValue' is declared but never used.
src/world/complex.ts(4,7): error TS6133: 'ZERO' is declared but its value is never read.
src/world/complex.ts(57,10): error TS6133: 'integerPower' is declared but its value is never read.
```

### What I learned

The probe at `1 + 2^-24 + 2^-54` produced 1 through the host decimal reader and Math.fround. Rounding the exact rational directly gives the next single. SBCL on this machine followed the two-step path for that decimal.

### What was tricky to build

A large position is easy to shift past. Building a mask of that width first may exhaust the host. The implemented bit test inspects the lowest set bit and width, and writes XOR only the changed bits.

### What warrants a second pair of eyes

The integer square root also has a private implementation inside RV32 f32 emulation. An application should not import that backend's internals. Both implementations are small and have different input contracts. The Lisp loop brackets an arbitrary natural by successive Newton steps.

### What should be done in the future

Exercise the constant root with heap-valued float limits. Integrate the exact and complex cores through the existing procedure registry.

### Code review instructions

Start at `integers.ts` and `test/integers.test.ts`. For constant binding check `world.ts` and the symbol arm in `resolve.ts`. Verify both the parser index and the returned integer.

### Technical details

The initial experiment is `npm run -s gate -- link ttmp/2026/12/15/CTK-CL-014--common-lisp-numeric-tower-and-arithmetic/gate/76-numeric-boundary.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 9619b91 --no-supersede --suites cl/numeric-boundary; npm run -s gate -- unlink 76-numeric-boundary.local.ts`. See `sources/boundary-initial.txt` and `sources/n14-integer-world.txt`. The 16 BOOLE selectors are the truth tables themselves. Each named operation is checked over the two sign-extended bit choices on both inputs.
