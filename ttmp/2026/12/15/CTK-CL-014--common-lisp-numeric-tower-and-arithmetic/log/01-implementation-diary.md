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

## Step 3 — Publish arithmetic through the VM and preserve the low-level heap contract

The pure arithmetic kernels now share a Lisp entry path with checked arity, typed argument faults and full packets. The public projections include signed zeros, exact comparison with floats and cold loading into a new heap.

### Prompt Context

Continuing the request in Step 1.

### What I did

- Moved list construction and spine traversal into `list.ts` in `97d9760`. Arithmetic failure publication and later COERCE both need list operations, so neither has to import the primitive registry at run time.
- Wired the real, complex and float operations through `arithmetic.ts`. Replaced the old ratio code and duplicated float decoder. Connected constants, numeric COERCE, float aliases, complex part types and decimal reading in `69cd3fb`.
- Added eight integrated groups, including loading into another heap, and sent single, double and complex arguments to the native and WebAssembly specializers. Added the full signed parity and midpoint matrix to the ticket.

### Why

The language boundary owns operand and return packet lifetimes. The decoder should hand plain values to calculation functions. The exact comparison rule is shared by EQUALP, = and bounds in TYPEP. A compiler in isolation must also be able to create an unpopulated World.

### What worked

- `ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base 9619b91 --no-supersede --suites test/apps/common-lisp,typecheck/apps/common-lisp` passed as r6961, 343 tests per mode per native host before the new integrated test groups. The later local request on `b541baa1a0a8cbfb` passed 351 tests per mode and the typecheck.
- `npm run -s gate -- link ttmp/2026/12/15/CTK-CL-014--common-lisp-numeric-tower-and-arithmetic/gate/76-numeric-boundary.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 9619b91 --no-supersede --suites cl/numeric-boundary,cl/quotients; npm run -s gate -- unlink 76-numeric-boundary.local.ts` passed on `9eb292ddba46cee4`. All 960 generated packets matched the independent SBCL invocation. The quotient, exact reconstruction, sign and bounds are also checked by assertions. The 663 reviewed originals matched in a separate run.

### What didn't work

`npm run -s gate -- test --here --base 9619b91 --no-supersede --suites test/apps/common-lisp,typecheck/apps/common-lisp` on `a94fc3e99e64760c` reported `33 !== 0` and `34 !== 1` in reader, world and file ownership checks. `test/unit.test.ts` also raised `Error: heap word limit exceeded` during the three-word heap constructor. Eager creation of 33 boxed floats had changed the otherwise empty low-level World. Ten tests in each mode exposed this. I kept their original assertions.

### What I learned

Deferring a constant's allocation preserves a useful invariant. The definition can be bound while its value still has no heap representation. A collector has to visit the published references only, even if the symbol is reachable through an uninterned name.

### What was tricky to build

The host parser loses the low bit of a directed decimal just above the binary32 midpoint. Reading the original digits as a ratio and rounding directly gives the mathematically nearest value. The source comparison at this boundary deliberately differs from SBCL. The archived assertion replay has no such difference.

### What warrants a second pair of eyes

Review the distinction between the active reader binding and explicit S, F, D or L marker, delayed Cell references during collection, and the original operand list when division fails midway through a call.

### What should be done in the future

Measure the cost of projecting ordinary floating operations to exact fractions. Use the same inputs before and after a change, check exceptional operations, then repeat all the reference runs on uu.

### Code review instructions

Compare `src/world/{arithmetic,coerce,float-formats,reader,world}.ts` with `test/arithmetic.test.ts`. The focused group also checks aliases, heap limits and file relocation. Inspect `sources/boundary-results.txt` next to the initial probe.

### Technical details

Integer and F quotient variants each cover four rules, two quotient signs, two divisor signs, even and odd integral parts and residual steps 0, 3, 4, 5 and 7 eighths. The neighboring eighths distinguish the two sides of the tie with exactly representable inputs. The three families use a rational divisor 17/13 or a mixed-format divisor 3/2 with either single or double precision. `CTK-CL-ROADMAP` commit `0484d0b` records direct network qualification.

## Step 4 — Use represented operands, qualify the live caller and publish measured results

The arithmetic core no longer projects every floating operation to exact rational intermediates. The conversion, ordering and inexactness rules still use exact arithmetic where required.

### Prompt Context

Continuing the request in Step 1.

### What I did

Committed the operation change and its exact-domain comparison group in `2095bf3`. Ran the same reserved-core workloads as `69cd3fb` and checked all counts and sums. Wrote the module map, error analysis and reproduction procedure into the final guide. Published `Projects/2026/12/15/PROJECT REPORT - CTK-CL-014 - Exact and floating arithmetic in a Common Lisp compiler.md` in go-go-parc commit `3f08eab`, pushed to origin/main. Uploaded the reMarkable measured edition.

### Why

Once both operands have the target format, the extra precision of binary64 suffices to decide rounding of normal binary32 operations. An exact underflow check is needed for tiny products and quotients. The measured guide gives the significand and midpoint bounds.

### What worked

- `ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate checkpoint --base 9619b91 --no-supersede` passed `r6985` with 146 required items. Both hosts passed all 352 Lisp tests in both modes. The Workbench passed all 56 on x64 per mode. Both typechecks passed. The customized `r6969` request also passed 15 items. Both local and remote SBCL versions exercised the reviewed inputs.
- The original double batch median was 1,720.41 ms. The revised one was 18.20 ms. Single went from 67.92 ms to 1.08 ms. Compiled load medians were 284.14 and 257.57 ms with overlapping intervals. A sibling in the revised timing group saw 7.2% activity.

### What didn't work

The initial launch of `ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base 9619b91 --no-supersede --suites test/apps/common-lisp,typecheck/apps/common-lisp` encountered `The automatic permission approval review did not finish before its deadline.` The allowed retry reached `gate: no forwarded socket from manuel@uu.local after 15 s:`. A separate reachability check timed out in review as well. `curl -fsS --max-time 10 -o /dev/null http://127.0.0.1:8731/` returned `Failed to connect to 127.0.0.1 port 8731`. Reopened the requested dashboard with `ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate dashboard` and verified HTML and JSON. Local `npm run -s gate -- test --here --base 9619b91 --no-supersede --suites test/apps/common-lisp,typecheck/apps/common-lisp` passed independently. The later two-host checkpoint confirmed that remote service had resumed.

### What I learned

Matching two libraries can conceal numerical error. The LOG and EXPT reference controls found gaps of 16 and 34 binary64 spacings from independent bounds on the two small components. Documented both. Grid sign and format checks passed.

### What was tricky to build

An experiment comparing rational and host arithmetic must distinguish source conversion from calculation on already represented values. The two-step decimal counterexample still holds. It is not a valid counterexample for two binary32 inputs to one basic operation.

### What warrants a second pair of eyes

Review the floating-point bounds, independent rational estimate and explicit underflow policy. Keep the true coverage denominator with the 509 additional identities.

### What should be done in the future

CL-014A should integrate COERCE for arrays and use the new list operations. Recheck array-backed strings in PARSE-INTEGER. CL-014B can share the reduced number key for mathematical equality. Extend complex error controls if a workload needs a tighter accuracy bound.

### Code review instructions

Read `sources/timing.csv` next to both *.state.txt files. Inspect `sources/n14-checkpoint.txt` and `sources/n14-replay.txt` separately. Repeat the reference runs using the ticket link set recorded in `scripts/05-replay.sh`.

### Technical details

Timed requests `r6965` and `r6967` used `gate/91-numeric-timing.ts`. The previous entry records the initial design and failures. The measured upload returned `OK: uploaded CTK-CL-014 Numeric tower - measured edition.pdf -> /ai/2026/12/15/Compiler-Toolkit/Common-Lisp`.
